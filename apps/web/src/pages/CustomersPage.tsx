import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useCustomers, useDeleteCustomer } from '../api/customers'
import FormError from '../components/FormError'
import LoadError from '../components/LoadError'
import { ListSkeleton } from '../components/Skeleton'
import { money } from '../lib/labels'
import { useCanEdit } from '../mode'

export default function CustomersPage() {
  const canEdit = useCanEdit()
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const customers = useCustomers(q)
  const remove = useDeleteCustomer()
  const [confirming, setConfirming] = useState<number | null>(null)

  return (
    <section className="content">
      <h1>Clientes</h1>
      <div className="toolbar">
        <form
          role="search"
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault()
            const v = String(new FormData(e.currentTarget).get('q') ?? '').trim()
            setParams(v ? { q: v } : {})
          }}
        >
          <label className="field">
            Buscar
            <input className="input" name="q" defaultValue={q} placeholder="Nombre o teléfono" />
          </label>
          <button className="button button-ghost">Buscar</button>
        </form>
        {canEdit && (
          <Link className="button" to="/clientes/nuevo">
            Nuevo cliente
          </Link>
        )}
      </div>
      <FormError error={remove.error} />
      {customers.isPending ? (
        <ListSkeleton actions />
      ) : customers.isError ? (
        <LoadError error={customers.error} retry={() => void customers.refetch()} />
      ) : customers.data.length === 0 ? (
        <p className="muted">{q ? 'Ningún cliente coincide.' : 'Aún no hay clientes.'}</p>
      ) : (
        <ul className="list">
          {customers.data.map((c) => (
            <li key={c.id} className="row">
              <div className="row-main">
                <strong>{c.name}</strong>
                <span className="muted">{c.phone}</span>
                <span className="muted">Saldo pendiente {money(c.pending)}</span>
              </div>
              <div className="row-actions">
                <Link className="button button-ghost" to={`/clientes/${c.id}/estado-de-cuenta`}>
                  Estado de cuenta
                </Link>
                {canEdit &&
                  (confirming === c.id ? (
                    <>
                      <span>¿Borrar a {c.name}?</span>
                      <button
                        className="button"
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(c, { onSettled: () => setConfirming(null) })}
                      >
                        Sí, borrar
                      </button>
                      <button className="button button-ghost" onClick={() => setConfirming(null)}>
                        No
                      </button>
                    </>
                  ) : (
                    <>
                      <Link className="button button-ghost" to={`/clientes/${c.id}/editar`}>
                        Editar
                      </Link>
                      <button className="button button-ghost" onClick={() => setConfirming(c.id)}>
                        Borrar
                      </button>
                    </>
                  ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
