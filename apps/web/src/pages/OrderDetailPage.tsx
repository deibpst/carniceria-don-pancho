import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useCancelOrder, useOrder } from '../api/orders'
import FormError from '../components/FormError'
import LoadError from '../components/LoadError'
import { PaymentJumpButton } from '../components/PaymentForm'
import { ListSkeleton } from '../components/Skeleton'
import { formatDateTime } from '../lib/dates'
import { money, qtyLabel } from '../lib/labels'
import { useIsWide } from '../lib/useIsWide'
import OrderNotes from './OrderNotes'
import OrderPayments from './OrderPayments'

export default function OrderDetailPage() {
  const id = Number(useParams().id)
  const order = useOrder(id)
  const cancel = useCancelOrder()
  const [confirming, setConfirming] = useState(false)
  const wide = useIsWide()

  return (
    <section className="content">
      <h1>Orden #{id}</h1>
      <div className="toolbar">
        <Link className="button button-ghost" to="/ordenes">
          Volver a órdenes
        </Link>
        {order.data?.status === 'ACTIVA' && (
          <>
            {!wide && Number(order.data.pending) > 0 && <PaymentJumpButton />}
            <Link className="button button-ghost" to={`/ordenes/${id}/editar`}>
              Editar
            </Link>
            {confirming ? (
              <>
                <span>
                  {Number(order.data.paid) > 0
                    ? `Tiene ${money(order.data.paid)} en abonos; se anularán. ¿Cancelar?`
                    : '¿Cancelar la orden? Se devuelve el stock.'}
                </span>
                <button className="button" disabled={cancel.isPending} onClick={() => cancel.mutate(id, { onSettled: () => setConfirming(false) })}>
                  Sí, cancelar
                </button>
                <button className="button button-ghost" onClick={() => setConfirming(false)}>
                  No
                </button>
              </>
            ) : (
              <button className="button button-ghost" onClick={() => setConfirming(true)}>
                Cancelar orden
              </button>
            )}
          </>
        )}
      </div>
      <FormError error={cancel.error} />
      {order.isPending ? (
        <ListSkeleton rows={3} />
      ) : order.isLoadingError ? (
        <LoadError error={order.error} retry={() => void order.refetch()} />
      ) : (
        <>
          <div className="card">
            <p>
              <strong>{order.data.customerName}</strong>
            </p>
            <p>{order.data.concept}</p>
            <p className="muted">
              {formatDateTime(order.data.createdAt)} · {order.data.status === 'ACTIVA' ? 'Activa' : 'Cancelada'}
            </p>
          </div>
          <ul className="list">
            {order.data.items.map((l) => (
              <li key={l.id} className="row">
                <div className="row-main">
                  <strong>{l.productName}</strong>
                  <span className="muted">
                    {qtyLabel(l)} × {money(l.unitPrice)}
                  </span>
                </div>
                <strong>{money(l.lineTotal)}</strong>
              </li>
            ))}
            <li className="row">
              <strong>Total</strong>
              <strong>{money(order.data.total)}</strong>
            </li>
            <li className="row">
              <span>Abonado</span>
              <strong>{money(order.data.paid)}</strong>
            </li>
            <li className="row">
              <span>Pendiente</span>
              <strong>{money(order.data.pending)}</strong>
            </li>
          </ul>
          <OrderPayments order={order.data} />
          <OrderNotes order={order.data} />
        </>
      )}
    </section>
  )
}
