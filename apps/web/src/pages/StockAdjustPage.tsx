import { useNavigate, useParams } from 'react-router'
import { useProducts, useStockAdjust } from '../api/products'
import Field from '../components/Field'
import FormError from '../components/FormError'
import LoadError from '../components/LoadError'
import { FormSkeleton } from '../components/Skeleton'

/** `/productos/:id/stock`: ajuste manual de inventario (suma o resta kg). */
export default function StockAdjustPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const products = useProducts()
  const adjust = useStockAdjust()
  const product = products.data?.find((p) => p.id === Number(id))

  return (
    <section className="card">
      <h1>Ajustar stock</h1>
      {products.isPending ? (
        <FormSkeleton />
      ) : products.isError ? (
        <LoadError error={products.error} retry={() => void products.refetch()} />
      ) : !product ? (
        <p className="muted">Producto no encontrado.</p>
      ) : (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            const note = String(f.get('note') ?? '').trim()
            adjust.mutate(
              { id: product.id, deltaKg: String(f.get('deltaKg')).trim(), ...(note ? { note } : {}) },
              { onSuccess: () => navigate('/productos') },
            )
          }}
        >
          <p>
            <strong>{product.name}</strong>
            <br />
            <span className="muted">Stock actual: {product.stockKg} kg</span>
          </p>
          <Field label="Cambio en kg (negativo para restar)" name="deltaKg" inputMode="decimal" autoComplete="off" />
          <Field label="Nota (opcional)" name="note" required={false} autoComplete="off" />
          <FormError error={adjust.error} />
          <button className="button" disabled={adjust.isPending}>
            {adjust.isPending ? 'Guardando…' : 'Guardar ajuste'}
          </button>
        </form>
      )}
    </section>
  )
}
