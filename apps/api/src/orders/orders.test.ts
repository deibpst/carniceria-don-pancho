import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { order, orderSummary, type Order } from "@don-pancho/contract";
import { startTestApi, type Res } from "../test/harness.js";

type Api = Awaited<ReturnType<typeof startTestApi>>;
let api: Api;
let token: string;

beforeAll(async () => {
  api = await startTestApi();
});
afterAll(() => api.close());
beforeEach(async () => {
  // Orden por las FK Restrict.
  await api.prisma.payment.deleteMany();
  await api.prisma.animalPiece.deleteMany();
  await api.prisma.animal.deleteMany();
  await api.prisma.stockMovement.deleteMany();
  await api.prisma.orderItem.deleteMany();
  await api.prisma.order.deleteMany();
  await api.prisma.product.deleteMany();
  await api.prisma.customer.deleteMany();
  token = await api.ownerToken();
});

const post = (body: unknown) => api.call("POST", "/orders", body, token);
const put = (id: number, body: unknown) => api.call("PUT", `/orders/${id}`, body, token);
const cancel = (id: number) => api.call("POST", `/orders/${id}/cancel`, undefined, token);
const get = (id: number) => api.call("GET", `/orders/${id}`, undefined, token);
const list = (qs = "") => api.call("GET", `/orders${qs}`, undefined, token);
const asOrder = (r: Res) => r.body as unknown as Order;
const ids = (r: Res) => (r.body as unknown as { id: number }[]).map((o) => o.id);

const mkCustomer = async (name = "Ana") => (await api.prisma.customer.create({ data: { name, phone: "5512345678" } })).id;
/** Producto directo en BD con stock inicial. */
const mkProduct = async (name: string, stockKg = "100") =>
  (await api.prisma.product.create({ data: { name, category: "RES_CARNE", price: "100", stockKg } })).id;
const stockOf = async (id: number) => (await api.prisma.product.findUniqueOrThrow({ where: { id } })).stockKg.toFixed(3);
const movements = async (orderId: number) =>
  (await api.prisma.stockMovement.findMany({ where: { orderId }, orderBy: { id: "asc" } })).map(
    (m) => [m.productId, m.reason, m.deltaKg.toFixed(3)] as const,
  );
/** Línea: [productId, kg, unitPrice, pieces?]; `pieces` solo en productos por pieza. */
const body = (customerId: number, items: [number, string, string, number?][], extra: object = {}) => ({
  customerId,
  concept: "Pedido",
  items: items.map(([productId, kg, unitPrice, pieces]) => ({ productId, kg, unitPrice, ...(pieces !== undefined && { pieces }) })),
  ...extra,
});
/** Producto por pieza directo en BD (precio $/kg 120, como el pezcuezo del cliente). */
const mkPiece = async (name: string, stockPieces = 10, stockKg = "0") =>
  (await api.prisma.product.create({ data: { name, category: "RES_CARNE", price: "120", countsPieces: true, stockPieces, stockKg } })).id;
const piecesOf = async (id: number) => (await api.prisma.product.findUniqueOrThrow({ where: { id } })).stockPieces;
/** Movimientos con ambas columnas: [producto, motivo, deltaKg, deltaPieces]. */
const moves = async (orderId: number) =>
  (await api.prisma.stockMovement.findMany({ where: { orderId }, orderBy: { id: "asc" } })).map(
    (m) => [m.productId, m.reason, m.deltaKg.toFixed(3), m.deltaPieces] as const,
  );
const setMode = (id: number, countsPieces: boolean) => api.prisma.product.update({ where: { id }, data: { countsPieces } });

describe("auth", () => {
  it("las 5 rutas exigen token → 401 NO_AUTENTICADO", async () => {
    for (const [m, p, b] of [
      ["GET", "/orders", undefined],
      ["GET", "/orders/1", undefined],
      ["POST", "/orders", {}],
      ["PUT", "/orders/1", {}],
      ["POST", "/orders/1/cancel", undefined],
    ] as const) {
      const r = await api.call(m, p, b);
      expect(r.status, `${m} ${p}`).toBe(401);
      expect(r.body.code).toBe("NO_AUTENTICADO");
    }
  });
});

