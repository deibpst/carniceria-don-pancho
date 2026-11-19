/** Borrador de la orden nueva (P6): sessionStorage, sobrevive a recargas y al viaje a "crear cliente". */
export type DraftLine = { productId: string; kg: string; unitPrice: string }
export type Draft = { customerId: string; concept: string; items: DraftLine[] }

const KEY = 'orderDraft'

export const emptyLine: DraftLine = { productId: '', kg: '', unitPrice: '' }
export const emptyDraft: Draft = { customerId: '', concept: '', items: [emptyLine] }

const isLine = (v: unknown): v is DraftLine =>
  typeof v === 'object' &&
  v !== null &&
  'productId' in v && typeof v.productId === 'string' &&
  'kg' in v && typeof v.kg === 'string' &&
  'unitPrice' in v && typeof v.unitPrice === 'string'

const isDraft = (v: unknown): v is Draft =>
  typeof v === 'object' &&
  v !== null &&
  'customerId' in v && typeof v.customerId === 'string' &&
  'concept' in v && typeof v.concept === 'string' &&
  'items' in v && Array.isArray(v.items) && v.items.length > 0 && v.items.every(isLine)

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
