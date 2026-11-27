import { period as periodSchema, type Period } from '@don-pancho/contract'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAddCustomerPayment, useStatement } from '../api/statement'
import LoadError from '../components/LoadError'
import PaymentForm from '../components/PaymentForm'
import SelectField from '../components/SelectField'
import { ListSkeleton } from '../components/Skeleton'
import WhatsAppIcon from '../components/WhatsAppIcon'
import { BUSINESS } from '../lib/business'
import { periodLabelText, qtyLabel } from '../lib/labels'
import { formatDay, moneyGrouped, periodLabel, whatsappUrl } from '../lib/statement'
import { downloadStatementPdf } from '../lib/statementPdf'
import { useCanEdit } from '../mode'

/**
 * Lectura (también en Móvil): vista previa y Descargar PDF (también en Móvil, pedido del cliente 2026-11-27).
 * WhatsApp y registrar abono solo en PC (P5).
 */
export default function StatementPage() {
  const id = Number(useParams().id)
  const canEdit = useCanEdit()
  const [period, setPeriod] = useState<Period>('month')
  const statement = useStatement(id, period)
  const addPayment = useAddCustomerPayment()
  const download = useMutation({ mutationFn: (s: NonNullable<typeof statement.data>) => downloadStatementPdf(s, period) })
  const whatsapp = statement.data && whatsappUrl(statement.data.customer.phone)

  return (
    <section className="content">
      <h1>Estado de cuenta</h1>
      <div className="toolbar">
        <Link className="button button-ghost" to="/clientes">
          Volver a clientes
        </Link>
        <SelectField label="Periodo" value={period} onChange={(e) => setPeriod(periodSchema.parse(e.target.value))}>
          {Object.entries(periodLabelText).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        {statement.data && (
          <button className="button" disabled={download.isPending} onClick={() => download.mutate(statement.data)}>
            {download.isPending ? 'Generando PDF…' : 'Descargar PDF'}
          </button>
        )}
        {canEdit && statement.data && (
          <>
            {whatsapp ? (
              <a className="button button-ghost" href={whatsapp} target="_blank" rel="noopener noreferrer">
                <WhatsAppIcon />
                Enviar por WhatsApp
              </a>
            ) : (
              <>
                <button className="button button-ghost" disabled>
                  <WhatsAppIcon />
                  Enviar por WhatsApp
                </button>
                <p className="muted">Teléfono inválido: corrígelo en Clientes.</p>
              </>
            )}
          </>
        )}
      </div>
      {download.isError && (
        <p role="alert" className="error">
          No se pudo generar el PDF
        </p>
      )}
      {statement.isPending ? (
        <ListSkeleton rows={4} />
      ) : statement.isError ? (
        <LoadError error={statement.error} retry={() => void statement.refetch()} />
      ) : (
        <ul className="list">
          <li className="row">
            <div className="row-main">
              <strong>{statement.data.customer.name}</strong>
              <span className="muted">{periodLabel(statement.data.range)}</span>
            </div>
            <div className="row-main">
              <strong>{BUSINESS.name}</strong>
              <span className="muted">
                {BUSINESS.address} · Tel. {BUSINESS.phone}
              </span>
            </div>
          </li>
          <li className="row">
            <strong>Saldo anterior</strong>
            <strong>{moneyGrouped(statement.data.previousBalance)}</strong>
          </li>
          {statement.data.orders.length === 0 && <li className="muted">Sin órdenes en este periodo.</li>}
          {statement.data.orders.flatMap((o) => [
            <li key={o.id} className="row">
              <div className="row-main">
                <strong>{o.concept}</strong>
                <span className="muted">
                  Orden #{o.id} · {formatDay(o.createdAt)}
                </span>
              </div>
              <strong>{moneyGrouped(o.total)}</strong>
            </li>,
            ...o.items.map((l) => (
              <li key={`${o.id}-${l.id}`} className="row">
                <div className="row-main">
                  <span>{l.productName}</span>
                  <span className="muted">
                    {qtyLabel(l)} × {moneyGrouped(l.unitPrice)}
                  </span>
                </div>
                <span>{moneyGrouped(l.lineTotal)}</span>
              </li>
            )),
            <li key={`${o.id}-saldo`} className="row">
              <span className="muted">
                Abonado {moneyGrouped(o.paid)} · Pendiente {moneyGrouped(o.pending)}
              </span>
            </li>,
          ])}
          <li className="row">
            <strong>Total del periodo</strong>
            <strong>{moneyGrouped(statement.data.total)}</strong>
          </li>
        </ul>
      )}
      {statement.isSuccess && (
        <>
          <h2>Abonos del periodo</h2>
          <ul className="list">
            {statement.data.payments.length === 0 && <li className="muted">Sin abonos en este periodo.</li>}
            {statement.data.payments.map((p) => (
              <li key={p.id} className="row">
                <div className="row-main">
                  <span>
                    {formatDay(p.paidAt)} · Abono a orden #{p.orderId} ({p.order.concept}, {formatDay(p.order.createdAt)})
                  </span>
                  {p.voidedAt && <span className="muted">Anulado: {p.voidReason}</span>}
                </div>
                <div className="row-main">
                  <strong>{p.voidedAt ? <s>{moneyGrouped(p.amount)}</s> : moneyGrouped(p.amount)}</strong>
                  <span className="muted">Pendiente de la orden {moneyGrouped(p.order.pending)}</span>
                </div>
              </li>
            ))}
            <li className="row">
              <span>Abonos vigentes del periodo</span>
              <span>{moneyGrouped(statement.data.paidInPeriod)}</span>
            </li>
            <li className="row">
              <strong>Saldo pendiente total</strong>
              <strong>{moneyGrouped(statement.data.balance)}</strong>
            </li>
          </ul>
          {canEdit && Number(statement.data.balance) > 0 && (
            <>
              <h2>Registrar abono</h2>
              <PaymentForm
                submit={(input, onSuccess) => addPayment.mutate({ customerId: id, ...input }, { onSuccess })}
                isPending={addPayment.isPending}
                error={addPayment.error}
                hint="Se aplica a las órdenes más antiguas primero."
              />
            </>
          )}
        </>
      )}
    </section>
  )
}
