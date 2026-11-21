import { afterEach, describe, expect, it } from 'vitest'
import { clearDraft, emptyDraft, emptyLine, readDraft, setDraftCustomer, writeDraft } from './orderDraft'

afterEach(() => clearDraft())

describe('borrador de la orden', () => {
  it('la línea vacía lleva `pieces` vacío y el borrador se guarda y se lee tal cual', () => {
    expect(emptyLine).toEqual({ productId: '', kg: '', unitPrice: '', pieces: '' })
    const d = { customerId: '1', concept: 'Fiesta', items: [{ productId: '9', kg: '20', unitPrice: '120.00', pieces: '1' }] }
    writeDraft(d)
    expect(readDraft()).toEqual(d)
  })

  it('un borrador viejo (líneas sin `pieces`) se descarta: se empieza vacío', () => {
    sessionStorage.setItem('orderDraft', JSON.stringify({ customerId: '1', concept: 'Fiesta', items: [{ productId: '7', kg: '2', unitPrice: '175.00' }] }))
    expect(readDraft()).toBeNull()
  })

  it('`pieces` que no es texto, o JSON dañado, también se descarta', () => {
    sessionStorage.setItem('orderDraft', JSON.stringify({ customerId: '', concept: '', items: [{ productId: '7', kg: '2', unitPrice: '1', pieces: 3 }] }))
    expect(readDraft()).toBeNull()
    sessionStorage.setItem('orderDraft', '{no es json')
    expect(readDraft()).toBeNull()
  })

  it('setDraftCustomer sobre un borrador viejo parte del borrador vacío', () => {
    sessionStorage.setItem('orderDraft', JSON.stringify({ customerId: '', concept: 'Viejo', items: [{ productId: '7', kg: '2', unitPrice: '1' }] }))
    setDraftCustomer(4)
    expect(readDraft()).toEqual({ ...emptyDraft, customerId: '4' })
  })
})
