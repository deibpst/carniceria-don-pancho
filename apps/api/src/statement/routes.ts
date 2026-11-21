import { Router } from "express";
import { statementQuery } from "@don-pancho/contract";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { HttpError, parse, parseId } from "../errors.js";
import { toCustomer } from "../customers/routes.js";
import { orderInclude, toOrder, toPayment } from "../orders/routes.js";
import { orderTotal } from "../orders/money.js";
import { pendingByCustomer } from "../orders/payments.js";
import { rangeFor } from "./range.js";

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
    const rows = await prisma.order.findMany({
      where: { customerId: id, status: "ACTIVA", createdAt: { gte: from, lt: to } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: orderInclude,
    });
    const orders = rows.map(toOrder);
    // Abonos por fecha del abono, de cualquier orden del cliente y en cualquier estado (anulados incluidos).
    const paymentRows = await prisma.payment.findMany({
      where: { order: { customerId: id }, paidAt: { gte: from, lt: to } },
      orderBy: [{ paidAt: "asc" }, { id: "asc" }],
      include: { order: { include: orderInclude } },
    });
    const balance = (await pendingByCustomer(prisma, id)).get(id);
    res.json({
      customer: toCustomer(customer),
      range: { from: from.toISOString(), to: to.toISOString() },
      orders,
      total: orderTotal(orders.map((o) => new Prisma.Decimal(o.total))).toFixed(2),
      payments: paymentRows.map((p) => {
        const o = toOrder(p.order); // mismo `pending` que ve la pantalla de la orden
        return { ...toPayment(p), order: { concept: o.concept, createdAt: o.createdAt, pending: o.pending } };
      }),
      // Saldo = pendiente de TODAS las órdenes ACTIVA del cliente, no solo las del periodo.
      balance: (balance ?? new Prisma.Decimal(0)).toFixed(2),
    });
  });

  return r;
}
