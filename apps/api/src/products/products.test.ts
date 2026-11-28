import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { lastPrice, product } from "@don-pancho/contract";
import { startTestApi } from "../test/harness.js";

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

const post = (body: unknown) => api.call("POST", "/products", body, token);
const list = (qs = "") => api.call("GET", `/products${qs}`, undefined, token);
const adjust = (id: number, body: unknown) => api.call("POST", `/products/${id}/stock-adjust`, body, token);
const lastPriceOf = (id: number) => api.call("GET", `/products/${id}/last-price`, undefined, token);
/** Crea un producto por la API y devuelve su id. */
async function make(name: string, category = "RES_CARNE", price = "100") {
  return ((await post({ name, category, price })).body as unknown as { id: number }).id;
}
const names = (r: { body: unknown }) => (r.body as unknown as { name: string }[]).map((p) => p.name);
const stockOf = async (id: number) => (await api.prisma.product.findUniqueOrThrow({ where: { id } })).stockKg.toFixed(3);
const piecesOf = async (id: number) => (await api.prisma.product.findUniqueOrThrow({ where: { id } })).stockPieces;
const modeOf = async (id: number) => (await api.prisma.product.findUniqueOrThrow({ where: { id } })).countsPieces;
/** Producto directo en BD con modo y stock iniciales. */
const mk = async (countsPieces: boolean, stock: { stockKg?: string; stockPieces?: number } = {}) =>
  (await api.prisma.product.create({ data: { name: "Pezcuezo", category: "RES_CARNE", price: "120", countsPieces, ...stock } })).id;
const patch = (id: number, body: unknown) => api.call("PATCH", `/products/${id}`, body, token);
/** Movimientos del producto: [deltaKg, deltaPieces, motivo]. */
const movesOf = async (productId: number) =>
  (await api.prisma.stockMovement.findMany({ where: { productId }, orderBy: { id: "asc" } })).map(
    (m) => [m.deltaKg.toFixed(3), m.deltaPieces, m.reason] as const,
  );

/** Orden directa en BD (sin pasar por /orders, no mueve stock): una línea por entrada [productId, unitPrice]. */
async function seedOrder(lines: [number, string][], status: "ACTIVA" | "CANCELADA" = "ACTIVA") {
  const c = await api.prisma.customer.create({ data: { name: "Ana", phone: "5512345678" } });
  return api.prisma.order.create({
    data: {
      customerId: c.id,
      concept: "x",
      status,
      items: { create: lines.map(([productId, unitPrice]) => ({ productId, kg: "1", unitPrice })) },
    },
  });
}

describe("auth", () => {
  it("las 5 rutas exigen token → 401 NO_AUTENTICADO", async () => {
    const id = await make("Lomo");
    for (const [m, p, b] of [
      ["GET", "/products", undefined],
      ["POST", "/products", { name: "x", category: "POLLO", price: "1" }],
      ["PATCH", `/products/${id}`, { name: "x" }],
      ["POST", `/products/${id}/stock-adjust`, { deltaKg: "1" }],
      ["GET", `/products/${id}/last-price`, undefined],
    ] as const) {
      const r = await api.call(m, p, b);
      expect(r.status, `${m} ${p}`).toBe(401);
      expect(r.body.code).toBe("NO_AUTENTICADO");
    }
  });
});

