import { instant, wall } from "@don-pancho/contract";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { lineTotal, orderTotal } from "./money.js";

/** Abonado = suma de abonos no anulados. Todo en Decimal: nunca floats al comparar contra el pendiente. */
export const paidOf = (payments: { amount: Prisma.Decimal; voidedAt: Date | null }[]) =>
  payments.reduce((sum, p) => (p.voidedAt ? sum : sum.add(p.amount)), new Prisma.Decimal(0));

/** Inicio (UTC) del día siguiente en CDMX: un `paidAt` igual o posterior es fecha futura; cualquier hora de hoy vale. */
export const startOfTomorrow = (now: Date): Date => {
  const today = new Date(wall(now.getTime()));
  return new Date(instant(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1)));
};

/**
 * Reparte un abono general entre órdenes en el orden dado (el llamador las ordena de la más antigua a la
 * más nueva): cada una recibe hasta su pendiente. Omite pendientes ≤ 0 y nunca genera partes de 0.
 * Si el monto excede la suma de pendientes, el sobrante no se reparte (la ruta lo rechaza antes).
 */
export function allocate(amount: Prisma.Decimal, orders: { id: number; pending: Prisma.Decimal }[]): { orderId: number; amount: Prisma.Decimal }[] {
  const parts: { orderId: number; amount: Prisma.Decimal }[] = [];
  let left = amount;
  for (const o of orders) {
    if (!left.gt(0)) break;
    if (!o.pending.gt(0)) continue;
    const part = Prisma.Decimal.min(left, o.pending);
    parts.push({ orderId: o.id, amount: part });
    left = left.minus(part);
  }
  return parts;
}

/**
 * Saldo pendiente por cliente: suma de (total − abonado) de sus órdenes ACTIVA, con la misma regla
 * de truncado por línea que `toOrder`. Solo aparecen clientes con órdenes ACTIVA.
 * Con `before`: solo órdenes creadas antes de esa fecha y abonos vigentes con `paidAt` antes de ella
 * (lo que se debía en ese momento; sirve de saldo anterior de un periodo).
 * shortcut: carga todas las órdenes activas en memoria; pasar a SQL si los clientes u órdenes crecen mucho.
 */
export async function pendingByCustomer(
  prisma: PrismaClient,
  customerId?: number,
  before?: Date,
): Promise<Map<number, Prisma.Decimal>> {
  const rows = await prisma.order.findMany({
    where: {
      status: "ACTIVA",
      ...(customerId !== undefined && { customerId }),
      ...(before && { createdAt: { lt: before } }),
    },
    select: {
      customerId: true,
      items: { select: { kg: true, unitPrice: true } },
      payments: { select: { amount: true, voidedAt: true }, ...(before && { where: { paidAt: { lt: before } } }) },
    },
  });
  const pending = new Map<number, Prisma.Decimal>();
  for (const o of rows) {
    const owed = orderTotal(o.items.map((i) => lineTotal(i.kg, i.unitPrice))).minus(paidOf(o.payments));
    pending.set(o.customerId, (pending.get(o.customerId) ?? new Prisma.Decimal(0)).add(owed));
  }
  return pending;
}
