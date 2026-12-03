import type { OpeningBalance } from '@don-pancho/contract'
import { useSaveOpeningBalance } from '../api/statement'
import Field from '../components/Field'
import FormError from '../components/FormError'
import PaymentList from '../components/PaymentList'
import { dayStartIso, todayYmd } from '../lib/dates'
import { formatDay, moneyGrouped } from '../lib/statement'

/** Capturar o sobrescribir el saldo inicial. Campos no controlados: `key` en el llamador los rellena tras guardar. */
function OpeningBalanceForm({ customerId, current }: { customerId: number; current: OpeningBalance | null }) {
  const save = useSaveOpeningBalance()
  // oxlint-disable-next-line react/purity -- leer el reloj en cada render es lo que se quiere aquí
  const today = todayYmd(new Date())

  return (
    <>
      <form
        className="toolbar"
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          save.mutate({ customerId, amount: String(f.get('amount')).trim(), date: dayStartIso(String(f.get('date'))) })
        }}
      >
        <Field label="Monto del saldo inicial" name="amount" inputMode="decimal" autoComplete="off" defaultValue={current?.amount} />
        <Field label="Fecha del saldo inicial" name="date" type="date" max={today} defaultValue={current ? todayYmd(new Date(current.date)) : today} />
        <button className="button" disabled={save.isPending}>
          Guardar saldo inicial
        </button>
      </form>
      <FormError error={save.error} />
    </>
  )
}

/** Saldo inicial del cliente (compartido entre perfiles): monto, fecha y sus abonos. Capturar y anular solo con `canEdit`. */
export default function OpeningBalanceSection({ customerId, opening, canEdit }: { customerId: number; opening: OpeningBalance | null; canEdit: boolean }) {
  if (!opening && !canEdit) return null
  return (
    <>
      <h2>Saldo inicial</h2>
      {opening ? (
        <>
          <div className="row">
            <div className="row-main">
              <strong>{moneyGrouped(opening.amount)}</strong>
              <span className="muted">{formatDay(opening.date)}</span>
            </div>
            <span className="muted">
              Abonado {moneyGrouped(opening.paid)} · Pendiente {moneyGrouped(opening.pending)}
            </span>
          </div>
          <PaymentList orderId={opening.orderId} payments={opening.payments} editable={canEdit} />
        </>
      ) : (
        <p className="muted">Sin saldo inicial.</p>
      )}
      {canEdit && <OpeningBalanceForm key={opening ? `${opening.amount} ${opening.date}` : 'nuevo'} customerId={customerId} current={opening} />}
    </>
  )
}
