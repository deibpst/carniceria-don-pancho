import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { order, type Order, type Statement } from "@don-pancho/contract";
import { startTestApi } from "../test/harness.js";
import { resetData } from "../test/reset.js";

type Api = Awaited<ReturnType<typeof startTestApi>>;
let api: Api;
let token: string;
let id: number;
let c: number;

beforeAll(async () => {
  api = await startTestApi();
});
afterAll(() => api.close());
beforeEach(async () => {
  await resetData(api.prisma);
  token = await api.ownerToken();
  c = (await api.prisma.customer.create({ data: { name: "Ana", phone: "5512345678" } })).id;
  const p = (await api.prisma.product.create({ data: { name: "Lomo", category: "RES_CARNE", price: "100", stockKg: "10" } })).id;
  const r = await api.call("POST", "/orders", { customerId: c, concept: "Pedido", items: [{ productId: p, kg: "1", unitPrice: "100" }] }, token);
  id = (r.body as unknown as Order).id;
});

const add = (text: unknown, orderId = id) => api.call("POST", `/orders/${orderId}/notes`, { text }, token);

describe("POST /orders/:id/notes", () => {
  it("agrega notas en orden de captura, recortadas; salen en la orden y en el estado de cuenta, no en la lista", async () => {
    await add("  primera  ");
    const r = await add("segunda");
    expect(r.status).toBe(201);
    expect(order.safeParse(r.body).success).toBe(true);
    expect((r.body as unknown as Order).notes.map((n) => n.text)).toEqual(["primera", "segunda"]);
    const s = (await api.call("GET", `/customers/${c}/statement?period=year`, undefined, token)).body as unknown as Statement;
    expect(s.orders[0]!.notes.map((n) => n.text)).toEqual(["primera", "segunda"]);
    const list = (await api.call("GET", "/orders", undefined, token)).body as unknown as object[];
    expect(list[0]).not.toHaveProperty("notes");
  });

  it("no mueve dinero ni stock", async () => {
    const before = (await api.call("GET", `/orders/${id}`, undefined, token)).body as unknown as Order;
    const after = (await add("nota")).body as unknown as Order;
    expect([after.total, after.pending]).toEqual([before.total, before.pending]);
    expect(await api.prisma.stockMovement.count()).toBe(1);
  });

  it.each(["", "   ", "x".repeat(501), 5])("texto inválido → 400", async (text) => {
    expect((await add(text)).status).toBe(400);
    expect(await api.prisma.orderNote.count()).toBe(0);
  });

  it("500 caracteres sí; orden inexistente 404; sin token 401", async () => {
    expect((await add("x".repeat(500))).status).toBe(201);
    expect((await add("a", 999999)).status).toBe(404);
    expect((await api.call("POST", `/orders/${id}/notes`, { text: "a" })).status).toBe(401);
  });

  it("orden cancelada → 409 ORDEN_CANCELADA", async () => {
    await api.call("POST", `/orders/${id}/cancel`, undefined, token);
    const r = await add("a");
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("ORDEN_CANCELADA");
  });
});