describe("POST /orders", () => {
  it("crea → 201 con la forma del contrato, totales truncados (P8) y cliente/producto con nombre", async () => {
    const c = await mkCustomer("Ana");
    const p1 = await mkProduct("Lomo");
    const p2 = await mkProduct("Pollo");
    const r = await post(body(c, [[p1, "2.505", "3.00"], [p2, "1", "140.5"]], { concept: "  Fiesta " }));
    expect(r.status).toBe(201);
    expect(order.safeParse(r.body).success).toBe(true);
    const o = asOrder(r);
    expect(o).toMatchObject({ customerId: c, customerName: "Ana", concept: "Fiesta", status: "ACTIVA", total: "148.01" });
    expect(o.items.map((i) => [i.productName, i.kg, i.unitPrice, i.lineTotal])).toEqual([
      ["Lomo", "2.505", "3.00", "7.51"],
      ["Pollo", "1.000", "140.50", "140.50"],
    ]);
  });

  it("descuenta stock y deja un movimiento ORDEN por línea (deltaKg negativo, con orderId)", async () => {
    const c = await mkCustomer();
    const p1 = await mkProduct("Lomo", "10");
    const p2 = await mkProduct("Pollo", "5");
    const o = asOrder(await post(body(c, [[p1, "2.5", "100"], [p2, "1", "50"], [p1, "1", "100"]])));
    expect(await stockOf(p1)).toBe("6.500");
    expect(await stockOf(p2)).toBe("4.000");
    expect(await movements(o.id)).toEqual([
      [p1, "ORDEN", "-2.500"],
      [p2, "ORDEN", "-1.000"],
      [p1, "ORDEN", "-1.000"],
    ]);
  });

  it("stock insuficiente sin confirmar → 409 con details y NADA se guarda", async () => {
    const c = await mkCustomer();
    const p1 = await mkProduct("Lomo", "10");
    const p2 = await mkProduct("Pollo", "1");
    const p3 = await mkProduct("Chorizo", "50");
    const r = await post(body(c, [[p1, "4", "100"], [p2, "2.5", "50"], [p3, "3", "10"], [p1, "7", "100"]]));
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("STOCK_INSUFICIENTE");
    // Lomo: 4+7 = 11 > 10 (suma de líneas); Pollo: 2.5 > 1. Chorizo alcanza → no aparece.
    expect(r.body.details).toEqual([
      { productId: p1, unit: "kg", requested: "11.000", available: "10.000" },
      { productId: p2, unit: "kg", requested: "2.500", available: "1.000" },
    ]);
    expect(await api.prisma.order.count()).toBe(0);
    expect(await api.prisma.stockMovement.count()).toBe(0);
    expect([await stockOf(p1), await stockOf(p2), await stockOf(p3)]).toEqual(["10.000", "1.000", "50.000"]);
  });

  it("stock insuficiente con confirmOverstock:true → 201 y el stock queda negativo", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("Lomo", "1");
    const r = await post(body(c, [[p, "3", "100"]], { confirmOverstock: true }));
    expect(r.status).toBe(201);
    expect(await stockOf(p)).toBe("-2.000");
  });

  it("stock exacto (queda en 0) no es sobreventa", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("Lomo", "3");
    expect((await post(body(c, [[p, "3", "100"]]))).status).toBe(201);
    expect(await stockOf(p)).toBe("0.000");
  });

  it("dos órdenes simultáneas que no caben: solo una pasa (chequeo sin carrera)", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("Lomo", "10");
    const rs = await Promise.all([post(body(c, [[p, "6", "100"]])), post(body(c, [[p, "6", "100"]]))]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await stockOf(p)).toBe("4.000");
    expect(await api.prisma.order.count()).toBe(1);
  });

  it("cliente inexistente o borrado → 404 NO_ENCONTRADO", async () => {
    const p = await mkProduct("Lomo");
    const gone = await mkCustomer("Borrado");
    await api.prisma.customer.update({ where: { id: gone }, data: { deletedAt: new Date() } });
    for (const cid of [gone, 999999]) {
      const r = await post(body(cid, [[p, "1", "100"]]));
      expect(r.status).toBe(404);
      expect(r.body.code).toBe("NO_ENCONTRADO");
    }
    expect(await stockOf(p)).toBe("100.000");
  });

  it("producto inexistente → 404 y no toca el stock de los demás", async () => {
    const c = await mkCustomer();
    const ok = await mkProduct("Lomo");
    const r = await post(body(c, [[ok, "1", "100"], [999999, "1", "100"]]));
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("NO_ENCONTRADO");
    expect(r.body.details).toEqual({ productIds: [999999] });
    expect(await stockOf(ok)).toBe("100.000");
    expect(await api.prisma.order.count()).toBe(0);
  });

  it.each([
    ["sin líneas", { items: [] }],
    ["concepto vacío", { concept: "  " }],
    ["kg 0", { items: [{ productId: 1, kg: "0", unitPrice: "1" }] }],
    ["precio con 3 decimales", { items: [{ productId: 1, kg: "1", unitPrice: "1.005" }] }],
    ["sin cliente", { customerId: undefined }],
  ])("cuerpo inválido (%s) → 400 VALIDACION", async (_n, patch) => {
    const r = await post({ customerId: 1, concept: "x", items: [{ productId: 1, kg: "1", unitPrice: "1" }], ...patch });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
  });
});

describe("fecha de la orden (`date`)", () => {
  const PAST = "2026-01-05T06:00:00.000Z"; // inicio de día CDMX, como lo manda la web (dayStartIso)
  const FUTURE = "2099-01-01T06:00:00.000Z";

  it("POST con fecha pasada guarda esa fecha como createdAt", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("Lomo");
    const r = await post(body(c, [[p, "1", "100"]], { date: PAST }));
    expect(r.status).toBe(201);
    expect(asOrder(r).createdAt).toBe(PAST);
    expect(asOrder(await get(asOrder(r).id)).createdAt).toBe(PAST);
  });

  it("POST sin fecha usa el momento actual", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("Lomo");
    const before = Date.now();
    const created = new Date(asOrder(await post(body(c, [[p, "1", "100"]]))).createdAt).getTime();
    expect(created).toBeGreaterThanOrEqual(before - 1000);
  });

  it("fecha futura (POST y PUT) → 400 VALIDACION y no guarda nada", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("Lomo");
    const r = await post(body(c, [[p, "1", "100"]], { date: FUTURE }));
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect(await api.prisma.order.count()).toBe(0);
    const id = asOrder(await post(body(c, [[p, "1", "100"]]))).id;
    const r2 = await put(id, body(c, [[p, "1", "100"]], { date: FUTURE }));
    expect(r2.status).toBe(400);
    expect(await stockOf(p)).toBe("99.000"); // solo la orden creada
  });

  it("fecha que no es ISO → 400", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("Lomo");
    expect((await post(body(c, [[p, "1", "100"]], { date: "ayer" }))).status).toBe(400);
  });

  it("PUT con fecha la cambia; PUT sin fecha la conserva", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("Lomo");
    const id = asOrder(await post(body(c, [[p, "1", "100"]], { date: PAST }))).id;
    expect(asOrder(await put(id, body(c, [[p, "2", "100"]]))).createdAt).toBe(PAST);
    const moved = "2026-02-10T06:00:00.000Z";
    expect(asOrder(await put(id, body(c, [[p, "2", "100"]], { date: moved }))).createdAt).toBe(moved);
  });

  it("PUT de una orden cancelada con fecha → 409 y no cambia la fecha", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("Lomo");
    const id = asOrder(await post(body(c, [[p, "1", "100"]], { date: PAST }))).id;
    await cancel(id);
    const r = await put(id, body(c, [[p, "1", "100"]], { date: "2026-02-10T06:00:00.000Z" }));
    expect(r.status).toBe(409);
    expect(asOrder(await get(id)).createdAt).toBe(PAST);
  });
});

