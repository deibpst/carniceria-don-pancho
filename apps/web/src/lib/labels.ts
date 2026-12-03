import type { Category, Period, Product } from '@don-pancho/contract'

export const categoryLabel: Record<Category, string> = {
  RES_CARNE: 'Res carne',
  RES_VISCERAS: 'Res vísceras',
  PUERCO: 'Puerco',
  POLLO: 'Pollo',
  EMBUTIDOS: 'Embutidos',
  CORTES_PREMIUM: 'Cortes premium',
  MENUDEO_RES: 'Res',
  MENUDEO_PUERCO: 'Puerco',
}

/** Decimal del servidor tal cual, con signo de pesos: la web no recalcula ni redondea dinero (P8). */
export const money = (decimal: string) => `$${decimal}`

/** Cantidad de una línea tal cual la manda la API: por pieza "1 pz · 20.000 kg", por kg "2.000 kg". */
export const qtyLabel = (l: { kg: string; pieces: number | null }) => (l.pieces === null ? `${l.kg} kg` : `${l.pieces} pz · ${l.kg} kg`)

/** Stock de un producto: en piezas si se cuenta por pieza, si no en kg. */
export const stockLabel = (p: Pick<Product, 'countsPieces' | 'stockKg' | 'stockPieces'>) =>
  p.countsPieces ? `${p.stockPieces} pz` : `${p.stockKg} kg`

/** Producto por pieza con kg congelados de órdenes anteriores (stockKg ≠ 0): se muestra, no se bloquea. `null` si no aplica. */
export const legacyKgLabel = (p: Pick<Product, 'countsPieces' | 'stockKg'>) =>
  !p.countsPieces || Number(p.stockKg) === 0
    ? null
    : `${p.stockKg.startsWith('-') ? '- ' + p.stockKg.slice(1) : '+ ' + p.stockKg} kg de órdenes anteriores`

export const periodLabelText: Record<Period, string> = { week: 'Semana', fortnight: 'Quincena', month: 'Mes', year: 'Año' }
