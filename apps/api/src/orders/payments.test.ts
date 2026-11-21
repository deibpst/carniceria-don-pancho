import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { order, type Order } from "@don-pancho/contract";
import { SETUP_CODE, startTestApi, type Res } from "../test/harness.js";

type Api = Awaited<ReturnType<typeof startTestApi>>;
let api: Api;
let token: string;

// Reloj fijo: miércoles 18-nov-2026 12:00 CDMX (UTC−6, sin horario de verano). Hoy CDMX = [18 06:00Z, 19 06:00Z).
const NOW = new Date("2026-11-18T18:00:00Z");
const TODAY = "2026-11-18T06:00:00.000Z"; // inicio del día CDMX, como lo manda la web (dayStartIso)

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

const asOrder = (r: Res) => r.body as unknown as Order;
const pay = (orderId: number, body: unknown) => api.call("POST", `/orders/${orderId}/payments`, body, token);
const voidPay = (orderId: number, paymentId: number, body: unknown = { reason: "Error de captura" }) =>
  api.call("POST", `/orders/${orderId}/payments/${paymentId}/void`, body, token);
const cancel = (id: number) => api.call("POST", `/orders/${id}/cancel`, undefined, token);
const get = (id: number) => api.call("GET", `/orders/${id}`, undefined, token);
const put = (id: number, body: unknown) => api.call("PUT", `/orders/${id}`, body, token);

const mkCustomer = async () => (await api.prisma.customer.create({ data: { name: "Ana", phone: "5512345678" } })).id;
const mkProduct = async (stockKg = "100") =>
  (await api.prisma.product.create({ data: { name: "Lomo", category: "RES_CARNE", price: "100", stockKg } })).id;
const stockOf = async (id: number) => (await api.prisma.product.findUniqueOrThrow({ where: { id } })).stockKg.toFixed(3);
/** Orden por la API: `kg` × $100 = total. */
async function mkOrder(kg = "3") {
  const customerId = await mkCustomer();
  const productId = await mkProduct();
  const r = await api.call("POST", "/orders", { customerId, concept: "Pedido", items: [{ productId, kg, unitPrice: "100" }] }, token);
  return { id: asOrder(r).id, customerId, productId };
}
const dbPayments = (orderId: number) => api.prisma.payment.findMany({ where: { orderId }, orderBy: { id: "asc" } });

describe("auth", () => {
  it("las rutas de abonos exigen token → 401 NO_AUTENTICADO", async () => {
    for (const p of ["/orders/1/payments", "/orders/1/payments/1/void"]) {
      const r = await api.call("POST", p, {});
      expect(r.status, p).toBe(401);
      expect(r.body.code).toBe("NO_AUTENTICADO");
    }
  });
});

