import type { Customer } from '@don-pancho/contract'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useCreateCustomer, useCustomers, useUpdateCustomer } from '../api/customers'
import Field from '../components/Field'
import FormError from '../components/FormError'
import LoadError from '../components/LoadError'
import { FormSkeleton } from '../components/Skeleton'
import { setDraftCustomer } from '../lib/orderDraft'

function CustomerForm({ initial }: { initial?: Customer }) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const fromOrder = params.get('desdeOrden') === '1'
  const create = useCreateCustomer()
  const update = useUpdateCustomer()
  const pending = create.isPending || update.isPending

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const body = { name: String(f.get('name')), phone: String(f.get('phone')) }
        if (initial) update.mutate({ id: initial.id, ...body }, { onSuccess: () => navigate('/clientes') })
        else
          create.mutate(body, {
            onSuccess: (c) => {
              // Vuelve a la orden con el cliente ya vinculado en el borrador (P6).
              if (fromOrder) setDraftCustomer(c.id)
              navigate(fromOrder ? '/ordenes/nueva' : '/clientes')
            },
          })
      }}
    >
      <Field label="Nombre" name="name" defaultValue={initial?.name} autoComplete="off" />
      <Field label="Teléfono (10 dígitos)" name="phone" defaultValue={initial?.phone} inputMode="numeric" pattern="\d{10}" maxLength={10} autoComplete="off" />
      <FormError error={create.error ?? update.error} />
      <button className="button" disabled={pending}>
        {pending ? 'Guardando…' : 'Guardar cliente'}
      </button>
    </form>
  )
}

/** Nuevo (`/clientes/nuevo`, `?desdeOrden=1` vuelve a la orden) o edición (`/clientes/:id/editar`). */
export default function CustomerFormPage() {
  const { id } = useParams()
  const editing = id !== undefined
  const customers = useCustomers()
  const customer = customers.data?.find((c) => c.id === Number(id))

  return (
    <section className="card">
      <h1>{editing ? 'Editar cliente' : 'Nuevo cliente'}</h1>
      {!editing ? (
        <CustomerForm />
      ) : customers.isPending ? (
        <FormSkeleton />
      ) : customers.isLoadingError ? (
        <LoadError error={customers.error} retry={() => void customers.refetch()} />
      ) : customer ? (
        <CustomerForm initial={customer} />
      ) : (
        <p className="muted">Cliente no encontrado.</p>
      )}
    </section>
  )
}
