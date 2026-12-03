import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { statement, type Order, type Statement } from "@don-pancho/contract";
import { SETUP_CODE, startTestApi, type Res } from "../test/harness.js";

type Api = Awaited<ReturnType<typeof startTestApi>>;
let api: Api;
let token: string;

// Reloj fijo: miércoles 18-nov-2026 12:00 CDMX. Semana = [lun 16 06:00Z, lun 23 06:00Z).
const NOW = new Date("2026-11-18T18:00:00Z");

beforeAll(async () => {
  api = await startTestApi({ setupCode: SETUP_CODE, now: () => NOW });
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

const get = (customerId: number, qs = "?period=week") =>
  api.call("GET", `/customers/${customerId}/statement${qs}`, undefined, token);
const asStatement = (r: Res) => r.body as unknown as Statement;

const mkCustomer = async (name = "Ana") => (await api.prisma.customer.create({ data: { name, phone: "5512345678" } })).id;
const mkProduct = async (name = "Lomo") =>
  (await api.prisma.product.create({ data: { name, category: "RES_CARNE", price: "100", stockKg: "1000" } })).id;

/** Orden por la API (stock y movimientos reales) y después fija su `createdAt`. */
async function mkOrder(customerId: number, productId: number, kg: string, unitPrice: string, at: string, cancelled = false) {
  const created = await api.call(
    "POST",
    "/orders",
    { customerId, concept: "Pedido", items: [{ productId, kg, unitPrice }] },
    token,
  );
  const o = created.body as unknown as Order;
  if (cancelled) await api.call("POST", `/orders/${o.id}/cancel`, undefined, token);
  await api.prisma.order.update({ where: { id: o.id }, data: { createdAt: new Date(at) } });
  return o.id;
}

describe("auth", () => {
  it("exige token → 401 NO_AUTENTICADO", async () => {
    const r = await api.call("GET", "/customers/1/statement?period=week");
    expect(r.status).toBe(401);
    expect(r.body.code).toBe("NO_AUTENTICADO");
  });
});

describe("GET /customers/:id/statement", () => {
  it("rango del periodo CDMX; incluye ACTIVA con from incluido y to excluido; excluye CANCELADA, otras semanas y otros clientes", async () => {
    const c = await mkCustomer("Ana");
    const other = await mkCustomer("Beto");
    const p = await mkProduct();
    const atFrom = await mkOrder(c, p, "1", "10", "2026-11-16T06:00:00.000Z"); // incluida
    const mid = await mkOrder(c, p, "2.505", "3", "2026-11-18T12:00:00.000Z"); // 7.51
    await mkOrder(c, p, "1", "10", "2026-11-23T06:00:00.000Z"); // = to → fuera
    await mkOrder(c, p, "1", "10", "2026-11-16T05:59:59.999Z"); // justo antes de from
    await mkOrder(c, p, "1", "10", "2026-11-19T12:00:00.000Z", true); // cancelada
    await mkOrder(other, p, "1", "10", "2026-11-19T12:00:00.000Z"); // otro cliente

    const r = await get(c);
    expect(r.status).toBe(200);
    expect(statement.safeParse(r.body).success).toBe(true);
    const s = asStatement(r);
    expect(s.range).toEqual({ from: "2026-11-16T06:00:00.000Z", to: "2026-11-23T06:00:00.000Z" });
    expect(s.customer).toMatchObject({ id: c, name: "Ana", phone: "5512345678" });
    expect(s.orders.map((o) => o.id)).toEqual([atFrom, mid]); // cronológico
    expect(s.orders.every((o) => o.status === "ACTIVA")).toBe(true);
    expect(s.orders[1]?.items[0]).toMatchObject({ productName: "Lomo", kg: "2.505", unitPrice: "3.00", lineTotal: "7.51" });
    expect(s.total).toBe("17.51"); // 10.00 + 7.51
  });

  it("total = suma de totales de orden (cada línea ya truncada, P8)", async () => {
    const c = await mkCustomer();
    const p = await mkProduct();
    await mkOrder(c, p, "2.505", "3", "2026-11-17T12:00:00.000Z"); // 7.51
    await mkOrder(c, p, "2.505", "3", "2026-11-18T12:00:00.000Z"); // 7.51
    expect(asStatement(await get(c)).total).toBe("15.02");
  });

  it("sin órdenes → orders [] y total 0.00", async () => {
    const c = await mkCustomer();
    const r = await get(c);
    expect(r.status).toBe(200);
    expect(asStatement(r)).toMatchObject({ orders: [], total: "0.00" });
  });

  it.each([
    ["fortnight", "2026-11-16T06:00:00.000Z", "2026-12-01T06:00:00.000Z"],
    ["month", "2026-11-01T06:00:00.000Z", "2026-12-01T06:00:00.000Z"],
    ["year", "2026-01-01T06:00:00.000Z", "2027-01-01T06:00:00.000Z"],
  ])("period=%s usa el reloj del servidor", async (period, from, to) => {
    const c = await mkCustomer();
    const r = await get(c, `?period=${period}`);
    expect(asStatement(r).range).toEqual({ from, to });
  });

  it("period distinto de week|fortnight|month|year, ausente o repetido → 400 VALIDACION", async () => {
    const c = await mkCustomer();
    for (const qs of ["", "?period=day", "?period=week&period=month"]) {
      const r = await get(c, qs);
      expect(r.status, qs).toBe(400);
      expect(r.body.code).toBe("VALIDACION");
    }
  });

  it("cliente inexistente o borrado → 404 NO_ENCONTRADO; id inválido → 400", async () => {
    const gone = await mkCustomer("Borrado");
    await api.prisma.customer.update({ where: { id: gone }, data: { deletedAt: new Date() } });
    for (const id of [gone, 999999]) {
      const r = await get(id);
      expect(r.status).toBe(404);
      expect(r.body.code).toBe("NO_ENCONTRADO");
    }
    expect((await api.call("GET", "/customers/abc/statement?period=week", undefined, token)).status).toBe(400);
  });
});

describe("abonos en el estado de cuenta", () => {
  const pay = (orderId: number, amount: string, paidAt: string, extra: { voidedAt?: Date; voidReason?: string } = {}) =>
    api.prisma.payment.create({ data: { orderId, amount, paidAt: new Date(paidAt), ...extra } });

  it("abonos del periodo por fecha del abono: de órdenes de periodos anteriores, anulados y de canceladas; saldo = todas las ACTIVA", async () => {
    const c = await mkCustomer("Ana");
    const other = await mkCustomer("Beto");
    const p = await mkProduct();
    await mkOrder(c, p, "1", "100", "2026-01-05T12:00:00.000Z"); // 100.00, sin abonos, mucho antes
    const old = await mkOrder(c, p, "1", "100", "2026-10-01T12:00:00.000Z"); // 100.00
    const cur = await mkOrder(c, p, "2", "100", "2026-11-17T12:00:00.000Z"); // 200.00, en el periodo
    const cancelled = await mkOrder(c, p, "1", "100", "2026-11-17T13:00:00.000Z", true);
    const theirs = await mkOrder(other, p, "1", "100", "2026-11-17T12:00:00.000Z");

    const a2 = await pay(old, "30", "2026-11-17T12:00:00.000Z"); // orden vieja, abono en el periodo
    const a3 = await pay(cur, "50", "2026-11-17T12:00:00.000Z"); // mismo instante: desempata por id
    const a1 = await pay(cur, "20", "2026-11-16T06:00:00.000Z", { voidedAt: new Date(), voidReason: "Error" }); // from incluido, anulado
    await pay(cur, "10", "2026-11-23T06:00:00.000Z"); // = to → fuera
    await pay(cur, "5", "2026-11-16T05:59:59.999Z"); // justo antes → fuera
    const a4 = await pay(cancelled, "40", "2026-11-18T01:00:00.000Z", { voidedAt: new Date(), voidReason: `Orden #${cancelled} cancelada` });
    await pay(theirs, "99", "2026-11-17T12:00:00.000Z"); // otro cliente

    const r = await get(c);
    expect(statement.safeParse(r.body).success).toBe(true);
    const s = asStatement(r);
    expect(s.payments.map((x) => x.id)).toEqual([a1.id, a2.id, a3.id, a4.id]); // paidAt asc, luego id
    expect(s.payments.map((x) => [x.orderId, x.amount, x.voidReason])).toEqual([
      [cur, "20.00", "Error"],
      [old, "30.00", null],
      [cur, "50.00", null],
      [cancelled, "40.00", `Orden #${cancelled} cancelada`],
    ]);
    expect(s.payments[0]?.voidedAt).not.toBeNull();
    expect(s.payments[1]).toMatchObject({ voidedAt: null, paidAt: "2026-11-17T12:00:00.000Z" });
    // old: 100 − 30 = 70; cur: 200 − (50 + 10 + 5) = 135; la cancelada no debe nada.
    expect(s.payments.map((x) => x.order.pending)).toEqual(["135.00", "70.00", "135.00", "0.00"]);
    expect(s.payments[1]?.order).toEqual({ concept: "Pedido", createdAt: "2026-10-01T12:00:00.000Z", pending: "70.00", openingBalance: false });
    // Las órdenes del periodo no cambian: solo `cur`, con su abonado, pendiente y abonos.
    expect(s.orders.map((o) => o.id)).toEqual([cur]);
    expect(s.orders[0]).toMatchObject({ total: "200.00", paid: "65.00", pending: "135.00" });
    expect(s.orders[0]?.payments).toHaveLength(4);
    expect(s.total).toBe("200.00");
    // Saldo: 100 + 70 + 135; la cancelada y el otro cliente no cuentan, y el periodo no lo limita.
    expect(s.balance).toBe("305.00");
  });

  it("sin abonos ni órdenes: payments [] y balance 0.00; el saldo cuenta órdenes fuera del periodo", async () => {
    const c = await mkCustomer();
    const p = await mkProduct();
    expect(asStatement(await get(c))).toMatchObject({ payments: [], balance: "0.00", previousBalance: "0.00", paidInPeriod: "0.00" });
    await mkOrder(c, p, "2.505", "3", "2026-03-01T12:00:00.000Z"); // 7.51, fuera de la semana
    expect(asStatement(await get(c))).toMatchObject({ orders: [], total: "0.00", balance: "7.51", previousBalance: "7.51" });
  });
});

describe("saldo anterior", () => {
  const pay = (orderId: number, amount: string, paidAt: string, extra: { voidedAt?: Date; voidReason?: string } = {}) =>
    api.prisma.payment.create({ data: { orderId, amount, paidAt: new Date(paidAt), ...extra } });

  it("saldo anterior = deuda antes del periodo; anterior + órdenes − abonos vigentes del periodo = saldo", async () => {
    const c = await mkCustomer();
    const p = await mkProduct();
    const jan = await mkOrder(c, p, "1", "100", "2026-01-05T12:00:00.000Z"); // 100.00
    const old = await mkOrder(c, p, "1", "100", "2026-10-01T12:00:00.000Z"); // 100.00
    const cur = await mkOrder(c, p, "2", "100", "2026-11-17T12:00:00.000Z"); // 200.00, en la semana
    await pay(jan, "10", "2026-01-06T12:00:00.000Z"); // antes del periodo: reduce el saldo anterior
    await pay(old, "30", "2026-11-10T12:00:00.000Z"); // antes del periodo: reduce el saldo anterior
    await pay(old, "20", "2026-11-17T12:00:00.000Z"); // en el periodo, a una orden vieja
    await pay(cur, "50", "2026-11-17T12:00:00.000Z"); // en el periodo, a una orden del periodo
    await pay(cur, "99", "2026-11-17T12:00:00.000Z", { voidedAt: new Date(), voidReason: "Error" }); // anulado: no cuenta

    const s = asStatement(await get(c));
    expect(statement.safeParse(s).success).toBe(true);
    expect(s.previousBalance).toBe("160.00"); // (100 − 10) + (100 − 30)
    expect(s.total).toBe("200.00");
    expect(s.paidInPeriod).toBe("70.00"); // 20 + 50
    expect(s.balance).toBe("290.00"); // 90 + 50 + 150
    expect(Number(s.previousBalance) + Number(s.total) - Number(s.paidInPeriod)).toBe(Number(s.balance));
  });

  it("un abono anulado antes del periodo no reduce el saldo anterior; una orden cancelada no cuenta", async () => {
    const c = await mkCustomer();
    const p = await mkProduct();
    const old = await mkOrder(c, p, "1", "100", "2026-10-01T12:00:00.000Z");
    await mkOrder(c, p, "1", "500", "2026-10-02T12:00:00.000Z", true); // cancelada
    await pay(old, "40", "2026-10-05T12:00:00.000Z", { voidedAt: new Date(), voidReason: "Error" });
    const s = asStatement(await get(c));
    expect(s).toMatchObject({ previousBalance: "100.00", total: "0.00", paidInPeriod: "0.00", balance: "100.00" });
  });

  it("las órdenes del periodo no entran al saldo anterior; el periodo largo (año) lo recorta a enero", async () => {
    const c = await mkCustomer();
    const p = await mkProduct();
    await mkOrder(c, p, "1", "100", "2025-12-31T12:00:00.000Z"); // antes del año
    await mkOrder(c, p, "1", "10", "2026-11-17T12:00:00.000Z"); // en el año y en la semana
    expect(asStatement(await get(c)).previousBalance).toBe("100.00");
    expect(asStatement(await get(c, "?period=year"))).toMatchObject({ previousBalance: "100.00", total: "10.00", balance: "110.00" });
  });
});

describe("POST /customers/:id/payments (abono general)", () => {
  const TODAY = "2026-11-18T06:00:00.000Z";
  const payAll = (customerId: number, body: unknown) => api.call("POST", `/customers/${customerId}/payments`, body, token);
  const dbPayments = (orderId: number) => api.prisma.payment.findMany({ where: { orderId }, orderBy: { id: "asc" } });
  const asResult = (r: Res) => r.body as unknown as { payments: { orderId: number; amount: string; paidAt: string; note: string | null }[] };

  it("exige token → 401", async () => {
    expect((await api.call("POST", "/customers/1/payments", {})).status).toBe(401);
  });

  it("reparte de la orden MÁS ANTIGUA a la más nueva por fecha (no por id) y responde las partes", async () => {
    const c = await mkCustomer();
    const p = await mkProduct();
    const newer = await mkOrder(c, p, "1", "100", "2026-11-10T12:00:00.000Z"); // 100.00, id menor, fecha nueva
    const older = await mkOrder(c, p, "2", "100", "2026-11-05T12:00:00.000Z"); // 200.00, id mayor, fecha vieja

    const r = await payAll(c, { amount: "250", paidAt: TODAY, note: "  efectivo " });
    expect(r.status).toBe(201);
    expect(asResult(r).payments.map((x) => [x.orderId, x.amount])).toEqual([[older, "200.00"], [newer, "50.00"]]);
    expect(asResult(r).payments.every((x) => x.paidAt === TODAY && x.note === "efectivo")).toBe(true);
    expect((await dbPayments(older)).map((x) => x.amount.toFixed(2))).toEqual(["200.00"]);
    expect((await dbPayments(newer)).map((x) => x.amount.toFixed(2))).toEqual(["50.00"]);
    expect(asStatement(await get(c, "?period=month"))).toMatchObject({ balance: "50.00" });
  });

  it("respeta lo ya abonado: solo cubre lo pendiente de cada orden", async () => {
    const c = await mkCustomer();
    const p = await mkProduct();
    const a = await mkOrder(c, p, "1", "100", "2026-11-05T12:00:00.000Z");
    const b = await mkOrder(c, p, "1", "100", "2026-11-06T12:00:00.000Z");
    await api.prisma.payment.create({ data: { orderId: a, amount: "70", paidAt: new Date(TODAY) } }); // a debe 30
    const r = await payAll(c, { amount: "50", paidAt: TODAY });
    expect(asResult(r).payments.map((x) => [x.orderId, x.amount])).toEqual([[a, "30.00"], [b, "20.00"]]);
  });

  it("monto = saldo total deja todo en 0; monto con centavos exactos", async () => {
    const c = await mkCustomer();
    const p = await mkProduct();
    await mkOrder(c, p, "2.505", "3", "2026-11-05T12:00:00.000Z"); // 7.51
    await mkOrder(c, p, "1", "10", "2026-11-06T12:00:00.000Z"); // 10.00
    expect((await payAll(c, { amount: "17.51", paidAt: TODAY })).status).toBe(201);
    expect(asStatement(await get(c, "?period=month")).balance).toBe("0.00");
  });

  it("monto mayor al saldo → 409 ABONO_EXCEDE_PENDIENTE con el saldo y no guarda nada", async () => {
    const c = await mkCustomer();
    const p = await mkProduct();
    const o = await mkOrder(c, p, "1", "100", "2026-11-05T12:00:00.000Z");
    const r = await payAll(c, { amount: "100.01", paidAt: TODAY });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("ABONO_EXCEDE_PENDIENTE");
    expect(r.body.details).toEqual({ pending: "100.00" });
    expect(await dbPayments(o)).toHaveLength(0);
  });

  it("sin órdenes activas con saldo (solo canceladas o ninguna) → 409 con pendiente 0.00", async () => {
    const c = await mkCustomer();
    const p = await mkProduct();
    await mkOrder(c, p, "1", "100", "2026-11-05T12:00:00.000Z", true);
    const r = await payAll(c, { amount: "1", paidAt: TODAY });
    expect(r.status).toBe(409);
    expect(r.body.details).toEqual({ pending: "0.00" });
    expect(await api.prisma.payment.count({ where: { voidedAt: null } })).toBe(0);
  });

  it("no toca órdenes de otros clientes", async () => {
    const c = await mkCustomer("Ana");
    const other = await mkCustomer("Beto");
    const p = await mkProduct();
    const mine = await mkOrder(c, p, "1", "100", "2026-11-06T12:00:00.000Z");
    const theirs = await mkOrder(other, p, "1", "100", "2026-11-05T12:00:00.000Z"); // más vieja, pero de otro cliente
    await payAll(c, { amount: "100", paidAt: TODAY });
    expect(await dbPayments(mine)).toHaveLength(1);
    expect(await dbPayments(theirs)).toHaveLength(0);
  });

  it("fecha futura (mañana CDMX) → 400; hoy a cualquier hora vale", async () => {
    const c = await mkCustomer();
    const p = await mkProduct();
    await mkOrder(c, p, "1", "100", "2026-11-05T12:00:00.000Z");
    const tomorrow = await payAll(c, { amount: "10", paidAt: "2026-11-19T06:00:00.000Z" });
    expect(tomorrow.status).toBe(400);
    expect(tomorrow.body.code).toBe("VALIDACION");
    expect((await payAll(c, { amount: "10", paidAt: "2026-11-19T05:59:59.999Z" })).status).toBe(201);
  });

  it.each([
    ["monto 0", { amount: "0", paidAt: TODAY }],
    ["monto con 3 decimales", { amount: "1.005", paidAt: TODAY }],
    ["sin fecha", { amount: "1" }],
  ])("cuerpo inválido (%s) → 400 VALIDACION", async (_n, b) => {
    const c = await mkCustomer();
    const r = await payAll(c, b);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
  });

  it("cliente inexistente o borrado → 404; id inválido → 400", async () => {
    const gone = await mkCustomer("Borrado");
    await api.prisma.customer.update({ where: { id: gone }, data: { deletedAt: new Date() } });
    for (const id of [gone, 999999]) expect((await payAll(id, { amount: "1", paidAt: TODAY })).status).toBe(404);
    expect((await api.call("POST", "/customers/abc/payments", { amount: "1", paidAt: TODAY }, token)).status).toBe(400);
  });

  it("dos abonos simultáneos no exceden el saldo", async () => {
    const c = await mkCustomer();
    const p = await mkProduct();
    const o = await mkOrder(c, p, "1", "100", "2026-11-05T12:00:00.000Z");
    const rs = await Promise.all([payAll(c, { amount: "60", paidAt: TODAY }), payAll(c, { amount: "60", paidAt: TODAY })]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await dbPayments(o)).map((x) => x.amount.toFixed(2))).toEqual(["60.00"]);
  });
});