describe("POST /orders/:id/payments", () => {
  it("→ 201 con la orden actualizada: abonado, pendiente y el abono (nota recortada)", async () => {
    const { id } = await mkOrder(); // total 300.00
    const r = await pay(id, { amount: "100.50", paidAt: TODAY, note: "  efectivo " });
    expect(r.status).toBe(201);
    expect(order.safeParse(r.body).success).toBe(true);
    const o = asOrder(r);
    expect(o).toMatchObject({ id, total: "300.00", paid: "100.50", pending: "199.50" });
    expect(o.payments).toHaveLength(1);
    expect(o.payments[0]).toMatchObject({ orderId: id, amount: "100.50", paidAt: TODAY, note: "efectivo", voidedAt: null, voidReason: null });
    expect(asOrder(await get(id))).toMatchObject({ paid: "100.50", pending: "199.50" });
  });

  it("sin nota o con nota vacía guarda null", async () => {
    const { id } = await mkOrder();
    await pay(id, { amount: "1", paidAt: TODAY });
    await pay(id, { amount: "1", paidAt: TODAY, note: "   " });
    expect((await dbPayments(id)).map((p) => p.note)).toEqual([null, null]);
  });

  it("abono igual al pendiente → 201 y pendiente 0.00; los siguientes abonos descuentan los anteriores", async () => {
    const { id } = await mkOrder();
    expect(asOrder(await pay(id, { amount: "100", paidAt: TODAY })).pending).toBe("200.00");
    const r = await pay(id, { amount: "200.00", paidAt: TODAY });
    expect(r.status).toBe(201);
    expect(asOrder(r)).toMatchObject({ paid: "300.00", pending: "0.00" });
  });

  it("pendiente + 0.01 → 409 ABONO_EXCEDE_PENDIENTE con details.pending y mensaje con los montos; no guarda nada", async () => {
    const { id } = await mkOrder();
    await pay(id, { amount: "100", paidAt: TODAY });
    const r = await pay(id, { amount: "200.01", paidAt: TODAY });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("ABONO_EXCEDE_PENDIENTE");
    expect(r.body.details).toEqual({ pending: "200.00" });
    expect(r.body.message).toBe("El abono ($200.01) es mayor al pendiente de la orden ($200.00)");
    expect(await dbPayments(id)).toHaveLength(1);
  });

  it("un abono anulado no cuenta: libera su monto para abonar de nuevo", async () => {
    const { id } = await mkOrder();
    const first = asOrder(await pay(id, { amount: "300", paidAt: TODAY })).payments[0]!;
    expect((await pay(id, { amount: "1", paidAt: TODAY })).status).toBe(409);
    await voidPay(id, first.id);
    expect((await pay(id, { amount: "300", paidAt: TODAY })).status).toBe(201);
  });

  it("dos abonos simultáneos que juntos exceden el pendiente: solo uno pasa (la fila se bloquea)", async () => {
    const { id } = await mkOrder(); // 300
    const rs = await Promise.all([pay(id, { amount: "200", paidAt: TODAY }), pay(id, { amount: "200", paidAt: TODAY })]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await dbPayments(id)).toHaveLength(1);
  });

  it.each([
    ["monto 0", { amount: "0" }],
    ["monto negativo", { amount: "-5" }],
    ["monto con 3 decimales", { amount: "10.125" }],
    ["monto que no cabe en la columna (9 enteros)", { amount: "100000000" }],
    ["monto no numérico", { amount: "abc" }],
    ["monto como número", { amount: 10 }],
    ["sin fecha", { paidAt: undefined }],
    ["fecha que no es ISO", { paidAt: "ayer" }],
  ])("cuerpo inválido (%s) → 400 VALIDACION y no guarda", async (_n, patch) => {
    const { id } = await mkOrder();
    const r = await pay(id, { amount: "10", paidAt: TODAY, ...patch });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect(await dbPayments(id)).toHaveLength(0);
  });

  it.each([
    ["hoy a medianoche CDMX", "2026-11-18T06:00:00.000Z"],
    ["hoy 23:30 CDMX (aún hoy)", "2026-11-19T05:30:00.000Z"],
    ["hoy 23:59:59.999 CDMX", "2026-11-19T05:59:59.999Z"],
    ["un día pasado", "2026-11-01T06:00:00.000Z"],
  ])("fecha no futura (%s) → 201", async (_n, paidAt) => {
    const { id } = await mkOrder();
    const r = await pay(id, { amount: "10", paidAt });
    expect(r.status).toBe(201);
    expect(asOrder(r).payments[0]?.paidAt).toBe(paidAt);
  });

  it.each([
    ["mañana 00:00 CDMX", "2026-11-19T06:00:00.000Z"],
    ["mañana a mediodía", "2026-11-19T18:00:00.000Z"],
    ["el año que viene", "2027-11-18T06:00:00.000Z"],
  ])("fecha futura (%s) → 400 VALIDACION y no guarda", async (_n, paidAt) => {
    const { id } = await mkOrder();
    const r = await pay(id, { amount: "10", paidAt });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect(await dbPayments(id)).toHaveLength(0);
  });

  it("orden CANCELADA → 409 ORDEN_CANCELADA; inexistente → 404; id inválido → 400", async () => {
    const { id } = await mkOrder();
    await cancel(id);
    const r = await pay(id, { amount: "10", paidAt: TODAY });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("ORDEN_CANCELADA");
    expect(await dbPayments(id)).toHaveLength(0);
    expect((await pay(999999, { amount: "10", paidAt: TODAY })).status).toBe(404);
    expect((await pay(999999, { amount: "10", paidAt: TODAY })).body.code).toBe("NO_ENCONTRADO");
    expect((await api.call("POST", "/orders/abc/payments", { amount: "10", paidAt: TODAY }, token)).status).toBe(400);
  });
});

