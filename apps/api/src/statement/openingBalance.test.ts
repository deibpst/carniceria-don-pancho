import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openingBalance, order, statement, type OpeningBalance, type Order, type Statement } from "@don-pancho/contract";
import { SETUP_CODE, startTestApi, type Res } from "../test/harness.js";
import { resetData } from "../test/reset.js";

type Api = Awaited<ReturnType<typeof startTestApi>>;
let api: Api;
let token: string;
let c: number;
let p: number;

// Reloj fijo: miércoles 18-nov-2026 12:00 CDMX. Mes = [1 nov, 1 dic).
const NOW = new Date("2026-11-18T18:00:00Z");
const day = (d: string) => `${d}T06:00:00.000Z`;

beforeAll(async () => {
  api = await startTestApi({ setupCode: SETUP_CODE, now: () => NOW });
});
afterAll(() => api.close());
beforeEach(async () => {
  await resetData(api.prisma);
  token = await api.ownerToken();
  c = (await api.prisma.customer.create({ data: { name: "Ana", phone: "5512345678" } })).id;
  p = (await api.prisma.product.create({ data: { name: "Lomo", category: "RES_CARNE", price: "100", stockKg: "1000" } })).id;
});

const call = (method: string, path: string, body?: unknown) => api.call(method, path, body, token);
const put = (amount: string, date: string) => call("PUT", `/customers/${c}/opening-balance`, { amount, date });
const asOpening = (r: Res) => r.body as unknown as OpeningBalance;
const getStatement = async (period = "month") => {
  const r = await call("GET", `/customers/${c}/statement?period=${period}`);
  expect(statement.safeParse(r.body).error).toBeUndefined();
  return r.body as unknown as Statement;
};
const mkOrder = async (kg: string, date: string) =>
  (await call("POST", "/orders", { customerId: c, concept: "Pedido", items: [{ productId: p, kg, unitPrice: "100" }], date }))
    .body as unknown as Order;
const pay = (amount: string, paidAt: string) => call("POST", `/customers/${c}/payments`, { amount, paidAt });
const pendingInList = async () => ((await call("GET", "/customers")).body as unknown as { pending: string }[])[0]!.pending;

describe("PUT /customers/:id/opening-balance", () => {
  it("crea y luego sobrescribe: siempre una sola fila", async () => {
    const a = await put("1500", day("2026-11-10"));
    expect(a.status).toBe(200);
    expect(openingBalance.safeParse(a.body).success).toBe(true);
    expect(asOpening(a)).toMatchObject({ amount: "1500.00", date: day("2026-11-10"), paid: "0.00", pending: "1500.00" });
    const b = await put("900.50", day("2026-10-01"));
    expect(asOpening(b)).toMatchObject({ orderId: asOpening(a).orderId, amount: "900.50", date: day("2026-10-01") });
    expect(await api.prisma.order.count()).toBe(1);
  });

  it("dos guardados simultáneos: una sola fila", async () => {
    const rs = await Promise.all([put("10", day("2026-11-01")), put("20", day("2026-11-02"))]);
    expect(rs.map((r) => r.status)).toEqual([200, 200]);
    expect(await api.prisma.order.count()).toBe(1);
  });

  it("negativo, fecha futura o cuerpo incompleto → 400; cliente inexistente o borrado → 404", async () => {
    expect((await put("-1", day("2026-11-10"))).status).toBe(400);
    expect((await put("10", day("2026-11-19"))).status).toBe(400);
    expect((await call("PUT", `/customers/${c}/opening-balance`, { amount: "10" })).status).toBe(400);
    expect((await call("PUT", "/customers/999999/opening-balance", { amount: "10", date: day("2026-11-10") })).status).toBe(404);
    await api.prisma.customer.update({ where: { id: c }, data: { deletedAt: new Date() } });
    expect((await put("10", day("2026-11-10"))).status).toBe(404);
    expect(await api.prisma.order.count()).toBe(0);
  });

  it("no puede quedar bajo lo abonado → 409 y no cambia; igual a lo abonado o 0 sin abonos sí", async () => {
    await put("100", day("2026-11-01"));
    await pay("40", day("2026-11-02"));
    const low = await put("39.99", day("2026-11-05"));
    expect(low.status).toBe(409);
    expect(low.body.code).toBe("TOTAL_MENOR_A_ABONADO");
    expect((await getStatement()).openingBalance).toMatchObject({ amount: "100.00", date: day("2026-11-01") });
    expect(asOpening(await put("40", day("2026-11-01"))).pending).toBe("0.00");
  });

  it("no aparece en órdenes y no se ve, edita ni cancela como orden (404)", async () => {
    const id = asOpening(await put("100", day("2026-11-10"))).orderId;
    expect((await call("GET", "/orders")).body).toEqual([]);
    expect((await call("GET", `/orders/${id}`)).status).toBe(404);
    expect((await call("PUT", `/orders/${id}`, { customerId: c, concept: "x", items: [{ productId: p, kg: "1", unitPrice: "1" }] })).status).toBe(404);
    expect((await call("POST", `/orders/${id}/cancel`)).status).toBe(404);
    expect((await call("POST", `/orders/${id}/notes`, { text: "x" })).status).toBe(404);
    expect((await getStatement()).openingBalance?.pending).toBe("100.00");
  });
});

