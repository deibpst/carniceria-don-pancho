import type { Order } from '@don-pancho/contract'
import { useState } from 'react'
import { useAddPayment, useVoidPayment } from '../api/orders'
import Field from '../components/Field'
import FormError from '../components/FormError'
import { dayStartIso, todayYmd } from '../lib/dates'
import { money } from '../lib/labels'
import { formatDay } from '../lib/statement'

/**
 * Abonos de una orden. La lista se ve siempre (anulados tachados con su motivo); registrar y anular
 * solo con `canEdit` y orden ACTIVA. Los montos son los del servidor: aquí no se calcula dinero.
 */
export default function OrderPayments({ order, canEdit }: { order: Order; canEdit: boolean }) {
  const add = useAddPayment()
  const voidPayment = useVoidPayment()
  // Hoy se calcula en cada render (pantalla abierta pasada la medianoche CDMX). `date: null` = el usuario no ha elegido
  // fecha: se usa `today`, así el valor por defecto nunca pisa lo que ya escribió.
  // oxlint-disable-next-line react/purity -- leer el reloj en cada render es lo que se quiere aquí
  const today = todayYmd(new Date())
  const [form, setForm] = useState<{ amount: string; date: string | null; note: string }>({ amount: '', date: null, note: '' })
  const date = form.date ?? today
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
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault()
            const note = form.note.trim()
            add.mutate(
              { id: order.id, amount: form.amount.trim(), paidAt: dayStartIso(date), ...(note ? { note } : {}) },
              { onSuccess: () => setForm({ amount: '', date: null, note: '' }) },
            )
          }}
        >
          <Field label="Monto" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          <Field label="Fecha" type="date" max={today} value={date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          <label className="field">
            Nota (opcional)
            <input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </label>
          <button className="button" disabled={add.isPending}>
            Registrar abono
          </button>
        </form>
      )}
      <FormError error={add.error} />
    </>
  )
}
