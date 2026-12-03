import { category } from '@don-pancho/contract'
import { Link } from 'react-router'
import { useMe } from '../api/auth'
import { useProducts } from '../api/products'
import LoadError from '../components/LoadError'
import { ListSkeleton } from '../components/Skeleton'
import { categoryLabel, legacyKgLabel, money, stockLabel } from '../lib/labels'
import { useCanEdit } from '../mode'

export default function ProductsPage() {
  const canEdit = useCanEdit()
  const products = useProducts()
  const principal = useMe().data?.profile === 'PRINCIPAL' // menudeo no usa animales ni llegadas

  return (
    <section className="content">
      <h1>Productos e inventario</h1>
      {canEdit && (
        <div className="toolbar">
          <Link className="button" to="/productos/nuevo">
            Nuevo producto
          </Link>
          {principal && (
            <>
              <Link className="button button-ghost" to="/animales">
                Animales
              </Link>
              <Link className="button button-ghost" to="/productos/llegada">
                Registrar llegada
              </Link>
            </>
          )}
        </div>
      )}
      {products.isPending ? (
        <ListSkeleton actions={canEdit} />
      ) : products.isError ? (
        <LoadError error={products.error} retry={() => void products.refetch()} />
      ) : (
        category.options.map((c) => {
          const items = products.data.filter((p) => p.category === c)
          return items.length === 0 ? null : (
            <section key={c} className="content">
              <h2>{categoryLabel[c]}</h2>
              <ul className="list">
                {items.map((p) => (
                  <li key={p.id} className="row">
                    <div className="row-main">
                      <strong>{p.name}</strong>
                      <span className="muted">
                        {money(p.price)} por kg · stock {stockLabel(p)}
                        {legacyKgLabel(p) && ` ${legacyKgLabel(p)}`}
                      </span>
                    </div>
                    {canEdit && (
                      <div className="row-actions">
                        <Link className="button button-ghost" to={`/productos/${p.id}/editar`}>
                          Editar
                        </Link>
                        <Link className="button button-ghost" to={`/productos/${p.id}/stock`}>
                          Ajustar stock
                        </Link>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )
        })
      )}
    </section>
  )
}