describe("POST /products", () => {
  it("crea → 201 con la forma del contrato, stock 0, decimales fijos, sin deletedAt", async () => {
    const r = await post({ name: "  Lomo ", category: "RES_CARNE", price: "140.5" });
    expect(r.status).toBe(201);
    expect(product.safeParse(r.body).success).toBe(true);
    expect(r.body).toMatchObject({ name: "Lomo", category: "RES_CARNE", price: "140.50", stockKg: "0.000" });
    expect(r.body).not.toHaveProperty("deletedAt");
  });

  it("countsPieces: por defecto apagado; encendido se guarda y arranca con 0 piezas", async () => {
    const off = await post({ name: "Lomo", category: "RES_CARNE", price: "100" });
    expect(off.body).toMatchObject({ countsPieces: false, stockPieces: 0 });
    const on = await post({ name: "Pezcuezo", category: "RES_CARNE", price: "120", countsPieces: true });
    expect(on.status).toBe(201);
    expect(product.safeParse(on.body).success).toBe(true);
    expect(on.body).toMatchObject({ countsPieces: true, stockPieces: 0, stockKg: "0.000" });
    expect((await post({ name: "x", category: "POLLO", price: "1", countsPieces: "si" })).status).toBe(400);
  });

  it("CORTES_PREMIUM se crea → 201 y va al final del orden por categoría", async () => {
    const r = await post({ name: "Rib eye", category: "CORTES_PREMIUM", price: "300" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ category: "CORTES_PREMIUM" });
    await make("Chorizo", "EMBUTIDOS");
    expect(names(await list())).toEqual(["Chorizo", "Rib eye"]);
  });

  it.each([
    ["nombre vacío", { name: "  ", category: "POLLO", price: "10" }],
    ["categoría inválida", { name: "x", category: "PESCADO", price: "10" }],
    ["precio 0", { name: "x", category: "POLLO", price: "0" }],
    ["precio negativo", { name: "x", category: "POLLO", price: "-5" }],
    ["precio como number", { name: "x", category: "POLLO", price: 10 }],
    ["precio con 3 decimales", { name: "x", category: "POLLO", price: "10.999" }],
    ["precio que desborda la columna", { name: "x", category: "POLLO", price: "100000000" }],
    ["sin precio", { name: "x", category: "POLLO" }],
  ])("%s → 400 VALIDACION y no crea", async (_t, body) => {
    const r = await post(body);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect(await api.prisma.product.count()).toBe(0);
  });
});

describe("GET /products", () => {
  it("agrupa por categoría (orden del enum) y luego por nombre", async () => {
    await make("Pollo", "POLLO");
    await make("Menudo", "RES_VISCERAS");
    await make("Cuarto B", "RES_CARNE");
    await make("Cuarto A", "RES_CARNE");
    expect(names(await list())).toEqual(["Cuarto A", "Cuarto B", "Menudo", "Pollo"]);
  });

  it("?category filtra; categoría inválida o repetida → 400", async () => {
    await make("Pollo", "POLLO");
    await make("Cuarto", "RES_CARNE");
    expect(names(await list("?category=POLLO"))).toEqual(["Pollo"]);
    expect((await list("?category=PESCADO")).status).toBe(400);
    expect((await list("?category=POLLO&category=PUERCO")).status).toBe(400);
  });
});

describe("PATCH /products/:id", () => {
  it("cambia solo los campos enviados y devuelve el producto", async () => {
    const id = await make("Lomo", "RES_CARNE", "100");
    const a = await api.call("PATCH", `/products/${id}`, { price: "120.25" }, token);
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ id, name: "Lomo", category: "RES_CARNE", price: "120.25" });
    const b = await api.call("PATCH", `/products/${id}`, { name: "Lomo fino", category: "PUERCO" }, token);
    expect(b.body).toMatchObject({ name: "Lomo fino", category: "PUERCO", price: "120.25" });
    expect(product.safeParse(b.body).success).toBe(true);
  });

  it("no toca el stock", async () => {
    const id = await make("Lomo");
    await adjust(id, { deltaKg: "5" });
    await api.call("PATCH", `/products/${id}`, { price: "99" }, token);
    expect(await stockOf(id)).toBe("5.000");
  });

  it.each([
    ["cuerpo vacío", {}],
    ["precio 0", { price: "0" }],
    ["precio con 3 decimales", { price: "10.999" }],
    ["categoría inválida", { category: "X" }],
    ["nombre vacío", { name: " " }],
  ])("%s → 400 y no cambia", async (_t, body) => {
    const id = await make("Lomo", "RES_CARNE", "100");
    const r = await api.call("PATCH", `/products/${id}`, body, token);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect(await api.prisma.product.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: "Lomo" });
  });

  it("inexistente → 404 NO_ENCONTRADO", async () => {
    const r = await api.call("PATCH", "/products/999999", { name: "x" }, token);
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("NO_ENCONTRADO");
  });

  it.each(["abc", "0", "-1", "1.5", "99999999999"])("id inválido %j → 400 VALIDACION", async (bad) => {
    const r = await api.call("PATCH", `/products/${bad}`, { name: "x" }, token);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
  });
});