describe("GET /orders/:id", () => {
  it("devuelve la orden con items; sigue legible si el cliente se borró", async () => {
    const c = await mkCustomer("Ana");
    const p = await mkProduct("Lomo");
    const o = asOrder(await post(body(c, [[p, "2", "100"]])));
    await api.prisma.customer.update({ where: { id: c }, data: { deletedAt: new Date() } });
    const r = await get(o.id);
    expect(r.status).toBe(200);
    expect(order.safeParse(r.body).success).toBe(true);
    expect(asOrder(r)).toMatchObject({ customerName: "Ana", total: "200.00" });
    expect(asOrder(r).items[0]?.productName).toBe("Lomo");
  });
  it("inexistente → 404; id inválido → 400", async () => {
    expect((await get(999999)).status).toBe(404);
    expect((await get(999999)).body.code).toBe("NO_ENCONTRADO");
    expect((await api.call("GET", "/orders/abc", undefined, token)).status).toBe(400);
  });
});

describe("abonado y pendiente (fundaciones: solo lectura)", () => {
  it("sin abonos: paid 0.00, pending = total; los abonos anulados no cuentan; el listado conserva paid/pending sin payments", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("Bistec");
    const id = asOrder(await post(body(c, [[p, "2", "180"]]))).id; // total 360.00
    expect(asOrder(await get(id))).toMatchObject({ paid: "0.00", pending: "360.00", payments: [] });

    const base = { orderId: id, paidAt: new Date("2026-11-20T06:00:00Z") };
    await api.prisma.payment.create({ data: { ...base, amount: "100.10" } });
    await api.prisma.payment.create({ data: { ...base, amount: "50", voidedAt: new Date(), voidReason: "Error" } });
    const o = asOrder(await get(id));
    expect(o).toMatchObject({ paid: "100.10", pending: "259.90" });
    expect(o.payments.map((x) => [x.amount, x.voidedAt !== null, x.voidReason])).toEqual([
      ["100.10", false, null],
      ["50.00", true, "Error"],
    ]);

    const [row] = (await list()).body as unknown as Record<string, unknown>[];
    expect(row).toMatchObject({ paid: "100.10", pending: "259.90" });
    expect(row).not.toHaveProperty("payments");
    expect(row).not.toHaveProperty("items");
  });
});

describe("GET /orders", () => {
  it("lista sin items, con total, más nueva primero", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("Lomo");
    const a = asOrder(await post(body(c, [[p, "1", "100"]])));
    const b = asOrder(await post(body(c, [[p, "2", "100"]])));
    const r = await list();
    expect(r.status).toBe(200);
    expect(ids(r)).toEqual([b.id, a.id]);
    const rows = r.body as unknown as object[];
    for (const o of rows) expect(orderSummary.safeParse(o).success).toBe(true);
    expect(rows[0]).not.toHaveProperty("items");
    expect(rows[0]).toMatchObject({ total: "200.00" });
  });

  it("filtra por customerId, status y fechas (from incluido, to excluido — P15)", async () => {
    const c1 = await mkCustomer("Ana");
    const c2 = await mkCustomer("Beto");
    const p = await mkProduct("Lomo");
    const a = asOrder(await post(body(c1, [[p, "1", "10"]])));
    const b = asOrder(await post(body(c2, [[p, "1", "10"]])));
    const d = asOrder(await post(body(c1, [[p, "1", "10"]])));
    await cancel(d.id);
    const at = (id: number, iso: string) => api.prisma.order.update({ where: { id }, data: { createdAt: new Date(iso) } });
    await at(a.id, "2026-11-10T00:00:00.000Z");
    await at(b.id, "2026-11-11T00:00:00.000Z");
    await at(d.id, "2026-11-12T00:00:00.000Z");

    expect(ids(await list(`?customerId=${c1}`)).sort()).toEqual([a.id, d.id].sort());
    expect(ids(await list("?status=CANCELADA"))).toEqual([d.id]);
    expect(ids(await list("?from=2026-11-11T00:00:00.000Z&to=2026-11-12T00:00:00.000Z"))).toEqual([b.id]);
    expect(ids(await list("?from=2026-11-10T00:00:00.000Z"))).toEqual([d.id, b.id, a.id]);
  });

  it("incluye órdenes de clientes borrados; query inválida → 400", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("Lomo");
    const o = asOrder(await post(body(c, [[p, "1", "10"]])));
    await api.prisma.customer.update({ where: { id: c }, data: { deletedAt: new Date() } });
    expect(ids(await list())).toEqual([o.id]);
    expect((await list("?status=otra")).status).toBe(400);
    expect((await list("?from=ayer")).status).toBe(400);
  });
});

