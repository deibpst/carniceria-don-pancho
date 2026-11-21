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
 * Saldo pendiente por cliente: suma de (total − abonado) de sus órdenes ACTIVA, con la misma regla
 * de truncado por línea que `toOrder`. Solo aparecen clientes con órdenes ACTIVA.
 * shortcut: carga todas las órdenes activas en memoria; pasar a SQL si los clientes u órdenes crecen mucho.
 */
export async function pendingByCustomer(prisma: PrismaClient, customerId?: number): Promise<Map<number, Prisma.Decimal>> {
  const rows = await prisma.order.findMany({
    where: { status: "ACTIVA", ...(customerId !== undefined && { customerId }) },
    select: {
      customerId: true,
      items: { select: { kg: true, unitPrice: true } },
      payments: { select: { amount: true, voidedAt: true } },
    },
  });
  const pending = new Map<number, Prisma.Decimal>();
  for (const o of rows) {
    const owed = orderTotal(o.items.map((i) => lineTotal(i.kg, i.unitPrice))).minus(paidOf(o.payments));
    pending.set(o.customerId, (pending.get(o.customerId) ?? new Prisma.Decimal(0)).add(owed));
  }
  return pending;
}