describe("POST /products/:id/stock-adjust", () => {
  it("suma, resta y deja bitácora AJUSTE_MANUAL con delta con signo y nota", async () => {
    const id = await make("Lomo");
    const a = await adjust(id, { deltaKg: "10.5", note: "llegó canal" });
    expect(a.status).toBe(200);
    expect(product.safeParse(a.body).success).toBe(true);
    expect(a.body).toMatchObject({ id, stockKg: "10.500" });
    const b = await adjust(id, { deltaKg: "-3.25" });
    expect(b.body).toMatchObject({ stockKg: "7.250" });
    const mov = await api.prisma.stockMovement.findMany({ where: { productId: id }, orderBy: { id: "asc" } });
    expect(mov.map((m) => [m.deltaKg.toFixed(3), m.reason, m.note, m.orderId])).toEqual([
      ["10.500", "AJUSTE_MANUAL", "llegó canal", null],
      ["-3.250", "AJUSTE_MANUAL", null, null],
    ]);
  });

  it("el stock puede quedar negativo (se advierte en órdenes, no se bloquea aquí)", async () => {
    const id = await make("Lomo");
    expect((await adjust(id, { deltaKg: "-2" })).body).toMatchObject({ stockKg: "-2.000" });
  });

  it("ajustes simultáneos no pierden ninguno (incremento atómico)", async () => {
    const id = await make("Lomo");
    await Promise.all(Array.from({ length: 10 }, () => adjust(id, { deltaKg: "1" })));
    expect(await stockOf(id)).toBe("10.000");
    expect(await api.prisma.stockMovement.count({ where: { productId: id } })).toBe(10);
  });

  it.each([
    ["delta 0", { deltaKg: "0" }],
    ["delta 0.000", { deltaKg: "0.000" }],
    ["delta como number", { deltaKg: 5 }],
    ["delta notación científica", { deltaKg: "1e3" }],
    ["delta con 4 decimales", { deltaKg: "1.2345" }],
    ["delta que desborda la columna", { deltaKg: "99999999999" }],
    ["sin delta", { note: "x" }],
  ])("%s → 400 y no cambia nada", async (_t, body) => {
    const id = await make("Lomo");
    const r = await adjust(id, body);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect(await stockOf(id)).toBe("0.000");
    expect(await api.prisma.stockMovement.count()).toBe(0);
  });

  it("producto inexistente → 404 y sin bitácora", async () => {
    const r = await adjust(999999, { deltaKg: "1" });
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("NO_ENCONTRADO");
    expect(await api.prisma.stockMovement.count()).toBe(0);
  });

  it("id inválido → 400 VALIDACION", async () => {
    expect((await adjust("abc" as unknown as number, { deltaKg: "1" })).status).toBe(400);
  });
});