describe("POST /orders/:id/payments/:paymentId/void", () => {
  it("anula con motivo → 200 con la orden: el abono sigue en la lista, ya no cuenta", async () => {
    const { id } = await mkOrder();
    const p = asOrder(await pay(id, { amount: "100", paidAt: TODAY })).payments[0]!;
    const r = await voidPay(id, p.id, { reason: "  Se cobró de más " });
    expect(r.status).toBe(200);
    expect(order.safeParse(r.body).success).toBe(true);
    const o = asOrder(r);
    expect(o).toMatchObject({ paid: "0.00", pending: "300.00" });
    expect(o.payments).toHaveLength(1);
    expect(o.payments[0]).toMatchObject({ id: p.id, amount: "100.00", voidedAt: NOW.toISOString(), voidReason: "Se cobró de más" });
  });

  it("es idempotente: anular de nuevo responde igual y conserva el motivo y la fecha originales", async () => {
    const { id } = await mkOrder();
    const p = asOrder(await pay(id, { amount: "100", paidAt: TODAY })).payments[0]!;
    const first = await voidPay(id, p.id, { reason: "Primero" });
    await api.prisma.payment.update({ where: { id: p.id }, data: { voidedAt: new Date("2026-11-17T00:00:00Z") } }); // distinguible de NOW
    const again = await voidPay(id, p.id, { reason: "Segundo" });
    expect(again.status).toBe(200);
    expect(asOrder(again).payments[0]).toMatchObject({ voidReason: "Primero", voidedAt: "2026-11-17T00:00:00.000Z" });
    expect(asOrder(first).payments[0]?.voidReason).toBe("Primero");
  });

  it.each([
    ["sin motivo", {}],
    ["motivo vacío", { reason: "   " }],
    ["motivo no es texto", { reason: 5 }],
  ])("%s → 400 VALIDACION y no anula", async (_n, body) => {
    const { id } = await mkOrder();
    const p = asOrder(await pay(id, { amount: "100", paidAt: TODAY })).payments[0]!;
    const r = await voidPay(id, p.id, body);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("VALIDACION");
    expect((await dbPayments(id))[0]?.voidedAt).toBeNull();
  });

  it("abono de otra orden o inexistente → 404 NO_ENCONTRADO y no toca el otro abono; orden inexistente → 404", async () => {
    const a = await mkOrder();
    const b = await mkOrder();
    const pb = asOrder(await pay(b.id, { amount: "100", paidAt: TODAY })).payments[0]!;
    for (const [orderId, paymentId] of [[a.id, pb.id], [a.id, 999999], [999999, pb.id]] as const) {
      const r = await voidPay(orderId, paymentId);
      expect(r.status, `${orderId}/${paymentId}`).toBe(404);
      expect(r.body.code).toBe("NO_ENCONTRADO");
    }
    expect((await dbPayments(b.id))[0]?.voidedAt).toBeNull();
    expect((await api.call("POST", `/orders/${a.id}/payments/abc/void`, { reason: "x" }, token)).status).toBe(400);
  });

  it("en una orden CANCELADA → 409 ORDEN_CANCELADA, tanto con abono vigente como ya anulado", async () => {
    const { id } = await mkOrder();
    const p = asOrder(await pay(id, { amount: "100", paidAt: TODAY })).payments[0]!;
    await cancel(id); // anula el abono con "Orden #N cancelada"
    const live = await api.prisma.payment.create({ data: { orderId: id, amount: "5", paidAt: new Date(TODAY) } }); // estado inalcanzable por la API
    for (const paymentId of [p.id, live.id]) {
      const r = await voidPay(id, paymentId);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe("ORDEN_CANCELADA");
    }
    expect((await api.prisma.payment.findUniqueOrThrow({ where: { id: live.id } })).voidedAt).toBeNull();
    expect((await api.prisma.payment.findUniqueOrThrow({ where: { id: p.id } })).voidReason).toBe(`Orden #${id} cancelada`);
  });
});

describe("PUT /orders/:id con abonos", () => {
  const body = (customerId: number, productId: number, kg: string) => ({
    customerId,
    concept: "Pedido",
    items: [{ productId, kg, unitPrice: "100" }],
  });

  it("total por debajo de lo abonado → 409 TOTAL_MENOR_A_ABONADO con details.paid; todo se deshace (líneas y stock)", async () => {
    const { id, customerId, productId } = await mkOrder("3"); // total 300, stock 97
    await pay(id, { amount: "250", paidAt: TODAY });
    const r = await put(id, { ...body(customerId, productId, "2"), concept: "Cambio" }); // total 200 < 250
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("TOTAL_MENOR_A_ABONADO");
    expect(r.body.details).toEqual({ paid: "250.00" });
    expect(r.body.message).toBe("El nuevo total ($200.00) es menor a lo ya abonado ($250.00)");
    expect(await stockOf(productId)).toBe("97.000");
    expect(asOrder(await get(id))).toMatchObject({ concept: "Pedido", total: "300.00", paid: "250.00", pending: "50.00" });
    expect(await api.prisma.orderItem.count({ where: { orderId: id } })).toBe(1);
    expect(await api.prisma.stockMovement.count({ where: { orderId: id } })).toBe(1); // solo el de la creación
  });

  it("total igual a lo abonado → 200 y pendiente 0.00; subirlo también", async () => {
    const { id, customerId, productId } = await mkOrder("3");
    await pay(id, { amount: "250", paidAt: TODAY });
    const eq = await put(id, body(customerId, productId, "2.5")); // 250
    expect(eq.status).toBe(200);
    expect(asOrder(eq)).toMatchObject({ total: "250.00", paid: "250.00", pending: "0.00" });
    expect(asOrder(await put(id, body(customerId, productId, "4"))).pending).toBe("150.00");
  });

  it("los abonos anulados no impiden bajar el total", async () => {
    const { id, customerId, productId } = await mkOrder("3");
    const p = asOrder(await pay(id, { amount: "250", paidAt: TODAY })).payments[0]!;
    await voidPay(id, p.id);
    const r = await put(id, body(customerId, productId, "1"));
    expect(r.status).toBe(200);
    expect(asOrder(r)).toMatchObject({ total: "100.00", paid: "0.00", pending: "100.00" });
  });
});

