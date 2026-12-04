import { profileCategories, type Category, type Product, type Profile } from '@don-pancho/contract'
import { useNavigate, useParams } from 'react-router'
import { useMe } from '../api/auth'
import { useCreateProduct, useProducts, useUpdateProduct } from '../api/products'
import Field from '../components/Field'
import FormError from '../components/FormError'
import LoadError from '../components/LoadError'
import SelectField from '../components/SelectField'
import { FormSkeleton } from '../components/Skeleton'
import { categoryLabel } from '../lib/labels'

function ProductForm({ profile, initial }: { profile: Profile; initial?: Product }) {
  const navigate = useNavigate()
  const create = useCreateProduct()
  const update = useUpdateProduct()
  const pending = create.isPending || update.isPending

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const body = {
          name: String(f.get('name')),
          category: String(f.get('category')) as Category,
          price: String(f.get('price')).trim(),
          countsPieces: f.has('countsPieces'), // el checkbox solo viaja en el formulario si está marcado
        }
        const done = { onSuccess: () => navigate('/productos') }
        if (initial) update.mutate({ id: initial.id, ...body }, done)
        else create.mutate(body, done)
      }}
    >
      <Field label="Nombre" name="name" defaultValue={initial?.name} autoComplete="off" />
      <SelectField label="Categoría" name="category" required defaultValue={initial?.category ?? ''}>
        <option value="">Elige una categoría</option>
        {profileCategories[profile].map((c) => (
          <option key={c} value={c}>
            {categoryLabel[c]}
          </option>
        ))}
      </SelectField>
      <Field label="Precio por kg" name="price" defaultValue={initial?.price} inputMode="decimal" autoComplete="off" />
      {profile === 'PRINCIPAL' && (
        <Field label="Se cuenta por pieza" name="countsPieces" type="checkbox" required={false} defaultChecked={initial?.countsPieces ?? false} />
      )}
      <FormError error={create.error ?? update.error} />
      <button className="button" disabled={pending}>
        {pending ? 'Guardando…' : 'Guardar producto'}
      </button>
    </form>
  )
}

/** Nuevo (`/productos/nuevo`) o edición (`/productos/:id/editar`). */
export default function ProductFormPage() {
  const { id } = useParams()
  const editing = id !== undefined
  const products = useProducts()
  const product = products.data?.find((p) => p.id === Number(id))
  const me = useMe()
  const failed = me.isLoadingError ? me : editing && products.isLoadingError ? products : null

  return (
    <section className="card">
      <h1>{editing ? 'Editar producto' : 'Nuevo producto'}</h1>
      {failed ? (
        <LoadError error={failed.error} retry={() => void failed.refetch()} />
      ) : !me.data || (editing && products.isPending) ? (
        <FormSkeleton fields={3} />
      ) : !editing ? (
        <ProductForm profile={me.data.profile} />
      ) : product ? (
        <ProductForm profile={me.data.profile} initial={product} />
      ) : (
        <p className="muted">Producto no encontrado.</p>
      )}
    </section>
  )
}
