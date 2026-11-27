import type { Order } from '@don-pancho/contract'
import { useState } from 'react'
import { useAddPayment, useVoidPayment } from '../api/orders'
import Field from '../components/Field'
import FormError from '../components/FormError'
import PaymentForm from '../components/PaymentForm'
import { money } from '../lib/labels'
import { formatDay } from '../lib/statement'

/**
 * Abonos de una orden. La lista se ve siempre (anulados tachados con su motivo); registrar y anular
 * solo con `canEdit` y orden ACTIVA. Los montos son los del servidor: aquí no se calcula dinero.
 */
export default function OrderPayments({ order, canEdit }: { order: Order; canEdit: boolean }) {
  const add = useAddPayment()
  const voidPayment = useVoidPayment()
  const [voiding, setVoiding] = useState<{ id: number; reason: string } | null>(null)
  const editable = canEdit && order.status === 'ACTIVA'

  return (
    <>
      <h2>Abonos</h2>
      {order.payments.length === 0 ? (
        <p className="muted">Sin abonos.</p>
      ) : (
        <ul className="list">
          {order.payments.map((p) => (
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
                        { id: order.id, paymentId: p.id, reason: voiding.reason.trim() },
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
      {editable && Number(order.pending) > 0 && (
        <PaymentForm
          submit={(input, onSuccess) => add.mutate({ id: order.id, ...input }, { onSuccess })}
          isPending={add.isPending}
          error={add.error}
        />
      )}
    </>
  )
}
