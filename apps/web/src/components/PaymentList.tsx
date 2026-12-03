import type { Payment } from '@don-pancho/contract'
import { useState } from 'react'
import { useVoidPayment } from '../api/orders'
import { money } from '../lib/labels'
import { formatDay } from '../lib/statement'
import Field from './Field'
import FormError from './FormError'

/** Abonos de una orden o del saldo inicial: anulados tachados con su motivo; anular (con motivo) solo si `editable`. */
export default function PaymentList({ orderId, payments, editable }: { orderId: number; payments: Payment[]; editable: boolean }) {
  const voidPayment = useVoidPayment()
  const [voiding, setVoiding] = useState<{ id: number; reason: string } | null>(null)

  return (
    <>
      {payments.length === 0 ? (
        <p className="muted">Sin abonos.</p>
      ) : (
        <ul className="list">
          {payments.map((p) => (
            <li key={p.id} className="row">
              <div className="row-main">
                <strong>{p.voidedAt ? <s>{money(p.amount)}</s> : money(p.amount)}</strong>
                <span className="muted">
                  {formatDay(p.paidAt)}
                  {p.note ? ` · ${p.note}` : ''}
                </span>
                {p.voidedAt && <span className="muted">Anulado: {p.voidReason}</span>}
              </div>
              {editable &&
                !p.voidedAt &&
                (voiding?.id === p.id ? (
                  <form
                    className="toolbar"
                    onSubmit={(e) => {
                      e.preventDefault()
                      voidPayment.mutate(
                        { id: orderId, paymentId: p.id, reason: voiding.reason.trim() },
                        { onSuccess: () => setVoiding(null) },
                      )
                    }}
                  >
                    <Field label="Motivo" value={voiding.reason} onChange={(e) => setVoiding({ id: p.id, reason: e.target.value })} />
                    <button className="button" disabled={voidPayment.isPending}>
                      Sí, anular
                    </button>
                    <button type="button" className="button button-ghost" onClick={() => setVoiding(null)}>
                      No
                    </button>
                  </form>
                ) : (
                  <button
                    className="button button-ghost"
                    aria-label={`Anular abono de ${money(p.amount)}`}
                    onClick={() => setVoiding({ id: p.id, reason: '' })}
                  >
                    Anular
                  </button>
                ))}
            </li>
          ))}
        </ul>
      )}
      <FormError error={voidPayment.error} />
    </>
  )
}
