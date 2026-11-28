import { customerPaymentResult, statement, type PaymentInput, type Period } from '@don-pancho/contract'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { authed } from './client'

/** Estado de cuenta ya calculado por la API (periodo calendario que contiene hoy, P38); la web no recalcula (P8). */
export const useStatement = (customerId: number, period: Period) =>
  useQuery({
    queryKey: ['statement', customerId, period],
    queryFn: () => authed(`/customers/${customerId}/statement?period=${period}`, statement),
  })

/**
 * Abono general: la API lo reparte entre las órdenes pendientes del cliente (la más antigua primero).
 * Mueve saldos de órdenes, clientes y estados de cuenta; no toca productos.
 */
export const useAddCustomerPayment = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ customerId, ...body }: { customerId: number } & PaymentInput) =>
      authed(`/customers/${customerId}/payments`, customerPaymentResult, { method: 'POST', body }),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['orders'] }),
        qc.invalidateQueries({ queryKey: ['customers'] }),
        qc.invalidateQueries({ queryKey: ['statement'] }),
      ]),
  })
}
