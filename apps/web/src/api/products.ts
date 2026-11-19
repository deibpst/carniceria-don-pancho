import {
  lastPrice,
  product,
  type ProductCreate,
  type StockAdjustInput,
} from '@don-pancho/contract'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { arrayOf, authed } from './client'

export const useProducts = () =>
  useQuery({ queryKey: ['products', 'list'], queryFn: () => authed('/products', arrayOf(product)) })

/** Las órdenes cambian stock y último precio, así que invalidan todo `['products']` (prefijo). */
export const invalidateProducts = (qc: ReturnType<typeof useQueryClient>) =>
  qc.invalidateQueries({ queryKey: ['products'] })

function useProductMutation<V>(fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => invalidateProducts(qc) })
}

export const useCreateProduct = () =>
  useProductMutation((body: ProductCreate) => authed('/products', product, { method: 'POST', body }))

export const useUpdateProduct = () =>
  useProductMutation(({ id, ...body }: { id: number } & Partial<ProductCreate>) =>
    authed(`/products/${id}`, product, { method: 'PATCH', body }),
  )

export const useStockAdjust = () =>
  useProductMutation(({ id, ...body }: { id: number } & StockAdjustInput) =>
    authed(`/products/${id}/stock-adjust`, product, { method: 'POST', body }),
  )

/** Último precio de un producto (P12), para rellenar el precio al armar una orden. Se pide al elegir el producto, no por render. */
export function useFetchLastPrice() {
  const qc = useQueryClient()
  return (productId: number) =>
    qc.query({
      queryKey: ['products', 'last-price', productId],
      queryFn: () => authed(`/products/${productId}/last-price`, lastPrice),
    })
}
