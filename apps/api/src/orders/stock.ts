import { Prisma } from "../generated/prisma/client.js";
import type { Dec } from "./money.js";

interface Line {
  productId: number;
  kg: Dec;
  /** Con valor, la línea mueve piezas (y no kg); sin él (null/ausente), mueve kg. Se decide por línea, no por el producto. */
  pieces?: number | null | undefined;
}

/** Cambio de stock de un producto: kg y piezas son columnas separadas. */
export interface StockChange {
  kg: Prisma.Decimal;
  pieces: number;
}

/**
 * Cambio de stock por producto al pasar de las líneas `before` a `after`: Σ before − Σ after
 * (crear = stockDelta([], items); cancelar = stockDelta(items, [])). Positivo = vuelve stock.
 * Cada línea cuenta en UNA sola columna (piezas si trae `pieces`, si no kg), así cancelar o editar
 * una orden vieja devuelve exactamente lo que descontó aunque el producto haya cambiado de modo.
 * Omite productos sin diferencia. Orden por id: todas las transacciones bloquean filas en el
 * mismo orden, así dos órdenes simultáneas no se bloquean entre sí (deadlock).
 */
export function stockDelta(before: Line[], after: Line[]): Map<number, StockChange> {
  const sums = new Map<number, StockChange>();
  const add = (l: Line, sign: 1 | -1) => {
    const s = sums.get(l.productId) ?? { kg: new Prisma.Decimal(0), pieces: 0 };
    if (l.pieces != null) s.pieces += l.pieces * sign;
    else s.kg = s.kg.add(new Prisma.Decimal(l.kg).mul(sign));
    sums.set(l.productId, s);
  };
  before.forEach((l) => add(l, 1));
  after.forEach((l) => add(l, -1));
  return new Map([...sums].filter(([, d]) => !d.kg.isZero() || d.pieces !== 0).sort(([a], [b]) => a - b));
}

/**
 * Bloquea las filas de producto (por id, mismo orden siempre) hasta el fin de la transacción: pedidos,
 * ajustes y cambios de modo del mismo producto se serializan, y nadie lee el modo mientras otro lo cambia.
 */
export const lockProducts = (tx: Prisma.TransactionClient, ids: number[]) =>
  tx.$queryRaw`SELECT id FROM "Product" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