describe("POST /orders/:id/cancel con abonos", () => {
  it("anula los abonos vigentes con 'Orden #N cancelada' en la misma operación; conserva los ya anulados", async () => {
    const { id } = await mkOrder();
    const old = asOrder(await pay(id, { amount: "10", paidAt: TODAY })).payments[0]!;
    await voidPay(id, old.id, { reason: "Duplicado" });
    await api.prisma.payment.update({ where: { id: old.id }, data: { voidedAt: new Date("2026-11-17T00:00:00Z") } }); // distinguible de NOW
    await pay(id, { amount: "100", paidAt: TODAY });
    await pay(id, { amount: "50", paidAt: TODAY });
    const r = await cancel(id);
    expect(r.status).toBe(200);
    expect(order.safeParse(r.body).success).toBe(true);
    const o = asOrder(r);
    expect(o).toMatchObject({ status: "CANCELADA", paid: "0.00", pending: "0.00" });
    expect(o.payments.map((p) => [p.amount, p.voidReason])).toEqual([
      ["10.00", "Duplicado"],
      ["100.00", `Orden #${id} cancelada`],
      ["50.00", `Orden #${id} cancelada`],
    ]);
    expect(o.payments.slice(1).every((p) => p.voidedAt === NOW.toISOString())).toBe(true);
    expect(o.payments[0]?.voidedAt).toBe("2026-11-17T00:00:00.000Z"); // conserva su fecha de anulación
  });

  it("cancelar otra vez no vuelve a anular ni toca nada", async () => {
    const { id } = await mkOrder();
    await pay(id, { amount: "100", paidAt: TODAY });
    await cancel(id);
    // Estado que la API no produce, para comprobar que la segunda cancelación ni siquiera mira los abonos.
    const live = await api.prisma.payment.create({ data: { orderId: id, amount: "5", paidAt: new Date(TODAY) } });
    const r = await cancel(id);
    expect(r.status).toBe(200);
    expect((await api.prisma.payment.findUniqueOrThrow({ where: { id: live.id } })).voidedAt).toBeNull();
  });

  it("sin abonos cancela igual", async () => {
    const { id } = await mkOrder();
    expect(asOrder(await cancel(id))).toMatchObject({ status: "CANCELADA", paid: "0.00", pending: "0.00", payments: [] });
  });
});

describe("pendiente de una orden CANCELADA", () => {
  it("es 0.00 aunque el total sea mayor; paid sigue siendo la suma real de abonos vigentes; el listado coincide", async () => {
    const { id } = await mkOrder(); // total 300
    await cancel(id);
    const live = await api.prisma.payment.create({ data: { orderId: id, amount: "40", paidAt: new Date(TODAY) } });
    expect(live.id).toBeGreaterThan(0);
    expect(asOrder(await get(id))).toMatchObject({ status: "CANCELADA", total: "300.00", paid: "40.00", pending: "0.00" });
    const [row] = (await api.call("GET", "/orders", undefined, token)).body as unknown as Record<string, unknown>[];
    expect(row).toMatchObject({ status: "CANCELADA", paid: "40.00", pending: "0.00" });
  });
});