describe("PUT /orders/:id (editar con diff de stock)", () => {
  it("movimiento ORDEN_EDITADA solo por producto con diferencia ≠ 0; stock sigue al diff", async () => {
    const c = await mkCustomer();
    const [a, b, d] = [await mkProduct("A", "10"), await mkProduct("B", "10"), await mkProduct("D", "10")];
    const o = asOrder(await post(body(c, [[a, "5", "10"], [b, "2", "10"]]))); // A 5, B 2
    // A baja a 3 (+2), B igual (sin movimiento), D nuevo 4 (−4)
    const r = await put(o.id, body(c, [[a, "3", "10"], [b, "2", "99"], [d, "4", "10"]]));
    expect(r.status).toBe(200);
    expect(order.safeParse(r.body).success).toBe(true);
    expect([await stockOf(a), await stockOf(b), await stockOf(d)]).toEqual(["7.000", "8.000", "6.000"]);
    expect((await movements(o.id)).slice(2)).toEqual([
      [a, "ORDEN_EDITADA", "2.000"],
      [d, "ORDEN_EDITADA", "-4.000"],
    ]);
  });

  it("reemplaza las líneas, actualiza concepto y cliente, recalcula totales (precio congelado nuevo)", async () => {
    const c1 = await mkCustomer("Ana");
    const c2 = await mkCustomer("Beto");
    const p = await mkProduct("Lomo");
    const o = asOrder(await post(body(c1, [[p, "1", "100"]])));
    const r = await put(o.id, body(c2, [[p, "1", "120.5"]], { concept: "Nuevo" }));
    expect(asOrder(r)).toMatchObject({ id: o.id, customerId: c2, customerName: "Beto", concept: "Nuevo", total: "120.50", status: "ACTIVA" });
    expect(asOrder(r).items).toHaveLength(1);
    expect(await api.prisma.orderItem.count({ where: { orderId: o.id } })).toBe(1);
    expect(await movements(o.id)).toHaveLength(1); // solo el de la creación: kg igual → sin ORDEN_EDITADA
  });

  it("quitar un producto devuelve su stock", async () => {
    const c = await mkCustomer();
    const [a, b] = [await mkProduct("A", "10"), await mkProduct("B", "10")];
    const o = asOrder(await post(body(c, [[a, "3", "10"], [b, "4", "10"]])));
    await put(o.id, body(c, [[a, "3", "10"]]));
    expect([await stockOf(a), await stockOf(b)]).toEqual(["7.000", "10.000"]);
  });

  it("subir kg más allá del stock → 409 con el faltante NETO; sin confirmar no cambia nada", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("A", "10");
    const o = asOrder(await post(body(c, [[p, "6", "10"]]))); // stock 4
    const r = await put(o.id, body(c, [[p, "12", "10"]], { concept: "Cambio" })); // necesita +6, hay 4
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("STOCK_INSUFICIENTE");
    expect(r.body.details).toEqual([{ productId: p, unit: "kg", requested: "6.000", available: "4.000" }]);
    expect(await stockOf(p)).toBe("4.000");
    expect(asOrder(await get(o.id))).toMatchObject({ concept: "Pedido", total: "60.00" });
    expect(await movements(o.id)).toHaveLength(1);
  });

  it("subir kg con confirmOverstock:true → 200 y stock negativo", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("A", "10");
    const o = asOrder(await post(body(c, [[p, "6", "10"]])));
    const r = await put(o.id, body(c, [[p, "12", "10"]], { confirmOverstock: true }));
    expect(r.status).toBe(200);
    expect(await stockOf(p)).toBe("-2.000");
  });

  it("stock ya negativo y sin subir kg → no es sobreventa (no pide confirmación)", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("A", "1");
    const o = asOrder(await post(body(c, [[p, "3", "10"]], { confirmOverstock: true }))); // stock −2
    expect((await put(o.id, body(c, [[p, "3", "10"]], { concept: "Solo texto" }))).status).toBe(200);
    expect((await put(o.id, body(c, [[p, "2", "10"]]))).status).toBe(200); // baja kg: devuelve stock
    expect(await stockOf(p)).toBe("-1.000");
  });

  it("cliente de la orden borrado después: se puede editar sin cambiarlo; pasar a un cliente borrado → 404", async () => {
    const c = await mkCustomer("Ana");
    const other = await mkCustomer("Beto");
    const p = await mkProduct("A", "10");
    const o = asOrder(await post(body(c, [[p, "1", "10"]])));
    const now = new Date();
    await api.prisma.customer.update({ where: { id: c }, data: { deletedAt: now } });
    await api.prisma.customer.update({ where: { id: other }, data: { deletedAt: now } });
    const r = await put(o.id, body(c, [[p, "2", "10"]], { concept: "Corregido" }));
    expect(r.status).toBe(200);
    expect(asOrder(r)).toMatchObject({ customerId: c, concept: "Corregido", total: "20.00" });
    expect((await put(o.id, body(other, [[p, "2", "10"]]))).status).toBe(404);
  });

  it("sobre orden CANCELADA → 409 ORDEN_CANCELADA; inexistente → 404", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("A");
    const o = asOrder(await post(body(c, [[p, "1", "10"]])));
    await cancel(o.id);
    const r = await put(o.id, body(c, [[p, "5", "10"]]));
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("ORDEN_CANCELADA");
    expect((await put(999999, body(c, [[p, "1", "10"]]))).status).toBe(404);
  });

  it("cliente o producto nuevo inexistente → 404 y nada cambia", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("A", "10");
    const o = asOrder(await post(body(c, [[p, "1", "10"]])));
    expect((await put(o.id, body(c, [[p, "2", "10"], [999999, "1", "10"]]))).status).toBe(404);
    expect((await put(o.id, body(999999, [[p, "1", "10"]]))).status).toBe(404);
    expect(await stockOf(p)).toBe("9.000");
  });

  it.each([
    ["sin líneas", { items: [] }],
    ["concepto vacío", { concept: "" }],
  ])("cuerpo inválido (%s) → 400", async (_n, patch) => {
    const r = await put(1, { customerId: 1, concept: "x", items: [{ productId: 1, kg: "1", unitPrice: "1" }], ...patch });
    expect(r.status).toBe(400);
  });
});

