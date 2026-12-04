import type { PaymentInput } from '@don-pancho/contract'
import { useState } from 'react'
import { dayStartIso, todayYmd } from '../lib/dates'
import { useIsWide } from '../lib/useIsWide'
import Field from './Field'
import FormError from './FormError'

/** Id del campo "Monto": hay un solo formulario de abono por pantalla. */
const AMOUNT_ID = 'abono-monto'

/** En pantalla angosta el formulario queda muy abajo: enfocar "Monto" desplaza hasta él. */
export function PaymentJumpButton() {
  return (
    <button type="button" className="button" aria-label="Ir a registrar abono" onClick={() => document.getElementById(AMOUNT_ID)?.focus()}>
      Registrar abono
    </button>
  )
}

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
  pending,
}: {
  submit: (input: PaymentInput, onSuccess: () => void) => void
  isPending: boolean
  error: unknown
  hint?: string
  /** Saldo ya formateado; se repite junto al formulario en pantalla angosta, donde el de arriba queda fuera de la vista. */
  pending: string
}) {
  const wide = useIsWide()
  // Hoy se calcula en cada render (pantalla abierta pasada la medianoche CDMX). `date: null` = el usuario no ha elegido
  // fecha: se usa `today`, así el valor por defecto nunca pisa lo que ya escribió.
  // oxlint-disable-next-line react/purity -- leer el reloj en cada render es lo que se quiere aquí
  const today = todayYmd(new Date())
  const [form, setForm] = useState<{ amount: string; date: string | null; note: string }>({ amount: '', date: null, note: '' })
  const date = form.date ?? today

  return (
    <>
      {!wide && <p className="muted">Pendiente {pending}</p>}
      <form
        className={wide ? 'toolbar' : 'form'}
        onSubmit={(e) => {
          e.preventDefault()
          const note = form.note.trim()
          submit({ amount: form.amount.trim(), paidAt: dayStartIso(date), ...(note ? { note } : {}) }, () =>
            setForm({ amount: '', date: null, note: '' }),
          )
        }}
      >
        <Field id={AMOUNT_ID} label="Monto" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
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
