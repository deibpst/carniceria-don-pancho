import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SETUP_CODE, SETUP_CODE_MENUDEO, startTestApi, type Res } from "./test/harness.js";
import { resetData } from "./test/reset.js";

type Api = Awaited<ReturnType<typeof startTestApi>>;
let api: Api;
let token: string;

const NOW = new Date("2026-11-18T18:00:00Z");
const TODAY = "2026-11-18T06:00:00.000Z";

beforeAll(async () => {
  api = await startTestApi({ setupCode: SETUP_CODE, setupCodeMenudeo: SETUP_CODE_MENUDEO, now: () => NOW });
});
afterAll(() => api.close());
beforeEach(async () => {
  await resetData(api.prisma);
  token = await api.ownerToken();
});

const post = (path: string, body: unknown, key?: string, as = token) => api.call("POST", path, body, as, key);
const idOf = (r: Res) => (r.body as unknown as { id: number }).id;
const mkCustomer = async () => (await api.prisma.customer.create({ data: { name: "Ana", phone: "5512345678" } })).id;
const mkProduct = async (data: { stockKg?: string; countsPieces?: boolean; category?: "RES_CARNE" | "MENUDEO_RES" } = {}) =>
  (await api.prisma.product.create({ data: { name: "Lomo", category: "RES_CARNE", price: "100", stockKg: "10", ...data } })).id;
const product = (id: number) => api.prisma.product.findUniqueOrThrow({ where: { id } });
const kgOf = async (id: number) => (await product(id)).stockKg.toFixed(3);
async function orderBody(kg = "3") {
  const customerId = await mkCustomer();
  const productId = await mkProduct();
  return { productId, customerId, body: { customerId, concept: "Pedido", items: [{ productId, kg, unitPrice: "100" }] } };
}

describe("crear orden", () => {
  it("repetir la llave devuelve la misma orden: una orden y el stock descontado una vez", async () => {
    const { body, productId } = await orderBody();
    const key = randomUUID();
    const first = await post("/orders", body, key);
    const again = await post("/orders", body, key);
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.body).toEqual(first.body);
    expect(await api.prisma.order.count()).toBe(1);
    expect(await kgOf(productId)).toBe("7.000");
  });

  it("dos envíos simultáneos con la misma llave crean una sola orden", async () => {
    const { body, productId } = await orderBody();
    const key = randomUUID();
    const results = await Promise.all([post("/orders", body, key), post("/orders", body, key), post("/orders", body, key)]);
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(new Set(results.map(idOf)).size).toBe(1);
    expect(await api.prisma.order.count()).toBe(1);
    expect(await kgOf(productId)).toBe("7.000");
  });

  it("la misma llave con otros datos → 409 ENVIO_REPETIDO sin aplicar nada", async () => {
    const { body, productId } = await orderBody();
    const key = randomUUID();
    await post("/orders", body, key);
    const r = await post("/orders", { ...body, concept: "Otro" }, key);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("ENVIO_REPETIDO");
    expect(await api.prisma.order.count()).toBe(1);
    expect(await kgOf(productId)).toBe("7.000");
  });

  it("un intento rechazado no gasta la llave: se puede confirmar el stock insuficiente", async () => {
    const { body, productId } = await orderBody("20");
    const key = randomUUID();
    expect((await post("/orders", body, key)).body.code).toBe("STOCK_INSUFICIENTE");
    expect((await post("/orders", { ...body, confirmOverstock: true }, key)).status).toBe(201);
    expect(await kgOf(productId)).toBe("-10.000");
  });

  it("sin llave (app instalada sin actualizar) cada envío crea una orden", async () => {
    const { body } = await orderBody();
    await post("/orders", body);
    await post("/orders", body);
    expect(await api.prisma.order.count()).toBe(2);
  });

  it("llave mal formada → 400 VALIDACION sin crear nada", async () => {
    const { body } = await orderBody();
    for (const key of ["", "corta", "x".repeat(65), "con espacios dentro de la llave"]) {
      const r = await post("/orders", body, key);
      expect(r.status, key).toBe(400);
    }
    expect(await api.prisma.order.count()).toBe(0);
  });

  it("cada perfil tiene sus propias llaves: una repetida no entrega la orden del otro", async () => {
    const { body } = await orderBody();
    const menudeo = await api.menudeoToken();
    const productId = await mkProduct({ category: "MENUDEO_RES" });
    const key = randomUUID();
    const mine = await post("/orders", body, key);
    const theirs = await post("/orders", { ...body, items: [{ productId, kg: "1", unitPrice: "100" }] }, key, menudeo);
    expect(theirs.status).toBe(201);
    expect(idOf(theirs)).not.toBe(idOf(mine));
  });
});

describe("abonos", () => {
  it("abono a una orden: repetir la llave no abona dos veces", async () => {
    const orderId = idOf(await post("/orders", (await orderBody()).body));
    const key = randomUUID();
    const body = { amount: "100", paidAt: TODAY };
    const first = await post(`/orders/${orderId}/payments`, body, key);
    const again = await post(`/orders/${orderId}/payments`, body, key);
    expect(again.status).toBe(201);
    expect(again.body).toEqual(first.body);
    expect(await api.prisma.payment.count()).toBe(1);
  });

  it("la misma llave en otra orden → 409, no se confunde con la primera", async () => {
    const a = idOf(await post("/orders", (await orderBody()).body));
    const b = idOf(await post("/orders", (await orderBody()).body));
    const key = randomUUID();
    const body = { amount: "100", paidAt: TODAY };
    await post(`/orders/${a}/payments`, body, key);
    expect((await post(`/orders/${b}/payments`, body, key)).body.code).toBe("ENVIO_REPETIDO");
    expect(await api.prisma.payment.count()).toBe(1);
  });

  it("abono general que liquida: el reintento devuelve lo mismo en vez de 'excede el pendiente'", async () => {
    const { body, customerId } = await orderBody();
    await post("/orders", body);
    const key = randomUUID();
    const pay = { amount: "300", paidAt: TODAY };
    const first = await post(`/customers/${customerId}/payments`, pay, key);
    const again = await post(`/customers/${customerId}/payments`, pay, key);
    expect(again.status).toBe(201);
    expect(again.body).toEqual(first.body);
    expect(await api.prisma.payment.count()).toBe(1);
  });
});

describe("stock", () => {
  it("llegada: repetir la llave suma las piezas una vez", async () => {
    const productId = await mkProduct({ countsPieces: true, stockKg: "0" });
    const animal = await api.prisma.animal.create({ data: { name: "Becerro", pieces: { create: [{ productId, quantity: 2 }] } } });
    const key = randomUUID();
    const first = await post(`/animals/${animal.id}/arrivals`, { count: 3 }, key);
    const again = await post(`/animals/${animal.id}/arrivals`, { count: 3 }, key);
    expect(again.body).toEqual(first.body);
    expect((await product(productId)).stockPieces).toBe(6);
  });

  it("ajuste manual: repetir la llave lo aplica una vez", async () => {
    const productId = await mkProduct();
    const key = randomUUID();
    const first = await post(`/products/${productId}/stock-adjust`, { deltaKg: "5" }, key);
    const again = await post(`/products/${productId}/stock-adjust`, { deltaKg: "5" }, key);
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(await kgOf(productId)).toBe("15.000");
    expect(await api.prisma.stockMovement.count()).toBe(1);
  });
});
