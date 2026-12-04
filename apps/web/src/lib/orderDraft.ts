/** Borrador de la orden nueva (P6): sessionStorage, sobrevive a recargas y al viaje a "crear cliente". */
/**
 * `pieces`: piezas como texto del campo ('' = sin piezas; solo los productos por pieza lo llenan).
 * `legacy`: solo al editar una orden — la línea vino de la orden original sin piezas (línea en kg heredada). Las líneas
 * nuevas no lo llevan; no viaja a la API ni se guarda en el borrador.
 */
export type DraftLine = { productId: string; kg: string; unitPrice: string; pieces: string; legacy?: boolean }
/** `date`: día de la orden ("YYYY-MM-DD", CDMX). Ausente = hoy (orden nueva) o la fecha original (edición). */
/** `key`: llave del envío de la orden nueva; vive con el borrador para que reintentar tras salir o recargar no duplique. */
export type Draft = { customerId: string; concept: string; items: DraftLine[]; date?: string; key?: string }

const KEY = 'orderDraft'

export const emptyLine: DraftLine = { productId: '', kg: '', unitPrice: '', pieces: '' }
export const emptyDraft: Draft = { customerId: '', concept: '', items: [emptyLine] }

// Un borrador guardado antes de existir `pieces` no pasa el guard: se descarta (se empieza vacío).
const isLine = (v: unknown): v is DraftLine =>
  typeof v === 'object' &&
  v !== null &&
  'productId' in v && typeof v.productId === 'string' &&
  'kg' in v && typeof v.kg === 'string' &&
  'unitPrice' in v && typeof v.unitPrice === 'string' &&
  'pieces' in v && typeof v.pieces === 'string'

const isDraft = (v: unknown): v is Draft =>
  typeof v === 'object' &&
  v !== null &&
  'customerId' in v && typeof v.customerId === 'string' &&
  'concept' in v && typeof v.concept === 'string' &&
  'items' in v && Array.isArray(v.items) && v.items.length > 0 && v.items.every(isLine) &&
  (!('date' in v) || typeof v.date === 'string') && // opcional: un borrador anterior sin fecha sigue valiendo
  (!('key' in v) || typeof v.key === 'string')

export function readDraft(): Draft | null {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
    return isDraft(parsed) ? parsed : null
  } catch {
    return null // storage bloqueado o JSON dañado: se empieza vacío
  }
}

export function writeDraft(d: Draft) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(d))
  } catch {
    // storage bloqueado: sin borrador
  }
}

export function clearDraft() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // storage bloqueado: nada que borrar
  }
}

/** Vincula el cliente recién creado al borrador y lo conserva (flujo "cliente nuevo desde la orden"). */
export const setDraftCustomer = (id: number) => writeDraft({ ...(readDraft() ?? emptyDraft), customerId: String(id) })
