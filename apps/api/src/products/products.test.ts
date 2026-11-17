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

/** Orden directa en BD (las rutas de órdenes aún no existen): una línea por entrada [productId, unitPrice]. */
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
      ["DELETE", `/products/${id}`, undefined],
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
  it("agrupa por categoría (orden del enum) y luego por nombre; excluye borrados", async () => {
    await make("Pollo", "POLLO");
    await make("Menudo", "RES_VISCERAS");
    await make("Cuarto B", "RES_CARNE");
    await make("Cuarto A", "RES_CARNE");
    const borrado = await make("Chorizo", "EMBUTIDOS");
    await api.call("DELETE", `/products/${borrado}`, undefined, token);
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

  it("inexistente o borrado → 404 NO_ENCONTRADO", async () => {
    const id = await make("Lomo");
    await api.call("DELETE", `/products/${id}`, undefined, token);
    for (const target of [id, 999999]) {
      const r = await api.call("PATCH", `/products/${target}`, { name: "x" }, token);
      expect(r.status).toBe(404);
      expect(r.body.code).toBe("NO_ENCONTRADO");
    }
  });

  it.each(["abc", "0", "-1", "1.5", "99999999999"])("id inválido %j → 400 VALIDACION", async (bad) => {
    const r = await api.call("PATCH", `/products/${bad}`, { name: "x" }, token);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
  });
});

describe("DELETE /products/:id", () => {
  it("204 sin cuerpo, soft delete: la fila queda con deletedAt", async () => {
    const id = await make("Lomo");
    const r = await api.call("DELETE", `/products/${id}`, undefined, token);
    expect(r.status).toBe(204);
    expect(r.body).toEqual({});
    expect((await api.prisma.product.findUniqueOrThrow({ where: { id } })).deletedAt).not.toBeNull();
  });

  it("no rompe órdenes viejas: la línea sigue apuntando al producto borrado", async () => {
    const id = await make("Lomo");
    const o = await seedOrder([[id, "100"]]);
    await api.call("DELETE", `/products/${id}`, undefined, token);
    expect(await api.prisma.orderItem.count({ where: { orderId: o.id, productId: id } })).toBe(1);
  });

  it("borrar dos veces o un id inexistente → 404", async () => {
    const id = await make("Lomo");
    await api.call("DELETE", `/products/${id}`, undefined, token);
    expect((await api.call("DELETE", `/products/${id}`, undefined, token)).status).toBe(404);
    expect((await api.call("DELETE", "/products/999999", undefined, token)).status).toBe(404);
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

  it("producto inexistente o borrado → 404 y sin bitácora", async () => {
    const id = await make("Lomo");
    await api.call("DELETE", `/products/${id}`, undefined, token);
    for (const target of [id, 999999]) {
      const r = await adjust(target, { deltaKg: "1" });
      expect(r.status).toBe(404);
      expect(r.body.code).toBe("NO_ENCONTRADO");
    }
    expect(await api.prisma.stockMovement.count()).toBe(0);
  });

  it("id inválido → 400 VALIDACION", async () => {
    expect((await adjust("abc" as unknown as number, { deltaKg: "1" })).status).toBe(400);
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

  it("producto inexistente o borrado → 404; id inválido → 400", async () => {
    const id = await make("Lomo");
    await api.call("DELETE", `/products/${id}`, undefined, token);
    for (const target of [id, 999999]) {
      const r = await lastPriceOf(target);
      expect(r.status).toBe(404);
      expect(r.body.code).toBe("NO_ENCONTRADO");
    }
    expect((await lastPriceOf("abc" as unknown as number)).status).toBe(400);
  });
});
