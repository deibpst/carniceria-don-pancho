import { useNavigate, useParams } from 'react-router'
import { useProducts, useStockAdjust } from '../api/products'
import Field from '../components/Field'
import FormError from '../components/FormError'
import LoadError from '../components/LoadError'
import { FormSkeleton } from '../components/Skeleton'
import { legacyKgLabel, stockLabel } from '../lib/labels'

/** `/productos/:id/stock`: ajuste manual de inventario (suma o resta kg, o piezas si el producto se cuenta por pieza). */
export default function StockAdjustPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const products = useProducts()
  const adjust = useStockAdjust()
  const product = products.data?.find((p) => p.id === Number(id))
  const legacyKg = product && legacyKgLabel(product)

  return (
    <section className="card">
      <h1>Ajustar stock</h1>
      {products.isPending ? (
        <FormSkeleton />
      ) : products.isLoadingError ? (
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
            const change = product.countsPieces
              ? { deltaPieces: Number(String(f.get('deltaPieces')).trim()) }
              : { deltaKg: String(f.get('deltaKg')).trim() }
            adjust.mutate({ id: product.id, ...change, ...(note ? { note } : {}) }, { onSuccess: () => navigate('/productos') })
          }}
        >
          <p>
            <strong>{product.name}</strong>
            <br />
            <span className="muted">
              Stock actual: {stockLabel(product)}
              {legacyKg && ` ${legacyKg}`}
            </span>
          </p>
          {product.countsPieces ? (
            <Field label="Cambio en piezas (negativo para restar)" name="deltaPieces"
              inputMode="numeric"
              pattern="-?[1-9][0-9]{0,8}"
              title="Un número entero distinto de 0, de hasta 9 dígitos"
              autoComplete="off"
            />
          ) : (
            <Field label="Cambio en kg (negativo para restar)" name="deltaKg" inputMode="decimal" autoComplete="off" />
          )}
          <Field label="Nota (opcional)" name="note" required={false} autoComplete="off" />
          <FormError error={adjust.error} />
          <button className="button" disabled={adjust.isPending}>
            {adjust.isPending ? 'Guardando…' : 'Guardar ajuste'}
          </button>
          {legacyKg && (
            // Los kg de órdenes anteriores solo se pueden llevar hacia 0; el servidor valida (la niega el signo del texto, no hay cuentas).
            <button
              type="button"
              className="button button-ghost"
              disabled={adjust.isPending}
              onClick={() =>
                adjust.mutate(
                  { id: product.id, deltaKg: product.stockKg.startsWith('-') ? product.stockKg.slice(1) : `-${product.stockKg}` },
                  { onSuccess: () => navigate('/productos') },
                )
              }
            >
              Dejar los kg en 0
            </button>
          )}
        </form>
      )}
    </section>
  )
}
