import { Router } from "express";
import { openingBalanceInput, paymentInput, statementQuery, type OpeningBalance, type Order } from "@don-pancho/contract";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { HttpError, parse, parseId } from "../errors.js";
import { profileOf } from "../auth/middleware.js";
import { lockCustomer, toCustomer } from "../customers/routes.js";
import { orderInclude, toOrder, toPayment } from "../orders/routes.js";
import { orderTotal } from "../orders/money.js";
import { allocate, countedBefore, countsFor, ordersOf, paidOf, pendingByCustomer, startOfTomorrow } from "../orders/payments.js";
import { rangeFor } from "./range.js";

const toOpening = (o: Order): OpeningBalance => ({
  orderId: o.id, amount: o.total, date: o.createdAt, paid: o.paid, pending: o.pending, payments: o.payments,
});

/** Se monta en `/customers`. `now` es el reloj (inyectable en tests). */
export function statementRouter(prisma: PrismaClient, now: () => Date): Router {
  const r = Router();

  // Orden cronológico (propuesta, P38). Cliente borrado → 404 como el resto de rutas de clientes (P25).
  r.get("/:id/statement", async (req, res) => {
    const id = parseId(req.params.id);
    const { period } = parse(statementQuery, req.query);
    const customer = await prisma.customer.findFirst({ where: { id, deletedAt: null } });
    if (!customer) throw new HttpError(404, "NO_ENCONTRADO", "Cliente no encontrado");
    const { from, to } = rangeFor(period, now());
    const profile = profileOf(res);
    const rows = await prisma.order.findMany({
      where: { ...ordersOf(profile), customerId: id, status: "ACTIVA", createdAt: { gte: from, lt: to } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: orderInclude,
    });
    const orders = rows.map(toOrder);
    // Abonos por fecha del abono, de cualquier orden del cliente y en cualquier estado (anulados incluidos).
    const paymentRows = await prisma.payment.findMany({
      where: { order: { ...countsFor(profile), customerId: id }, paidAt: { gte: from, lt: to } },
      orderBy: [{ paidAt: "asc" }, { id: "asc" }],
      include: { order: { include: orderInclude } },
    });
    const opening = await prisma.order.findFirst({ where: { customerId: id, openingAmount: { not: null } }, include: orderInclude });
    const balance = (await pendingByCustomer(prisma, { ...countsFor(profile), customerId: id })).get(id);
    // Saldo anterior = saldo inicial + órdenes anteriores a `from`, menos los abonos anteriores a `from`.
    const previous = (await pendingByCustomer(prisma, { ...countedBefore(profile, from), customerId: id }, from)).get(id);
    res.json({
      customer: toCustomer(customer),
      profile,
      openingBalance: opening ? toOpening(toOrder(opening)) : null,
      range: { from: from.toISOString(), to: to.toISOString() },
      orders,
      total: orderTotal(orders.map((o) => new Prisma.Decimal(o.total))).toFixed(2),
      previousBalance: (previous ?? new Prisma.Decimal(0)).toFixed(2),
      paidInPeriod: paidOf(paymentRows).toFixed(2), // `paidOf` excluye los anulados
      payments: paymentRows.map((p) => {
        const o = toOrder(p.order); // mismo `pending` que ve la pantalla de la orden
        const openingBalance = p.order.openingAmount !== null;
        return { ...toPayment(p), order: { concept: o.concept, createdAt: o.createdAt, pending: o.pending, openingBalance } };
      }),
      // Saldo = saldo inicial + TODAS las órdenes ACTIVA del cliente en este perfil, no solo las del periodo.
      balance: (balance ?? new Prisma.Decimal(0)).toFixed(2),
    });
  });

  /**
   * Abono general: un monto para el cliente, repartido primero al saldo inicial y luego entre sus órdenes ACTIVA
   * del perfil, de la más antigua a la más nueva (por fecha de la orden). Se guarda como un abono normal por orden, así que se anula parte por parte.
   * Las filas de orden se bloquean antes de leer el pendiente: serializa contra editar, cancelar, abonar y anular.
   */
  r.post("/:id/payments", async (req, res) => {
    const id = parseId(req.params.id);
    const input = parse(paymentInput, req.body);
    if (new Date(input.paidAt) >= startOfTomorrow(now())) throw new HttpError(400, "VALIDACION", "La fecha del abono no puede ser futura");
    const amount = new Prisma.Decimal(input.amount);
    const profile = profileOf(res);
    const created = await prisma.$transaction(async (tx) => {
      if (!(await tx.customer.findFirst({ where: { id, deletedAt: null }, select: { id: true } }))) {
        throw new HttpError(404, "NO_ENCONTRADO", "Cliente no encontrado");
      }
      await tx.$queryRaw`SELECT id FROM "Order" WHERE "customerId" = ${id} AND status = 'ACTIVA' ORDER BY id FOR UPDATE`;
      const rows = await tx.order.findMany({
        where: { ...countsFor(profile), customerId: id, status: "ACTIVA" },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        include: orderInclude,
      });
      rows.sort((a, b) => Number(a.openingAmount === null) - Number(b.openingAmount === null)); // saldo inicial primero
      const pendings = rows.map(toOrder).map((o) => ({ id: o.id, pending: new Prisma.Decimal(o.pending) }));
      const pending = pendings.reduce((sum, o) => sum.add(o.pending), new Prisma.Decimal(0));
      if (amount.gt(pending)) {
        throw new HttpError(
          409,
          "ABONO_EXCEDE_PENDIENTE",
          `El abono ($${amount.toFixed(2)}) es mayor al saldo pendiente del cliente ($${pending.toFixed(2)})`,
          { pending: pending.toFixed(2) },
        );
      }
      const parts = allocate(amount, pendings);
      await tx.order.updateMany({ where: { id: { in: parts.map((p) => p.orderId) } }, data: { updatedAt: now() } });
      const payments = [];
      for (const part of parts) {
        payments.push(await tx.payment.create({ data: { orderId: part.orderId, amount: part.amount, paidAt: new Date(input.paidAt), note: input.note || null } }));
      }
      return payments;
    });
    res.status(201).json({ payments: created.map(toPayment) });
  });

  // Saldo inicial: crea o sobrescribe la fila única del cliente. El candado del cliente evita que dos guardados creen dos.
  r.put("/:id/opening-balance", async (req, res) => {
    const id = parseId(req.params.id);
    const input = parse(openingBalanceInput, req.body);
    if (new Date(input.date) >= startOfTomorrow(now())) throw new HttpError(400, "VALIDACION", "La fecha del saldo inicial no puede ser futura");
    const profile = profileOf(res);
    res.json(
      await prisma.$transaction(async (tx) => {
        if (!(await lockCustomer(tx, id, "UPDATE"))) throw new HttpError(404, "NO_ENCONTRADO", "Cliente no encontrado");
        const current = await tx.order.findFirst({ where: { customerId: id, openingAmount: { not: null } }, select: { id: true } });
        const data = { openingAmount: input.amount, createdAt: new Date(input.date) };
        // El update bloquea la fila: un abono en curso termina antes de leer lo abonado.
        const saved = current
          ? await tx.order.update({ where: { id: current.id }, data, include: orderInclude })
          : await tx.order.create({ data: { ...data, customerId: id, concept: "Saldo inicial", profile }, include: orderInclude });
        const row = toOrder(await tx.order.findUniqueOrThrow({ where: { id: saved.id }, include: orderInclude }));
        if (new Prisma.Decimal(row.paid).gt(row.total)) {
          throw new HttpError(409, "TOTAL_MENOR_A_ABONADO", `El saldo inicial ($${row.total}) es menor a lo ya abonado ($${row.paid})`, { paid: row.paid });
        }
        return toOpening(row);
      }),
    );
  });

  return r;
}