describe("saldo inicial en el estado de cuenta", () => {
  it.each([
    ["antes del periodo", "2026-10-05"],
    ["dentro del periodo", "2026-11-10"],
  ])("%s: va en saldo anterior, nunca en el total ni en las órdenes", async (_, date) => {
    await put("500", day(date));
    await mkOrder("2", day("2026-11-12"));
    const s = await getStatement();
    expect(s.previousBalance).toBe("500.00");
    expect(s.total).toBe("200.00");
    expect(s.orders).toHaveLength(1);
    expect(s.balance).toBe("700.00");
    expect(await pendingInList()).toBe("700.00");
  });

  it("fecha posterior al periodo consultado (semana): igual va en saldo anterior", async () => {
    await put("500", day("2026-11-02"));
    const s = await getStatement("week");
    expect(s.previousBalance).toBe("500.00");
    expect(s.total).toBe("0.00");
  });

  it("saldo anterior + total − abonos del periodo = saldo, con abonos antes, dentro y anulados", async () => {
    await mkOrder("1", day("2026-10-20")); // 100
    await put("500", day("2026-11-10"));
    await pay("50", day("2026-10-25")); // antes del periodo: al saldo inicial
    await mkOrder("2", day("2026-11-12")); // 200
    await pay("70", day("2026-11-13")); // dentro: al saldo inicial
    const voided = (await pay("30", day("2026-11-14"))).body as unknown as { payments: { id: number; orderId: number }[] };
    const part = voided.payments[0]!;
    const v = await call("POST", `/orders/${part.orderId}/payments/${part.id}/void`, { reason: "error" });
    expect(v.status).toBe(200);
    expect(order.safeParse(v.body).success).toBe(true);
    const s = await getStatement();
    expect(s).toMatchObject({ previousBalance: "550.00", total: "200.00", paidInPeriod: "70.00", balance: "680.00" });
    expect(s.openingBalance).toMatchObject({ amount: "500.00", paid: "120.00", pending: "380.00" });
    expect(s.openingBalance?.payments).toHaveLength(3);
    expect(s.payments.map((x) => [x.amount, x.order.openingBalance, x.order.concept])).toEqual([
      ["70.00", true, "Saldo inicial"],
      ["30.00", true, "Saldo inicial"],
    ]);
  });

  it("sin saldo inicial: openingBalance null", async () => {
    expect((await getStatement()).openingBalance).toBeNull();
  });

  it("abono general: paga primero el saldo inicial aunque su fecha sea posterior", async () => {
    const o = await mkOrder("1", day("2026-10-01")); // 100, más antigua
    const id = asOpening(await put("80", day("2026-11-15"))).orderId;
    const r = (await pay("100", day("2026-11-16"))).body as unknown as { payments: { orderId: number; amount: string }[] };
    expect(r.payments.map((x) => [x.orderId, x.amount])).toEqual([[id, "80.00"], [o.id, "20.00"]]);
  });
});
