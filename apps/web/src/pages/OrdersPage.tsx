import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useCustomers } from '../api/customers'
import { useOrders } from '../api/orders'
import LoadError from '../components/LoadError'
import SelectField from '../components/SelectField'
import { ListSkeleton } from '../components/Skeleton'
import { dayStartIso, formatDateTime, monthStartYmd, nextDayStartIso } from '../lib/dates'
import { money } from '../lib/labels'
import { formatDay } from '../lib/statement'
import { useIsWide } from '../lib/useIsWide'

const statusLabel: Record<string, string> = { ACTIVA: 'Activa', CANCELADA: 'Cancelada' }

export default function OrdersPage() {
  const [params, setParams] = useSearchParams()
  const wide = useIsWide()
  // Sin paginación en la API: por defecto solo el mes en curso (CDMX); se amplía con las fechas.
  const [monthStart] = useState(() => monthStartYmd(new Date()))
  const desde = params.get('desde') ?? monthStart
  const hasta = params.get('hasta') ?? ''
  const customerId = params.get('cliente') ?? ''
  const status = params.get('estado') ?? ''
  const customers = useCustomers()
  const orders = useOrders({ customerId, status, from: dayStartIso(desde), to: hasta ? nextDayStartIso(hasta) : undefined })

  /** Línea del panel plegado: dice todo lo que está filtrando, para que no parezca que faltan órdenes. */
  const active = [
    `desde ${formatDay(dayStartIso(desde))}`,
    hasta && `hasta ${formatDay(dayStartIso(hasta))}`,
    customerId && (customers.data?.find((c) => String(c.id) === customerId)?.name ?? 'un cliente'),
    statusLabel[status],
  ].filter(Boolean)

  const newOrder = (
    <Link className="button" to="/ordenes/nueva">
      Nueva orden
    </Link>
  )
  const filters = (
    <form
      className={wide ? 'toolbar' : 'form'}
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const next: Record<string, string> = {}
        for (const k of ['cliente', 'estado', 'desde', 'hasta']) {
          const v = String(f.get(k) ?? '')
          if (v) next[k] = v
        }
        e.currentTarget.closest('details')?.removeAttribute('open') // filtrado: se vuelve a ver la lista
        setParams(next)
      }}
    >
      {/* `key`: sin las opciones cargadas el selector no puede tomar el cliente de la URL; se monta de nuevo al llegar. */}
      <SelectField key={customers.data ? 'listo' : 'cargando'} label="Cliente" name="cliente" defaultValue={customerId}>
        <option value="">Todos</option>
        {customers.data?.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </SelectField>
      <SelectField label="Estado" name="estado" defaultValue={status}>
        <option value="">Todos</option>
        {Object.entries(statusLabel).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <label className="field">
        Desde
        <input className="input" type="date" name="desde" defaultValue={desde} required />
      </label>
      <label className="field">
        Hasta
        <input className="input" type="date" name="hasta" defaultValue={hasta} />
      </label>
      <button className="button button-ghost">Filtrar</button>
      {wide && newOrder}
    </form>
  )

  return (
    <section className="content">
      <h1>Órdenes</h1>
      {wide ? (
        filters
      ) : (
        <>
          {newOrder}
          <details className="filters">
            <summary>Filtros · {active.join(' · ')}</summary>
            {filters}
          </details>
        </>
      )}
      {orders.isPending ? (
        <ListSkeleton />
      ) : orders.isLoadingError ? (
        <LoadError error={orders.error} retry={() => void orders.refetch()} />
      ) : orders.data.length === 0 ? (
        <p className="muted">No hay órdenes en este rango.</p>
      ) : (
        <ul className="list">
          {orders.data.map((o) => (
            <li key={o.id}>
              <Link className="row" to={`/ordenes/${o.id}`}>
                <div className="row-main">
                  <strong>
                    #{o.id} · {o.customerName}
                  </strong>
                  <span className="muted">
                    {o.concept} · {formatDateTime(o.createdAt)}
                  </span>
                </div>
                <div className="row-main">
                  <strong>{money(o.total)}</strong>
                  {/* Una cancelada no debe nada: "pendiente $0.00" la haría parecer saldada. */}
                  {o.status === 'ACTIVA' ? <span className="muted">pendiente {money(o.pending)}</span> : <span className="muted">Cancelada</span>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
