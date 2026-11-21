import { customer, customerListItem, type Customer, type CustomerCreate } from '@don-pancho/contract'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { arrayOf, authed, noBody } from './client'

/** `q`: nombre o teléfono (P23). Sin `q`, todos los clientes. Cada uno trae su saldo pendiente (`pending`). */
export const useCustomers = (q?: string) =>
  useQuery({
    queryKey: ['customers', { q: q || null }],
    queryFn: () => authed(`/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`, arrayOf(customerListItem)),
  })

/** Órdenes y estados de cuenta llevan datos del cliente (nombre, teléfono): cambiarlo o borrarlo también los refresca. */
function useCustomerMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all(['customers', 'orders', 'statement'].map((k) => qc.invalidateQueries({ queryKey: [k] }))),
  })
}

export const useCreateCustomer = () =>
  useCustomerMutation((body: CustomerCreate) => authed('/customers', customer, { method: 'POST', body }))

export const useUpdateCustomer = () =>
  useCustomerMutation(({ id, ...body }: { id: number } & Partial<CustomerCreate>) =>
    authed(`/customers/${id}`, customer, { method: 'PATCH', body }),
  )

export const useDeleteCustomer = () =>
  useCustomerMutation((c: Pick<Customer, 'id'>) => authed(`/customers/${c.id}`, noBody, { method: 'DELETE' }))
