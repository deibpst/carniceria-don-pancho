import { instant, wall, type Profile } from "@don-pancho/contract";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { totalOf } from "./money.js";

/** Órdenes de verdad de un perfil (sin la fila del saldo inicial). */
export const ordersOf = (profile: Profile) => ({ profile, openingAmount: null }) satisfies Prisma.OrderWhereInput;
const isOpening = { openingAmount: { not: null } } satisfies Prisma.OrderWhereInput;
/** Filas que cuentan en el saldo de un perfil: sus órdenes y el saldo inicial (compartido). */
export const countsFor = (profile: Profile) => ({ OR: [{ profile }, isOpening] }) satisfies Prisma.OrderWhereInput;
/** Lo que formaba el saldo de un perfil antes de `from`: el saldo inicial cuenta siempre, sea cual sea su fecha. */
export const countedBefore = (profile: Profile, from: Date) => ({ OR: [isOpening, { profile, createdAt: { lt: from } }] }) satisfies Prisma.OrderWhereInput;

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
 * Saldo pendiente por cliente: suma de (total − abonado) de las filas ACTIVA que cumplan `where`, con la misma
 * regla de total que `toOrder`. Solo aparecen clientes con alguna fila.
 * `paidBefore`: solo cuentan los abonos con `paidAt` anterior (para el saldo anterior de un periodo).
 * shortcut: carga todas las órdenes activas en memoria; pasar a SQL si los clientes u órdenes crecen mucho.
 */
export async function pendingByCustomer(
  db: Prisma.TransactionClient | PrismaClient,
  where: Prisma.OrderWhereInput,
  paidBefore?: Date,
): Promise<Map<number, Prisma.Decimal>> {
  const rows = await db.order.findMany({
    where: { ...where, status: "ACTIVA" },
    select: {
      customerId: true,
      openingAmount: true,
      items: { select: { kg: true, unitPrice: true } },
      payments: { select: { amount: true, voidedAt: true }, ...(paidBefore && { where: { paidAt: { lt: paidBefore } } }) },
    },
  });
  const pending = new Map<number, Prisma.Decimal>();
  for (const o of rows) {
    const owed = totalOf(o).minus(paidOf(o.payments));
    pending.set(o.customerId, (pending.get(o.customerId) ?? new Prisma.Decimal(0)).add(owed));
  }
  return pending;
}
