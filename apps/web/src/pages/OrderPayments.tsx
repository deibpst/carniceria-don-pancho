import type { Order } from '@don-pancho/contract'
import { useAddPayment } from '../api/orders'
import PaymentForm from '../components/PaymentForm'
import PaymentList from '../components/PaymentList'

/**
 * Abonos de una orden. La lista se ve siempre (anulados tachados con su motivo); registrar y anular
 * solo con `canEdit` y orden ACTIVA. Los montos son los del servidor: aquí no se calcula dinero.
 */
export default function OrderPayments({ order, canEdit }: { order: Order; canEdit: boolean }) {
  const add = useAddPayment()
  const editable = canEdit && order.status === 'ACTIVA'

  return (
    <>
      <h2>Abonos</h2>
      <PaymentList orderId={order.id} payments={order.payments} editable={editable} />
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
