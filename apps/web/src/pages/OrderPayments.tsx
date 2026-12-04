import type { Order } from '@don-pancho/contract'
import { useAddPayment } from '../api/orders'
import PaymentForm from '../components/PaymentForm'
import PaymentList from '../components/PaymentList'
import { money } from '../lib/labels'

/**
 * Abonos de una orden. La lista se ve siempre (anulados tachados con su motivo); registrar y anular
 * solo en órdenes ACTIVA. Los montos son los del servidor: aquí no se calcula dinero.
 */
export default function OrderPayments({ order }: { order: Order }) {
  const add = useAddPayment()
  const editable = order.status === 'ACTIVA'

  return (
    <>
      <h2>Abonos</h2>
      <PaymentList orderId={order.id} payments={order.payments} editable={editable} />
      {editable && Number(order.pending) > 0 && (
        <PaymentForm
          pending={money(order.pending)}
          submit={(input, onSuccess) => add.mutate({ id: order.id, ...input }, { onSuccess })}
          isPending={add.isPending}
          error={add.error}
        />
      )}
    </>
  )
}
