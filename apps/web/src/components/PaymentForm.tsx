import type { PaymentInput } from '@don-pancho/contract'
import { useState } from 'react'
import { dayStartIso, todayYmd } from '../lib/dates'
import Field from './Field'
import FormError from './FormError'

/**
 * Formulario de abono (monto, fecha no futura, nota opcional). Lo usan el abono de una orden y el abono general
 * del estado de cuenta. `submit` manda el abono y avisa con `onSuccess` para limpiar el formulario; el monto es
 * texto tal cual: aquí no se calcula dinero.
 */
export default function PaymentForm({
  submit,
  isPending,
  error,
  hint,
}: {
  submit: (input: PaymentInput, onSuccess: () => void) => void
  isPending: boolean
  error: unknown
  hint?: string
}) {
  // Hoy se calcula en cada render (pantalla abierta pasada la medianoche CDMX). `date: null` = el usuario no ha elegido
  // fecha: se usa `today`, así el valor por defecto nunca pisa lo que ya escribió.
  // oxlint-disable-next-line react/purity -- leer el reloj en cada render es lo que se quiere aquí
  const today = todayYmd(new Date())
  const [form, setForm] = useState<{ amount: string; date: string | null; note: string }>({ amount: '', date: null, note: '' })
  const date = form.date ?? today

  return (
    <>
      <form
        className="toolbar"
        onSubmit={(e) => {
          e.preventDefault()
          const note = form.note.trim()
          submit({ amount: form.amount.trim(), paidAt: dayStartIso(date), ...(note ? { note } : {}) }, () =>
            setForm({ amount: '', date: null, note: '' }),
          )
        }}
      >
        <Field label="Monto" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        <Field label="Fecha" type="date" max={today} value={date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        <label className="field">
          Nota (opcional)
          <input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </label>
        <button className="button" disabled={isPending}>
          Registrar abono
        </button>
      </form>
      {hint && <p className="muted">{hint}</p>}
      <FormError error={error} />
    </>
  )
}
