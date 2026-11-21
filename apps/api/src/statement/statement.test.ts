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