describe("POST /orders/:id/cancel", () => {
  it("→ 200 CANCELADA, devuelve el stock y deja un movimiento ORDEN_CANCELADA por línea", async () => {
    const c = await mkCustomer();
    const [a, b] = [await mkProduct("A", "10"), await mkProduct("B", "10")];
    const o = asOrder(await post(body(c, [[a, "2.5", "10"], [b, "1", "10"], [a, "1", "10"]])));
    const r = await cancel(o.id);
    expect(r.status).toBe(200);
    expect(order.safeParse(r.body).success).toBe(true);
    expect(asOrder(r)).toMatchObject({ status: "CANCELADA", total: "45.00" }); // conserva items y total
    expect([await stockOf(a), await stockOf(b)]).toEqual(["10.000", "10.000"]);
    expect((await movements(o.id)).slice(3)).toEqual([
      [a, "ORDEN_CANCELADA", "2.500"],
      [b, "ORDEN_CANCELADA", "1.000"],
      [a, "ORDEN_CANCELADA", "1.000"],
    ]);
  });

  it("cancelar dos veces (también en paralelo) no vuelve a sumar", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("A", "10");
    const o = asOrder(await post(body(c, [[p, "4", "10"]])));
    const rs = [await cancel(o.id), ...(await Promise.all([cancel(o.id), cancel(o.id)]))];
    for (const r of rs) {
      expect(r.status).toBe(200);
      expect(asOrder(r).status).toBe("CANCELADA");
    }
    expect(await stockOf(p)).toBe("10.000");
    expect(await movements(o.id)).toHaveLength(2); // ORDEN + una ORDEN_CANCELADA
  });

  it("inexistente → 404", async () => {
    const r = await cancel(999999);
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("NO_ENCONTRADO");
  });

  it("la orden cancelada deja de contar en last-price (P12)", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("A");
    const o = asOrder(await post(body(c, [[p, "1", "77"]])));
    expect((await api.call("GET", `/products/${p}/last-price`, undefined, token)).body).toMatchObject({ unitPrice: "77.00" });
    await cancel(o.id);
    expect((await api.call("GET", `/products/${p}/last-price`, undefined, token)).body).toBeNull();
  });
});

