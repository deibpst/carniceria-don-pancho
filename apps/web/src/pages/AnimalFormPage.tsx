import type { Animal, Product } from '@don-pancho/contract'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAnimals, useCreateAnimal, useUpdateAnimal } from '../api/animals'
import { useProducts } from '../api/products'
import Field from '../components/Field'
import FormError from '../components/FormError'
import LoadError from '../components/LoadError'
import SelectField from '../components/SelectField'
import { FormSkeleton } from '../components/Skeleton'

type Row = { productId: string; quantity: string }
const emptyRow: Row = { productId: '', quantity: '1' }

function AnimalForm({ initial, pieceProducts }: { initial?: Animal; pieceProducts: Product[] }) {
  const navigate = useNavigate()
  const create = useCreateAnimal()
  const update = useUpdateAnimal()
  const mutation = initial ? update : create
  const [name, setName] = useState(initial?.name ?? '')
  const [rows, setRows] = useState<Row[]>(
    initial ? initial.pieces.map((p) => ({ productId: String(p.productId), quantity: String(p.quantity) })) : [emptyRow],
  )
  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        const body = {
          name,
          pieces: rows.map((r) => ({ productId: Number(r.productId), quantity: Number(r.quantity) })),
        }
        const done = { onSuccess: () => navigate('/animales') }
        if (initial) update.mutate({ id: initial.id, ...body }, done)
        else create.mutate(body, done)
      }}
    >
      <Field label="Nombre" name="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      {rows.map((row, i) => (
        <fieldset key={i} className="line">
          <legend>Pieza {i + 1}</legend>
          <SelectField
            label="Producto"
            required
            value={row.productId}
            full={pieceProducts.find((p) => String(p.id) === row.productId)?.name}
            onChange={(e) => setRow(i, { productId: e.target.value })}
          >
            <option value="">Elige un producto</option>
            {/* Un producto no se repite dentro del animal: los ya elegidos en otras filas no se ofrecen. */}
            {pieceProducts
              .filter((p) => String(p.id) === row.productId || !rows.some((r) => r.productId === String(p.id)))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </SelectField>
          <Field
            label="Cantidad por animal"
            type="number"
            min={1}
            max={100000}
            step={1}
            value={row.quantity}
            onChange={(e) => setRow(i, { quantity: e.target.value })}
          />
          {rows.length > 1 && (
            <button
              type="button"
              className="button button-ghost"
              aria-label={`Quitar pieza ${i + 1}`}
              onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
            >
              Quitar pieza
            </button>
          )}
        </fieldset>
      ))}
      <button type="button" className="button button-ghost" onClick={() => setRows((rs) => [...rs, emptyRow])}>
        Agregar pieza
      </button>
      <FormError error={mutation.error} />
      <button className="button" disabled={mutation.isPending}>
        {mutation.isPending ? 'Guardando…' : 'Guardar animal'}
      </button>
    </form>
  )
}

/** Nuevo (`/animales/nuevo`) o edición (`/animales/:id/editar`). Solo se ofrecen productos que se cuentan por pieza. */
export default function AnimalFormPage() {
  const { id } = useParams()
  const editing = id !== undefined
  const products = useProducts()
  const animals = useAnimals()
  const animal = animals.data?.find((a) => a.id === Number(id))
  const queries = editing ? [products, animals] : [products]
  const failed = queries.find((q) => q.isLoadingError)
  const loading = queries.some((q) => q.isPending) && !failed
  const pieceProducts = (products.data ?? []).filter((p) => p.countsPieces)

  return (
    <section className="card">
      <h1>{editing ? 'Editar animal' : 'Nuevo animal'}</h1>
      {failed ? (
        <LoadError error={failed.error} retry={() => queries.forEach((q) => void q.refetch())} />
      ) : loading ? (
        <FormSkeleton fields={3} />
      ) : editing && !animal ? (
        <p className="muted">Animal no encontrado.</p>
      ) : pieceProducts.length === 0 ? (
        <div className="form">
          <p className="muted">Marca un producto como 'se cuenta por pieza' para usarlo aquí.</p>
          <Link className="button button-ghost" to="/productos">
            Ir a productos
          </Link>
        </div>
      ) : (
        <AnimalForm initial={animal} pieceProducts={pieceProducts} />
      )}
    </section>
  )
}