describe("PATCH /products/:id — cambiar el modo por pieza", () => {
  const BLOCK = "Ajusta el stock a 0 antes de cambiar el modo";

  it("sin stock en la unidad actual se enciende y se apaga (por kg ↔ por pieza)", async () => {
    const id = await mk(false);
    const on = await patch(id, { countsPieces: true });
    expect(on.status).toBe(200);
    expect(on.body).toMatchObject({ countsPieces: true });
    expect(product.safeParse(on.body).success).toBe(true);
    expect((await patch(id, { countsPieces: false })).body).toMatchObject({ countsPieces: false });
  });

  it("por kg con stockKg ≠ 0 → 409 MODO_CON_STOCK y no cambia nada", async () => {
    const id = await mk(false, { stockKg: "2.5" });
    const r = await patch(id, { countsPieces: true, name: "Nuevo" });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("MODO_CON_STOCK");
    expect(r.body.message).toBe(BLOCK);
    expect(await modeOf(id)).toBe(false);
    expect(await api.prisma.product.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: "Pezcuezo" }); // el PATCH entero se revierte
  });

  it("por kg con stockKg negativo también bloquea (≠ 0)", async () => {
    const id = await mk(false, { stockKg: "-1" });
    expect((await patch(id, { countsPieces: true })).body.code).toBe("MODO_CON_STOCK");
  });

  it("por pieza con stockPieces ≠ 0 → 409 MODO_CON_STOCK; solo cuenta la unidad ACTUAL (stockKg congelado ≠ 0 no bloquea)", async () => {
    const withPieces = await mk(true, { stockPieces: 3 });
    const r = await patch(withPieces, { countsPieces: false });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("MODO_CON_STOCK");
    expect(await modeOf(withPieces)).toBe(true);
    const frozenKg = await mk(true, { stockKg: "4", stockPieces: 0 });
    expect((await patch(frozenKg, { countsPieces: false })).status).toBe(200);
    // y al revés: por kg con piezas sobrantes de antes, solo importa stockKg
    const leftoverPieces = await mk(false, { stockPieces: 5 });
    expect((await patch(leftoverPieces, { countsPieces: true })).status).toBe(200);
  });

  it("PATCH que no cambia el modo nunca se bloquea: solo precio, o el mismo valor de countsPieces", async () => {
    const kg = await mk(false, { stockKg: "9" });
    const pz = await mk(true, { stockPieces: 4 });
    await api.prisma.animal.create({ data: { name: "Becerro", pieces: { create: [{ productId: pz, quantity: 1 }] } } });
    expect((await patch(kg, { price: "130" })).status).toBe(200);
    expect((await patch(kg, { countsPieces: false })).status).toBe(200);
    expect((await patch(pz, { price: "130" })).status).toBe(200);
    expect((await patch(pz, { countsPieces: true, name: "Cuarto" })).body).toMatchObject({ name: "Cuarto", countsPieces: true });
    expect([await stockOf(kg), await piecesOf(pz)]).toEqual(["9.000", 4]); // nunca se reinicia nada
  });

  it("apagar un producto que es pieza de un animal → 409 PRODUCTO_EN_ANIMAL; encenderlo o apagar otro, no", async () => {
    const pz = await mk(true, { stockPieces: 0 });
    const free = await mk(true);
    await api.prisma.animal.create({ data: { name: "Becerro", pieces: { create: [{ productId: pz, quantity: 2 }] } } });
    const r = await patch(pz, { countsPieces: false });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("PRODUCTO_EN_ANIMAL");
    expect(await modeOf(pz)).toBe(true);
    expect((await patch(free, { countsPieces: false })).status).toBe(200);
  });

  it("con stock ≠ 0 y en un animal, gana PRODUCTO_EN_ANIMAL (ajustar el stock a 0 no lo arregla)", async () => {
    const pz = await mk(true, { stockPieces: 2 });
    await api.prisma.animal.create({ data: { name: "Becerro", pieces: { create: [{ productId: pz, quantity: 1 }] } } });
    const r = await patch(pz, { countsPieces: false });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("PRODUCTO_EN_ANIMAL");
    expect(await modeOf(pz)).toBe(true);
  });

  it("carrera: cambiar el modo mientras entra un ajuste nunca termina con el stock en la unidad equivocada", async () => {
    const id = await mk(true, { stockPieces: 0 });
    const [p, a] = await Promise.all([patch(id, { countsPieces: false }), adjust(id, { deltaPieces: 3 })]);
    // O el ajuste entra primero (stock 3 → el cambio se bloquea) o cambia el modo primero (el ajuste en piezas se rechaza).
    expect([p.status, a.status]).toSatisfy((s: number[]) => (s[0] === 409 && s[1] === 200) || (s[0] === 200 && s[1] === 400));
    expect(await piecesOf(id)).toBe(a.status === 200 ? 3 : 0);
  });
});

