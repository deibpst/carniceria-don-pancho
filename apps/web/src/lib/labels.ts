import type { Category, Period } from '@don-pancho/contract'

export const categoryLabel: Record<Category, string> = {
  RES_CARNE: 'Res carne',
  RES_VISCERAS: 'Res vísceras',
  PUERCO: 'Puerco',
  POLLO: 'Pollo',
  EMBUTIDOS: 'Embutidos',
  CORTES_PREMIUM: 'Cortes premium',
}

/** Decimal del servidor tal cual, con signo de pesos: la web no recalcula ni redondea dinero (P8). */
export const money = (decimal: string) => `$${decimal}`

export const periodLabelText: Record<Period, string> = { week: 'Semana', fortnight: 'Quincena', month: 'Mes', year: 'Año' }
