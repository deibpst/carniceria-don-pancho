import { Prisma } from "../generated/prisma/client.js";
import type { Dec } from "./money.js";

interface Line {
  productId: number;
  kg: Dec;
}

/**
 * Cambio de stock por producto al pasar de las líneas `before` a `after`: Σ before − Σ after
 * (crear = stockDelta([], items); cancelar = stockDelta(items, [])). Positivo = vuelve stock.
 * Omite productos sin diferencia. Orden por id: todas las transacciones bloquean filas en el
 * mismo orden, así dos órdenes simultáneas no se bloquean entre sí (deadlock).
 */
export function stockDelta(before: Line[], after: Line[]): Map<number, Prisma.Decimal> {
  const sums = new Map<number, Prisma.Decimal>();
  const add = (l: Line, sign: 1 | -1) => {
    const kg = new Prisma.Decimal(l.kg).mul(sign);
    sums.set(l.productId, (sums.get(l.productId) ?? new Prisma.Decimal(0)).add(kg));
  };
  before.forEach((l) => add(l, 1));
  after.forEach((l) => add(l, -1));
  return new Map([...sums].filter(([, d]) => !d.isZero()).sort(([a], [b]) => a - b));
}
