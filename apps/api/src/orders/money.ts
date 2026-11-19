import { Prisma } from "../generated/prisma/client.js";

/** Decimal de entrada: string del contrato o Decimal de la BD. */
export type Dec = string | Prisma.Decimal;

/** Total de línea (P8): kg × unitPrice truncado a 2 decimales, sin redondear. */
export const lineTotal = (kg: Dec, unitPrice: Dec): Prisma.Decimal =>
  new Prisma.Decimal(kg).mul(unitPrice).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);

/** Total de orden (P8): suma de líneas ya truncadas. */
export const orderTotal = (lines: Prisma.Decimal[]): Prisma.Decimal =>
  lines.reduce((sum, l) => sum.add(l), new Prisma.Decimal(0));