describe("productos por pieza", () => {
  describe("POST", () => {
    it("pezcuezo 1 pz · 20 kg × $120 = $2,400: descuenta 1 pieza (no kg) y el movimiento va en deltaPieces con deltaKg 0", async () => {
      const c = await mkCustomer();
      const p = await mkPiece("Pezcuezo", 5, "7");
      const r = await post(body(c, [[p, "20", "120", 1]]));
      expect(r.status).toBe(201);
      expect(order.safeParse(r.body).success).toBe(true);
      expect(asOrder(r).items.map((i) => [i.pieces, i.kg, i.lineTotal])).toEqual([[1, "20.000", "2400.00"]]);
      expect(asOrder(r).total).toBe("2400.00");
      expect([await piecesOf(p), await stockOf(p)]).toEqual([4, "7.000"]); // stockKg congelado
      expect(await moves(asOrder(r).id)).toEqual([[p, "ORDEN", "0.000", -1]]);
    });

    it("producto por pieza sin `pieces` → 400 con el nombre y no guarda nada", async () => {
      const c = await mkCustomer();
      const p = await mkPiece("Pezcuezo");
      const r = await post(body(c, [[p, "20", "120"]]));
      expect(r.status).toBe(400);
      expect(r.body.code).toBe("VALIDACION");
      expect(r.body.message).toBe("La cantidad de piezas es obligatoria para Pezcuezo");
      expect(await api.prisma.order.count()).toBe(0);
      expect(await piecesOf(p)).toBe(10);
    });

    it("producto por kg con `pieces` → 400 y no guarda nada", async () => {
      const c = await mkCustomer();
      const p = await mkProduct("Lomo");
      const r = await post(body(c, [[p, "2", "100", 1]]));
      expect(r.status).toBe(400);
      expect(r.body.code).toBe("VALIDACION");
      expect(r.body.message).toBe("El producto Lomo no se cuenta por pieza");
      expect(await stockOf(p)).toBe("100.000");
      expect(await api.prisma.order.count()).toBe(0);
    });

    it("orden mixta: el producto por kg descuenta kg y el de pieza descuenta piezas, cada uno con su movimiento", async () => {
      const c = await mkCustomer();
      const lomo = await mkProduct("Lomo", "10");
      const cuarto = await mkPiece("Cuarto", 4);
      const o = asOrder(await post(body(c, [[lomo, "2.5", "100"], [cuarto, "30", "120", 2], [lomo, "1", "100"]])));
      expect([await stockOf(lomo), await piecesOf(cuarto), await stockOf(cuarto)]).toEqual(["6.500", 2, "0.000"]);
      expect(await moves(o.id)).toEqual([
        [lomo, "ORDEN", "-2.500", 0],
        [cuarto, "ORDEN", "0.000", -2],
        [lomo, "ORDEN", "-1.000", 0],
      ]);
    });

    it.each([
      ["0", 0],
      ["decimal", 1.5],
      ["texto", "2"],
    ])("`pieces` inválido (%s) → 400 VALIDACION", async (_n, pieces) => {
      const c = await mkCustomer();
      const p = await mkPiece("Pezcuezo");
      const r = await post({ ...body(c, [[p, "20", "120"]]), items: [{ productId: p, kg: "20", unitPrice: "120", pieces }] });
      expect(r.status).toBe(400);
      expect(r.body.code).toBe("VALIDACION");
    });

    it("sobreventa por unidad: sin confirmar 409 con el faltante en 'pieza' y en 'kg'; confirmando, stock negativo", async () => {
      const c = await mkCustomer();
      const lomo = await mkProduct("Lomo", "1");
      const cuarto = await mkPiece("Cuarto", 2);
      const items: [number, string, string, number?][] = [[lomo, "3", "100"], [cuarto, "30", "120", 5]];
      const r = await post(body(c, items));
      expect(r.status).toBe(409);
      expect(r.body.code).toBe("STOCK_INSUFICIENTE");
      expect(r.body.details).toEqual([
        { productId: lomo, unit: "kg", requested: "3.000", available: "1.000" },
        { productId: cuarto, unit: "pieza", requested: "5", available: "2" },
      ]);
      expect(await api.prisma.order.count()).toBe(0);
      expect([await stockOf(lomo), await piecesOf(cuarto)]).toEqual(["1.000", 2]);

      expect((await post(body(c, items, { confirmOverstock: true }))).status).toBe(201);
      expect([await stockOf(lomo), await piecesOf(cuarto)]).toEqual(["-2.000", -3]);
    });

    it("piezas exactas (quedan en 0) no es sobreventa; dos órdenes simultáneas que no caben: solo una pasa", async () => {
      const c = await mkCustomer();
      const p = await mkPiece("Cuarto", 3);
      expect((await post(body(c, [[p, "10", "120", 3]]))).status).toBe(201);
      expect(await piecesOf(p)).toBe(0);
      await api.prisma.product.update({ where: { id: p }, data: { stockPieces: 5 } });
      const rs = await Promise.all([post(body(c, [[p, "10", "120", 3]])), post(body(c, [[p, "10", "120", 3]]))]);
      expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await piecesOf(p)).toBe(2);
    });
  });

  describe("PUT", () => {
    it("la diferencia de piezas resta o devuelve; cambiar solo el peso no mueve stock", async () => {
      const c = await mkCustomer();
      const p = await mkPiece("Cuarto", 10);
      const o = asOrder(await post(body(c, [[p, "20", "120", 3]]))); // stock 7
      expect((await put(o.id, body(c, [[p, "25", "120", 3]]))).status).toBe(200); // peso distinto, mismas piezas
      expect(await piecesOf(p)).toBe(7);
      expect((await put(o.id, body(c, [[p, "25", "120", 1]]))).status).toBe(200); // devuelve 2
      expect(await piecesOf(p)).toBe(9);
      expect((await put(o.id, body(c, [[p, "25", "120", 4]]))).status).toBe(200); // saca 3
      expect(await piecesOf(p)).toBe(6);
      expect((await moves(o.id)).slice(1)).toEqual([
        [p, "ORDEN_EDITADA", "0.000", 2],
        [p, "ORDEN_EDITADA", "0.000", -3],
      ]);
      expect(await stockOf(p)).toBe("0.000");
    });

    it("sobreventa neta por pieza: 409 con el faltante neto; con confirmOverstock, 200 y negativo", async () => {
      const c = await mkCustomer();
      const p = await mkPiece("Cuarto", 4);
      const o = asOrder(await post(body(c, [[p, "10", "120", 3]]))); // stock 1
      const r = await put(o.id, body(c, [[p, "10", "120", 6]])); // necesita +3, hay 1
      expect(r.status).toBe(409);
      expect(r.body.details).toEqual([{ productId: p, unit: "pieza", requested: "3", available: "1" }]);
      expect(await piecesOf(p)).toBe(1);
      expect((await put(o.id, body(c, [[p, "10", "120", 6]], { confirmOverstock: true }))).status).toBe(200);
      expect(await piecesOf(p)).toBe(-2);
    });

    it("agregar una línea de un producto por pieza sin `pieces` → 400", async () => {
      const c = await mkCustomer();
      const lomo = await mkProduct("Lomo");
      const cuarto = await mkPiece("Cuarto");
      const o = asOrder(await post(body(c, [[lomo, "1", "100"]])));
      const r = await put(o.id, body(c, [[lomo, "1", "100"], [cuarto, "10", "120"]]));
      expect(r.status).toBe(400);
      expect(r.body.message).toBe("La cantidad de piezas es obligatoria para Cuarto");
      expect(await piecesOf(cuarto)).toBe(10);
    });

    it("(a) línea heredada: el producto pasó a por pieza; la línea en kg se conserva (mueve stockKg), una línea nueva sigue el modo actual", async () => {
      const c = await mkCustomer();
      const p = await mkProduct("Pezcuezo", "10");
      const o = asOrder(await post(body(c, [[p, "10", "120"]]))); // stockKg 0
      await setMode(p, true);
      // conservar la línea heredada y bajarla a 6 kg devuelve 4 kg a stockKg (columna congelada)
      const a = await put(o.id, body(c, [[p, "6", "120"]]));
      expect(a.status).toBe(200);
      expect(asOrder(a).items[0]?.pieces).toBeNull();
      expect([await stockOf(p), await piecesOf(p)]).toEqual(["4.000", 0]);
      // heredada + línea nueva por pieza del mismo producto: kg y piezas se mueven por separado
      await api.prisma.product.update({ where: { id: p }, data: { stockPieces: 5 } });
      const b = await put(o.id, body(c, [[p, "6", "120"], [p, "20", "120", 2]]));
      expect(b.status).toBe(200);
      expect([await stockOf(p), await piecesOf(p)]).toEqual(["4.000", 3]);
      expect((await moves(o.id)).slice(-1)).toEqual([[p, "ORDEN_EDITADA", "0.000", -2]]);
    });

    it("(a) línea sin piezas de un producto por pieza SIN línea en kg original → 400", async () => {
      const c = await mkCustomer();
      const p = await mkPiece("Pezcuezo");
      const otro = await mkPiece("Cuarto");
      const o = asOrder(await post(body(c, [[p, "20", "120", 1]]))); // línea por pieza, no heredada
      const r = await put(o.id, body(c, [[p, "20", "120"]]));
      expect(r.status).toBe(400);
      expect(r.body.message).toBe("La cantidad de piezas es obligatoria para Pezcuezo");
      const r2 = await put(o.id, body(c, [[p, "20", "120", 1], [otro, "5", "120"]])); // producto nuevo en la orden
      expect(r2.status).toBe(400);
      expect(await piecesOf(p)).toBe(9);
    });

    it("(inferido) espejo: el producto volvió a kg; la línea por pieza original se conserva, una línea nueva con piezas → 400", async () => {
      const c = await mkCustomer();
      const p = await mkPiece("Pezcuezo", 5);
      const otro = await mkProduct("Lomo");
      const o = asOrder(await post(body(c, [[p, "20", "120", 2]]))); // stockPieces 3
      await setMode(p, false);
      const a = await put(o.id, body(c, [[p, "22", "120", 1]]));
      expect(a.status).toBe(200); // sigue siendo la línea por pieza original: devuelve 1 pieza
      expect(await piecesOf(p)).toBe(4);
      const b = await put(o.id, body(c, [[p, "22", "120", 1], [otro, "1", "100", 1]]));
      expect(b.status).toBe(400);
      expect(b.body.message).toBe("El producto Lomo no se cuenta por pieza");
      // una línea nueva en kg de ese producto (ahora por kg) sí vale
      expect((await put(o.id, body(c, [[p, "22", "120", 1], [p, "1", "120"]], { confirmOverstock: true }))).status).toBe(200);
      expect([await stockOf(p), await piecesOf(p)]).toEqual(["-1.000", 4]);
    });
  });

  describe("cancelar", () => {
    it("devuelve piezas a stockPieces y kg a stockKg según cada línea, con movimientos por unidad", async () => {
      const c = await mkCustomer();
      const lomo = await mkProduct("Lomo", "10");
      const cuarto = await mkPiece("Cuarto", 4);
      const o = asOrder(await post(body(c, [[lomo, "2", "100"], [cuarto, "30", "120", 3]])));
      const r = await cancel(o.id);
      expect(r.status).toBe(200);
      expect([await stockOf(lomo), await piecesOf(cuarto), await stockOf(cuarto)]).toEqual(["10.000", 4, "0.000"]);
      expect((await moves(o.id)).slice(2)).toEqual([
        [lomo, "ORDEN_CANCELADA", "2.000", 0],
        [cuarto, "ORDEN_CANCELADA", "0.000", 3],
      ]);
    });

    it("tras cambiar el modo del producto devuelve exactamente lo que cada línea descontó", async () => {
      const c = await mkCustomer();
      const kgP = await mkProduct("Pezcuezo", "10");
      const pzP = await mkPiece("Cuarto", 5);
      const o = asOrder(await post(body(c, [[kgP, "10", "120"], [pzP, "30", "120", 2]]))); // kgP 0 kg; pzP 3 pz
      await setMode(kgP, true); // la línea heredada en kg sigue moviendo stockKg
      await setMode(pzP, false); // la línea por pieza sigue moviendo stockPieces
      expect((await cancel(o.id)).status).toBe(200);
      expect([await stockOf(kgP), await piecesOf(kgP)]).toEqual(["10.000", 0]);
      expect([await piecesOf(pzP), await stockOf(pzP)]).toEqual([5, "0.000"]);
    });
  });

  it("carrera: cambiar el modo mientras entra una orden nunca deja una línea con la unidad equivocada", async () => {
    const c = await mkCustomer();
    const p = await mkProduct("Pezcuezo", "0");
    const [patch, order1] = await Promise.all([
      api.call("PATCH", `/products/${p}`, { countsPieces: true }, token),
      post(body(c, [[p, "5", "120"]], { confirmOverstock: true })), // línea en kg sobre un producto que cambia a pieza
    ]);
    // O entra la orden (stockKg ≠ 0) y el cambio se bloquea, o cambia el modo y la línea sin piezas se rechaza. Nunca ambas.
    expect([patch.status, order1.status]).toSatisfy((s: number[]) => (s[0] === 409 && s[1] === 201) || (s[0] === 200 && s[1] === 400));
  });

  describe("reglas (a) y espejo por CANTIDAD de líneas, no solo por existencia", () => {
    /** Orden con dos líneas en kg de un producto por kg, que luego pasa a por pieza (stock 0 en ambas unidades). */
    const legacyOrder = async (lines: number) => {
      const c = await mkCustomer();
      const p = await mkProduct("Pezcuezo", "100");
      const items: [number, string, string, number?][] = Array.from({ length: lines }, (_, i) => [p, String(i + 1), "120"]);
      const o = asOrder(await post(body(c, items)));
      await api.prisma.product.update({ where: { id: p }, data: { stockKg: 0 } });
      await setMode(p, true);
      return { c, p, o };
    };

    it("(a) no se aceptan más líneas sin piezas que las que tenía la orden original: la 2.ª línea en kg → 400", async () => {
      const { c, p, o } = await legacyOrder(1);
      const r = await put(o.id, body(c, [[p, "5", "120"], [p, "9", "120"]], { confirmOverstock: true }));
      expect(r.status).toBe(400);
      expect(r.body.message).toBe("La cantidad de piezas es obligatoria para Pezcuezo");
      expect(await stockOf(p)).toBe("0.000"); // nada se movió
      expect(asOrder(await get(o.id)).items).toHaveLength(1);
    });

    it("(a) con 2 líneas heredadas se conservan las 2 (y se pueden quitar), pero la 3.ª sin piezas → 400; una línea nueva CON piezas siempre vale", async () => {
      const { c, p, o } = await legacyOrder(2); // 1 kg + 2 kg
      expect((await put(o.id, body(c, [[p, "1", "120"], [p, "2", "120"]], { concept: "Igual" }))).status).toBe(200);
      const r = await put(o.id, body(c, [[p, "1", "120"], [p, "2", "120"], [p, "3", "120"]], { confirmOverstock: true }));
      expect(r.status).toBe(400);
      expect(await stockOf(p)).toBe("0.000");
      const ok = await put(o.id, body(c, [[p, "1", "120"], [p, "20", "120", 2]], { confirmOverstock: true }));
      expect(ok.status).toBe(200);
      expect([await stockOf(p), await piecesOf(p)]).toEqual(["2.000", -2]); // devolvió la línea de 2 kg que se quitó
    });

    it("(espejo) no se aceptan más líneas con piezas que las que tenía la orden original: la 2.ª → 400; con 2 originales se conservan las 2", async () => {
      const c = await mkCustomer();
      const p = await mkPiece("Pezcuezo", 10);
      const o = asOrder(await post(body(c, [[p, "20", "120", 1], [p, "10", "120", 2]]))); // stockPieces 7
      await setMode(p, false);
      expect((await put(o.id, body(c, [[p, "20", "120", 1], [p, "10", "120", 2]]))).status).toBe(200);
      const r = await put(o.id, body(c, [[p, "20", "120", 1], [p, "10", "120", 2], [p, "5", "120", 1]]));
      expect(r.status).toBe(400);
      expect(r.body.message).toBe("El producto Pezcuezo no se cuenta por pieza");
      expect(await piecesOf(p)).toBe(7);
      const one = await put(o.id, body(c, [[p, "20", "120", 1]]));
      expect(one.status).toBe(200);
      expect(await piecesOf(p)).toBe(9); // devolvió la línea de 2 piezas
    });

    it("POST no cambia: producto por pieza sin piezas → 400 aunque se repita la línea", async () => {
      const c = await mkCustomer();
      const p = await mkPiece("Pezcuezo");
      expect((await post(body(c, [[p, "1", "120"], [p, "2", "120"]]))).status).toBe(400);
    });
  });

  describe("órdenes viejas tras cambiar el modo del producto", () => {
    /** Orden con una línea en kg (heredada) de un producto que luego pasó a por pieza; stockKg 0 y stockPieces 10. */
    const legacy = async () => {
      const c = await mkCustomer();
      const p = await mkProduct("Pezcuezo", "10");
      const o = asOrder(await post(body(c, [[p, "10", "120"]]))); // stockKg 0
      await api.prisma.product.update({ where: { id: p }, data: { countsPieces: true, stockPieces: 10 } });
      return { c, p, o };
    };

    it("editar solo el concepto no mueve stock ni deja movimientos", async () => {
      const { c, p, o } = await legacy();
      const r = await put(o.id, body(c, [[p, "10", "120"]], { concept: "Solo texto" }));
      expect(r.status).toBe(200);
      expect(asOrder(r)).toMatchObject({ concept: "Solo texto", total: "1200.00" });
      expect([await stockOf(p), await piecesOf(p)]).toEqual(["0.000", 10]);
      expect(await moves(o.id)).toHaveLength(1); // solo el ORDEN de la creación
    });

    it("quitar la línea heredada y quedarse con una línea por pieza del mismo producto devuelve los kg a stockKg y deja las piezas", async () => {
      const { c, p, o } = await legacy();
      expect((await put(o.id, body(c, [[p, "10", "120"], [p, "30", "120", 2]]))).status).toBe(200);
      expect([await stockOf(p), await piecesOf(p)]).toEqual(["0.000", 8]);
      expect((await put(o.id, body(c, [[p, "30", "120", 2]]))).status).toBe(200);
      expect([await stockOf(p), await piecesOf(p)]).toEqual(["10.000", 8]);
      expect((await moves(o.id)).slice(-1)).toEqual([[p, "ORDEN_EDITADA", "10.000", 0]]);
    });

    it("cancelar tras una edición mixta (línea en kg + línea por pieza) devuelve kg a stockKg y piezas a stockPieces", async () => {
      const { c, p, o } = await legacy();
      await put(o.id, body(c, [[p, "10", "120"], [p, "30", "120", 2]]));
      expect([await stockOf(p), await piecesOf(p)]).toEqual(["0.000", 8]);
      expect((await cancel(o.id)).status).toBe(200);
      expect([await stockOf(p), await piecesOf(p)]).toEqual(["10.000", 10]);
      expect((await moves(o.id)).slice(-2)).toEqual([
        [p, "ORDEN_CANCELADA", "10.000", 0],
        [p, "ORDEN_CANCELADA", "0.000", 2],
      ]);
    });
  });

  describe("bloqueos de stock sin deadlock", () => {
    /** Stock de cada producto = inicial − kg de las líneas de órdenes ACTIVA (nada se perdió ni se duplicó). */
    const expectConsistent = async (ids: number[], initial: number) => {
      for (const id of ids) {
        const sum = (await api.prisma.orderItem.aggregate({ _sum: { kg: true }, where: { productId: id, order: { status: "ACTIVA" } } }))._sum.kg;
        expect(await stockOf(id), `producto ${id}`).toBe((initial - Number(sum ?? 0)).toFixed(3));
      }
    };

    it("PUT que cambia A→B (id mayor) contra dos POST [A,B] en paralelo, varias veces: nunca 500 y el stock cuadra", async () => {
      const c = await mkCustomer();
      const a = await mkProduct("A", "1000");
      const b = await mkProduct("B", "1000");
      for (let i = 0; i < 25; i++) {
        const o = asOrder(await post(body(c, [[a, "1", "10"]])));
        const both = () => post(body(c, [[a, "1", "10"], [b, "1", "10"]]));
        const rs = await Promise.all([put(o.id, body(c, [[b, "1", "10"]])), both(), both()]);
        expect(rs.map((r) => r.status), `ronda ${i}`).toEqual([200, 201, 201]);
      }
      await expectConsistent([a, b], 1000);
    });

    it("dos PUT de órdenes distintas que se intercambian A y B: nunca 500 y el stock cuadra", async () => {
      const c = await mkCustomer();
      const a = await mkProduct("A", "1000");
      const b = await mkProduct("B", "1000");
      for (let i = 0; i < 25; i++) {
        const o1 = asOrder(await post(body(c, [[a, "1", "10"]])));
        const o2 = asOrder(await post(body(c, [[b, "1", "10"]])));
        const rs = await Promise.all([put(o1.id, body(c, [[b, "1", "10"]])), put(o2.id, body(c, [[a, "1", "10"]]))]);
        expect(rs.map((r) => r.status), `ronda ${i}`).toEqual([200, 200]);
      }
      await expectConsistent([a, b], 1000);
    });

    it("cancelar una orden [A,B] contra un PUT A→B y un POST [A,B]: nunca 500", async () => {
      const c = await mkCustomer();
      const a = await mkProduct("A", "1000");
      const b = await mkProduct("B", "1000");
      for (let i = 0; i < 15; i++) {
        const x = asOrder(await post(body(c, [[a, "1", "10"], [b, "1", "10"]])));
        const y = asOrder(await post(body(c, [[a, "1", "10"]])));
        const rs = await Promise.all([cancel(x.id), put(y.id, body(c, [[b, "1", "10"]])), post(body(c, [[a, "1", "10"], [b, "1", "10"]]))]);
        expect(rs.map((r) => r.status), `ronda ${i}`).toEqual([200, 200, 201]);
      }
      await expectConsistent([a, b], 1000);
    });
  });
});
