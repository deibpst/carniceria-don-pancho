import type { Order } from '@don-pancho/contract'
import { useState } from 'react'
import { useAddNote } from '../api/orders'
import FormError from '../components/FormError'
import { formatDateTime } from '../lib/dates'

/**
 * Notas de una orden: texto sin monto que solo se agrega. Es lo único que también se puede escribir en Móvil
 * (cliente, 2026-12-02), por eso no depende de `canEdit`.
 */
export default function OrderNotes({ order }: { order: Order }) {
  const add = useAddNote()
  const [text, setText] = useState('')

  return (
    <>
      <h2>Notas</h2>
      {order.notes.length === 0 ? (
        <p className="muted">Sin notas.</p>
      ) : (
        <ul className="list">
          {order.notes.map((n) => (
            <li key={n.id} className="row">
              <div className="row-main">
                <span className="note">{n.text}</span>
                <span className="muted">{formatDateTime(n.createdAt)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {order.status === 'ACTIVA' && (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault()
            add.mutate({ id: order.id, text: text.trim() }, { onSuccess: () => setText('') })
          }}
        >
          <label className="field">
            Nueva nota
            <textarea className="input" rows={3} maxLength={500} required value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <FormError error={add.error} />
          <button className="button" disabled={add.isPending || !text.trim()}>
            Agregar nota
          </button>
        </form>
      )}
    </>
  )
}