describe("POST /products/:id/stock-adjust — por pieza", () => {
  it("producto por pieza + deltaPieces: suma/resta piezas (puede quedar negativo), movimiento con deltaKg 0", async () => {
    const id = await mk(true, { stockKg: "2" });
    const a = await adjust(id, { deltaPieces: 5, note: "llegó pezcuezo" });
    expect(a.status).toBe(200);
    expect(product.safeParse(a.body).success).toBe(true);
    expect(a.body).toMatchObject({ stockPieces: 5, stockKg: "2.000" });
    expect((await adjust(id, { deltaPieces: -7 })).body).toMatchObject({ stockPieces: -2 });
    expect(await movesOf(id)).toEqual([
      ["0.000", 5, "AJUSTE_MANUAL"],
      ["0.000", -7, "AJUSTE_MANUAL"],
    ]);
    expect((await api.prisma.stockMovement.findFirstOrThrow({ where: { productId: id } })).note).toBe("llegó pezcuezo");
  });

  it("producto por kg + deltaPieces → 400 y no cambia nada; deltaKg sigue igual (deltaPieces 0 en el movimiento)", async () => {
    const id = await mk(false);
    const r = await adjust(id, { deltaPieces: 2 });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect([await piecesOf(id), await api.prisma.stockMovement.count()]).toEqual([0, 0]);
    expect((await adjust(id, { deltaKg: "3.5" })).body).toMatchObject({ stockKg: "3.500" });
    expect(await movesOf(id)).toEqual([["3.500", 0, "AJUSTE_MANUAL"]]);
  });

  it("por pieza + deltaKg con stockKg 0 → 400 (no hay kg de órdenes anteriores)", async () => {
    const id = await mk(true);
    for (const deltaKg of ["1", "-1"]) {
      const r = await adjust(id, { deltaKg });
      expect(r.status).toBe(400);
      expect(r.body.code).toBe("VALIDACION");
    }
    expect(await api.prisma.stockMovement.count()).toBe(0);
  });

  it("por pieza + deltaKg solo HACIA 0: exacto y parcial valen (positivo o negativo); cruzar el 0, alejarse o pasarse → 400", async () => {
    const pos = await mk(true, { stockKg: "5" });
    expect((await adjust(pos, { deltaKg: "-2" })).body).toMatchObject({ stockKg: "3.000" }); // parcial
    expect((await adjust(pos, { deltaKg: "-3" })).body).toMatchObject({ stockKg: "0.000" }); // exacto: llega a 0
    expect(await movesOf(pos)).toEqual([
      ["-2.000", 0, "AJUSTE_MANUAL"],
      ["-3.000", 0, "AJUSTE_MANUAL"],
    ]);
    const neg = await mk(true, { stockKg: "-4" });
    expect((await adjust(neg, { deltaKg: "4" })).body).toMatchObject({ stockKg: "0.000" });

    const some = await mk(true, { stockKg: "5" });
    for (const deltaKg of ["-5.001", "-6", "1", "0.001"]) {
      const r = await adjust(some, { deltaKg });
      expect(r.status, deltaKg).toBe(400);
      expect(r.body.code).toBe("VALIDACION");
    }
    expect(await stockOf(some)).toBe("5.000");
    expect(await movesOf(some)).toEqual([]);
    const negSome = await mk(true, { stockKg: "-2" });
    for (const deltaKg of ["-1", "2.5"]) expect((await adjust(negSome, { deltaKg })).status, deltaKg).toBe(400);
    expect(await stockOf(negSome)).toBe("-2.000");
  });

  it("deltaPieces que sale del rango Int32 → 400 VALIDACION (no 500) y no cambia nada; el borde exacto sí vale", async () => {
    const max = 2_147_483_647;
    const big = await mk(true);
    for (const deltaPieces of [3_000_000_000, -3_000_000_000, max + 1]) {
      const r = await adjust(big, { deltaPieces });
      expect(r.status, String(deltaPieces)).toBe(400);
      expect(r.body.code).toBe("VALIDACION");
    }
    const top = await mk(true, { stockPieces: max });
    const over = await adjust(top, { deltaPieces: 1 });
    expect(over.status).toBe(400);
    expect(over.body.message).toMatch(/piezas/);
    const bottom = await mk(true, { stockPieces: -max - 1 });
    expect((await adjust(bottom, { deltaPieces: -1 })).status).toBe(400);
    expect([await piecesOf(big), await piecesOf(top), await piecesOf(bottom)]).toEqual([0, max, -max - 1]);
    expect(await api.prisma.stockMovement.count()).toBe(0);
    const edge = await mk(true, { stockPieces: max - 1 });
    expect((await adjust(edge, { deltaPieces: 1 })).body).toMatchObject({ stockPieces: max });
    expect((await adjust(top, { deltaPieces: -max })).body).toMatchObject({ stockPieces: 0 });
  });

  it("ambos campos o ninguno (contrato) → 400", async () => {
    const id = await mk(true, { stockKg: "5" });
    expect((await adjust(id, { deltaKg: "-1", deltaPieces: 1 })).status).toBe(400);
    expect((await adjust(id, { note: "x" })).status).toBe(400);
    expect((await adjust(id, { deltaPieces: 0 })).status).toBe(400);
    expect((await adjust(id, { deltaPieces: 1.5 })).status).toBe(400);
  });

  it("dos ajustes de kg hacia 0 en paralelo no cruzan el 0 (chequeo + incremento atómicos)", async () => {
    const id = await mk(true, { stockKg: "5" });
    const rs = await Promise.all([adjust(id, { deltaKg: "-4" }), adjust(id, { deltaKg: "-4" })]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(await stockOf(id)).toBe("1.000");
  });

  it("ajustes de piezas simultáneos no pierden ninguno", async () => {
    const id = await mk(true);
    await Promise.all(Array.from({ length: 8 }, () => adjust(id, { deltaPieces: 1 })));
    expect(await piecesOf(id)).toBe(8);
    expect(await api.prisma.stockMovement.count({ where: { productId: id } })).toBe(8);
  });
});

describe("GET /products/:id/last-price", () => {
  it("sin órdenes → 200 con null", async () => {
    const id = await make("Lomo");
    const r = await lastPriceOf(id);
    expect(r.status).toBe(200);
    expect(r.body).toBeNull();
    expect(lastPrice.safeParse(r.body).success).toBe(true);
  });

  it("devuelve el unitPrice de la orden más reciente, de cualquier cliente", async () => {
    const id = await make("Lomo");
    const otro = await make("Pierna");
    await seedOrder([[id, "100"]]);
    const o2 = await seedOrder([[id, "125.50"], [otro, "70"]]);
    const r = await lastPriceOf(id);
    expect(r.status).toBe(200);
    expect(lastPrice.safeParse(r.body).success).toBe(true);
    expect(r.body).toMatchObject({ unitPrice: "125.50", orderId: o2.id, createdAt: o2.createdAt.toISOString() });
  });

  it("la orden de fecha más reciente manda aunque tenga id menor (notas viejas capturadas después)", async () => {
    const id = await make("Lomo");
    const recent = await seedOrder([[id, "80"]]); // id menor, fecha de hoy
    const old = await seedOrder([[id, "60"]]); // id mayor, capturada después pero con fecha vieja
    await api.prisma.order.update({ where: { id: old.id }, data: { createdAt: new Date("2026-01-05T06:00:00Z") } });
    expect(await lastPriceOf(id)).toMatchObject({ body: { unitPrice: "80.00", orderId: recent.id } });
  });

  it("ignora órdenes CANCELADA", async () => {
    const id = await make("Lomo");
    const o1 = await seedOrder([[id, "100.00"]]);
    await seedOrder([[id, "999.00"]], "CANCELADA");
    expect(await lastPriceOf(id)).toMatchObject({ body: { unitPrice: "100.00", orderId: o1.id } });
  });

  it("si todas las órdenes están canceladas → null", async () => {
    const id = await make("Lomo");
    await seedOrder([[id, "100"]], "CANCELADA");
    expect((await lastPriceOf(id)).body).toBeNull();
  });

  it("producto inexistente → 404; id inválido → 400", async () => {
    const r = await lastPriceOf(999999);
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("NO_ENCONTRADO");
    expect((await lastPriceOf("abc" as unknown as number)).status).toBe(400);
  });
});
