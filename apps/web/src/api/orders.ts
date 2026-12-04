import {
  order,
  orderSummary,
  stockError,
  type NoteInput,
  type Order,
  type OrderInput,
  type PaymentInput,
  type PaymentVoidInput,
  type StockShortage,
} from '@don-pancho/contract'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { arrayOf, authed, ApiRequestError } from './client'
import { invalidateProducts } from './products'
import { useSubmitKey, wasAlreadySaved } from './submitKey'

export type OrderFilters = { customerId?: string; status?: string; from?: string; to?: string }

export const useOrders = (f: OrderFilters) => {
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString()
  return useQuery({
    queryKey: ['orders', 'list', f],
    queryFn: () => authed(`/orders${qs ? `?${qs}` : ''}`, arrayOf(orderSummary)),
  })
}

/** `id` undefined (pantalla de orden nueva): no pide nada. */
export const useOrder = (id: number | undefined) =>
  useQuery({ queryKey: ['orders', 'detail', id], queryFn: () => authed(`/orders/${id}`, order), enabled: id !== undefined })

/**
 * Crear, editar, cancelar y abonar mueven stock, último precio, saldos y estados de cuenta:
 * refrescan órdenes, clientes (saldo pendiente), estados y productos.
 */
function useOrderMutation<V>(fn: (v: V) => Promise<Order>) {
  const qc = useQueryClient()
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['orders'] }),
      qc.invalidateQueries({ queryKey: ['customers'] }),
      qc.invalidateQueries({ queryKey: ['statement'] }),
      invalidateProducts(qc),
    ])
  // Ya guardado en un intento anterior: se refresca para que se pueda revisar.
  return useMutation({ mutationFn: fn, onSuccess: refresh, onError: (e) => (wasAlreadySaved(e) ? refresh() : undefined) })
}

/** `key`: la pone el formulario, porque vive con el borrador. */
export const useCreateOrder = () =>
  useOrderMutation(({ key, ...body }: OrderInput & { key: string }) => authed('/orders', order, { method: 'POST', body, idempotencyKey: key }))

export const useUpdateOrder = () =>
  useOrderMutation(({ id, ...body }: { id: number } & OrderInput) =>
    authed(`/orders/${id}`, order, { method: 'PUT', body }),
  )

export const useCancelOrder = () =>
  useOrderMutation((id: number) => authed(`/orders/${id}/cancel`, order, { method: 'POST' }))

/** Ambas responden con la orden ya actualizada (abonado, pendiente y abonos). */
export const useAddPayment = () => {
  const withKey = useSubmitKey()
  return useOrderMutation(({ id, ...body }: { id: number } & PaymentInput) =>
    withKey((idempotencyKey) => authed(`/orders/${id}/payments`, order, { method: 'POST', body, idempotencyKey })),
  )
}

export const useVoidPayment = () =>
  useOrderMutation(({ id, paymentId, ...body }: { id: number; paymentId: number } & PaymentVoidInput) =>
    authed(`/orders/${id}/payments/${paymentId}/void`, order, { method: 'POST', body }),
  )

export const useAddNote = () =>
  useOrderMutation(({ id, ...body }: { id: number } & NoteInput) => authed(`/orders/${id}/notes`, order, { method: 'POST', body }))

/** Faltantes si el error es STOCK_INSUFICIENTE (409); si no, null. La web reenvía con confirmOverstock si el usuario acepta. */
export function stockShortages(e: unknown): StockShortage[] | null {
  if (!(e instanceof ApiRequestError)) return null
  const parsed = stockError.safeParse(e.body)
  return parsed.success ? parsed.data.details : null
}
