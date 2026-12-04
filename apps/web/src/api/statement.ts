import { customerPaymentResult, openingBalance, statement, type OpeningBalanceInput, type PaymentInput, type Period } from '@don-pancho/contract'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { authed } from './client'
import { useSubmitKey, wasAlreadySaved } from './submitKey'

/** Estado de cuenta ya calculado por la API (periodo calendario que contiene hoy, P38); la web no recalcula (P8). */
export const useStatement = (customerId: number, period: Period) =>
  useQuery({
    queryKey: ['statement', customerId, period],
    queryFn: () => authed(`/customers/${customerId}/statement?period=${period}`, statement),
  })

/** Mueven saldos de órdenes, clientes y estados de cuenta; no tocan productos. */
function useBalanceMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient()
  const refresh = () => Promise.all(['orders', 'customers', 'statement'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
  return useMutation({ mutationFn: fn, onSuccess: refresh, onError: (e) => (wasAlreadySaved(e) ? refresh() : undefined) })
}

/** Abono general: la API lo reparte entre lo pendiente del cliente (saldo inicial primero, luego la orden más antigua). */
export const useAddCustomerPayment = () => {
  const withKey = useSubmitKey()
  return useBalanceMutation(({ customerId, ...body }: { customerId: number } & PaymentInput) =>
    withKey((idempotencyKey) => authed(`/customers/${customerId}/payments`, customerPaymentResult, { method: 'POST', body, idempotencyKey })),
  )
}

/** Crea o sobrescribe el saldo inicial del cliente. */
export const useSaveOpeningBalance = () =>
  useBalanceMutation(({ customerId, ...body }: { customerId: number } & OpeningBalanceInput) =>
    authed(`/customers/${customerId}/opening-balance`, openingBalance, { method: 'PUT', body }),
  )
