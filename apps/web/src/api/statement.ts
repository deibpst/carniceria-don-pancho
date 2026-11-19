import { statement, type Period } from '@don-pancho/contract'
import { useQuery } from '@tanstack/react-query'
import { authed } from './client'

/** Estado de cuenta ya calculado por la API (periodo calendario que contiene hoy, P38); la web no recalcula (P8). */
export const useStatement = (customerId: number, period: Period) =>
  useQuery({
    queryKey: ['statement', customerId, period],
    queryFn: () => authed(`/customers/${customerId}/statement?period=${period}`, statement),
  })
