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
const body = (customerId: number, items: [number, string, string][], extra: object = {}) => ({
  customerId,
  concept: "Pedido",
  items: items.map(([productId, kg, unitPrice]) => ({ productId, kg, unitPrice })),
  ...extra,
});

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