// El candado de fila serializa abonar, anular, editar y cancelar. El ganador varía entre corridas:
// aquí solo se aserta lo que debe cumplirse con cualquier orden de llegada (invariantes y códigos permitidos).
describe("concurrencia", () => {
  const ITER = 20;
  const TIMEOUT = 15_000;
  const editBody = (customerId: number, productId: number, kg: string) => ({
    customerId,
    concept: "Pedido",
    items: [{ productId, kg, unitPrice: "100" }],
  });
  /** Orden de 300.00 sobre un cliente y un producto ya creados (stock de sobra para todas las vueltas). */
  const newOrder = async (customerId: number, productId: number) =>
    asOrder(await api.call("POST", "/orders", { customerId, concept: "Pedido", items: [{ productId, kg: "3", unitPrice: "100" }] }, token)).id;
  /** Lanza todas las llamadas a la vez, rotando y alternando el sentido del orden de salida cada vuelta; devuelve los resultados en el orden original. */
  async function race(i: number, fns: (() => Promise<Res>)[]) {
    const n = fns.length;
    const starts = fns.map((_, k) => (k + i) % n);
    if (Math.floor(i / n) % 2) starts.reverse();
    const out: Res[] = [];
    await Promise.all(starts.map(async (k) => void (out[k] = await fns[k]!())));
    return out;
  }

  it("abono × PUT que baja el total: siempre abonado <= total; solo 201/409 y 200/409", async () => {
    const customerId = await mkCustomer();
    const productId = await mkProduct("1000");
    for (let i = 0; i < ITER; i++) {
      const id = await newOrder(customerId, productId); // 300.00
      await pay(id, { amount: "100", paidAt: TODAY }); // pendiente 200.00
      const [abono, edit] = await race(i, [
        () => pay(id, { amount: "150", paidAt: TODAY }), // cabe hoy; si el PUT gana (total 200) ya no
        () => put(id, editBody(customerId, productId, "2")), // total 200.00; si el abono gana ya no cabe
      ]) as [Res, Res];
      expect([201, 409]).toContain(abono.status);
      expect([200, 409]).toContain(edit.status);
      if (abono.status === 409) expect(abono.body.code).toBe("ABONO_EXCEDE_PENDIENTE");
      if (edit.status === 409) expect(edit.body.code).toBe("TOTAL_MENOR_A_ABONADO");
      const o = asOrder(await get(id));
      expect(Number(o.paid), `vuelta ${i}`).toBeLessThanOrEqual(Number(o.total));
    }
  }, TIMEOUT);

  it("abono × cancelar: una orden cancelada nunca conserva un abono vigente", async () => {
    const customerId = await mkCustomer();
    const productId = await mkProduct("1000");
    for (let i = 0; i < ITER; i++) {
      const id = await newOrder(customerId, productId);
      const [abono, cancelled] = await race(i, [() => pay(id, { amount: "100", paidAt: TODAY }), () => cancel(id)]) as [Res, Res];
      expect([201, 409]).toContain(abono.status);
      if (abono.status === 409) expect(abono.body.code).toBe("ORDEN_CANCELADA");
      expect(cancelled.status).toBe(200);
      const o = asOrder(await get(id));
      expect(o.status).toBe("CANCELADA");
      expect(o).toMatchObject({ paid: "0.00", pending: "0.00" });
      expect(await api.prisma.payment.count({ where: { orderId: id, voidedAt: null } }), `vuelta ${i}`).toBe(0);
      // Si el abono entró antes de cancelar, quedó anulado por la cancelación.
      expect(o.payments.map((p) => p.voidReason)).toEqual(abono.status === 201 ? [`Orden #${id} cancelada`] : []);
    }
  }, TIMEOUT);

  it("anular × anular × cancelar: el abono termina anulado, con el motivo del ganador", async () => {
    const customerId = await mkCustomer();
    const productId = await mkProduct("1000");
    for (let i = 0; i < ITER; i++) {
      const id = await newOrder(customerId, productId);
      const payment = asOrder(await pay(id, { amount: "100", paidAt: TODAY })).payments[0]!;
      const [a, b, cancelled] = await race(i, [
        () => voidPay(id, payment.id, { reason: "A" }),
        () => voidPay(id, payment.id, { reason: "B" }),
        () => cancel(id),
      ]) as [Res, Res, Res];
      for (const v of [a, b]) {
        expect([200, 409]).toContain(v.status);
        if (v.status === 409) expect(v.body.code).toBe("ORDEN_CANCELADA");
      }
      expect(cancelled.status).toBe(200);
      const row = await api.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
      expect(row.voidedAt, `vuelta ${i}`).not.toBeNull();
      expect(["A", "B", `Orden #${id} cancelada`]).toContain(row.voidReason);
      expect(asOrder(await get(id))).toMatchObject({ status: "CANCELADA", paid: "0.00" });
    }
  }, TIMEOUT);
});
