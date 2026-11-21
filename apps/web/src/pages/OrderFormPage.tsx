import type { Order, OrderInput } from '@don-pancho/contract'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useCustomers } from '../api/customers'
import { stockShortages, useCreateOrder, useOrder, useUpdateOrder } from '../api/orders'
import { useFetchLastPrice, useProducts } from '../api/products'
import FormError from '../components/FormError'
import LoadError from '../components/LoadError'
import SelectField from '../components/SelectField'
import { FormSkeleton } from '../components/Skeleton'
import { categoryLabel } from '../lib/labels'
import { clearDraft, emptyDraft, emptyLine, readDraft, writeDraft, type Draft, type DraftLine } from '../lib/orderDraft'

type Props = { initial: Draft; orderId?: number; fallbackCustomer?: { id: number; name: string } }

function OrderForm({ initial, orderId, fallbackCustomer }: Props) {
  const navigate = useNavigate()
  const customers = useCustomers()
  const products = useProducts()
  const fetchLastPrice = useFetchLastPrice()
  const create = useCreateOrder()
  const update = useUpdateOrder()
  const mutation = orderId ? update : create
  const [form, setForm] = useState(initial)

  // Orden nueva: el borrador sigue al formulario (P6).
  useEffect(() => {
    if (!orderId) writeDraft(form)
  }, [form, orderId])

  const edit = (next: (f: Draft) => Draft) => {
    setForm(next)
    mutation.reset() // cualquier cambio descarta advertencias y errores anteriores
  }
  const setLine = (i: number, patch: Partial<DraftLine>) =>
    edit((f) => ({ ...f, items: f.items.map((l, j) => (j === i ? { ...l, ...patch } : l)) }))

  /** Precio inicial: el del producto al instante; si hay último precio (P12) lo reemplaza mientras el usuario no lo haya tocado. */
  async function pickProduct(i: number, productId: string) {
    const product = products.data?.find((p) => String(p.id) === productId)
    setLine(i, { productId, unitPrice: product?.price ?? '' })
    if (!product) return
    try {
      const last = await fetchLastPrice(product.id)
      if (!last) return
      setForm((f) =>
        f.items[i]?.productId === productId && f.items[i].unitPrice === product.price
          ? { ...f, items: f.items.map((l, j) => (j === i ? { ...l, unitPrice: last.unitPrice } : l)) }
          : f,
      )
    } catch {
      // sin último precio queda el del producto
    }
  }

  function send(confirmOverstock: boolean) {
    const input: OrderInput = {
      customerId: Number(form.customerId),
      concept: form.concept,
      items: form.items.map((l) => ({ productId: Number(l.productId), kg: l.kg.trim(), unitPrice: l.unitPrice.trim() })),
      ...(confirmOverstock ? { confirmOverstock: true } : {}),
    }
    const done = (o: Order) => {
      if (!orderId) clearDraft()
      navigate(`/ordenes/${o.id}`)
    }
    if (orderId) update.mutate({ id: orderId, ...input }, { onSuccess: done })
    else create.mutate(input, { onSuccess: done })
  }

  const shortages = stockShortages(mutation.error)
  const productName = (id: number) => products.data?.find((p) => p.id === id)?.name ?? `Producto ${id}`
  const customerOptions: { id: number; name: string }[] = [...(customers.data ?? [])]
  // Un cliente borrado después no impide corregir sus órdenes (P39): se conserva como opción.
  if (fallbackCustomer && !customerOptions.some((c) => c.id === fallbackCustomer.id)) customerOptions.push(fallbackCustomer)
  const dirty = form.customerId !== '' || form.concept !== '' || form.items.some((l) => l.productId || l.kg || l.unitPrice)

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        send(false)
      }}
    >
      <SelectField label="Cliente" required value={form.customerId} onChange={(e) => edit((f) => ({ ...f, customerId: e.target.value }))}>
        <option value="">Elige un cliente</option>
        {customerOptions.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </SelectField>
      {!orderId && (
        <Link className="button button-ghost" to="/clientes/nuevo?desdeOrden=1">
          Crear cliente nuevo
        </Link>
      )}
      <label className="field">
        Concepto
        <input className="input" required value={form.concept} onChange={(e) => edit((f) => ({ ...f, concept: e.target.value }))} />
      </label>

      {form.items.map((line, i) => (
        <fieldset key={i} className="line">
          <legend>Línea {i + 1}</legend>
          <SelectField label="Producto" required value={line.productId} onChange={(e) => void pickProduct(i, e.target.value)}>
            <option value="">Elige un producto</option>
            {products.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({categoryLabel[p.category]})
              </option>
            ))}
          </SelectField>
          <label className="field">
            Kg
            <input className="input" required inputMode="decimal" value={line.kg} onChange={(e) => setLine(i, { kg: e.target.value })} />
          </label>
          <label className="field">
            Precio por kg
            <input
              className="input"
              required
              inputMode="decimal"
              value={line.unitPrice}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setLine(i, { unitPrice: e.target.value })}
            />
          </label>
          {form.items.length > 1 && (
            <button type="button" className="button button-ghost" onClick={() => edit((f) => ({ ...f, items: f.items.filter((_, j) => j !== i) }))}>
              Quitar línea
            </button>
          )}
        </fieldset>
      ))}
      <button type="button" className="button button-ghost" onClick={() => edit((f) => ({ ...f, items: [...f.items, emptyLine] }))}>
        Otra línea
      </button>

      {shortages ? (
        <div role="alert" className="error">
          <p>Stock insuficiente:</p>
          <ul>
            {shortages.map((s) => (
              <li key={s.productId}>
                {productName(s.productId)}: se necesitan {s.requested} {s.unit === 'kg' ? 'kg' : 'pz'} y hay {s.available} {s.unit === 'kg' ? 'kg' : 'pz'}
              </li>
            ))}
          </ul>
          <div className="row-actions">
            <button type="button" className="button" onClick={() => send(true)}>
              Guardar de todos modos
            </button>
            <button type="button" className="button button-ghost" onClick={() => mutation.reset()}>
              Revisar
            </button>
          </div>
        </div>
      ) : (
        <FormError error={mutation.error} />
      )}

      <div className="row-actions">
        <button className="button" disabled={mutation.isPending}>
          {mutation.isPending ? 'Guardando…' : 'Guardar orden'}
        </button>
        {!orderId && dirty && (
          <button type="button" className="button button-ghost" onClick={() => edit(() => emptyDraft)}>
            Descartar borrador
          </button>
        )}
      </div>
    </form>
  )
}

/** Nueva (`/ordenes/nueva`) o edición (`/ordenes/:id/editar`). Espera clientes, productos y la orden antes de mostrar el formulario. */
export default function OrderFormPage() {
  const { id } = useParams()
  const orderId = id === undefined ? undefined : Number(id)
  const customers = useCustomers()
  const products = useProducts()
  const order = useOrder(orderId)
  const queries = orderId === undefined ? [customers, products] : [customers, products, order]
  const failed = queries.find((q) => q.isError)
  const loading = queries.some((q) => q.isPending) && !failed

  return (
    <section className="card">
      <h1>{orderId ? `Editar orden #${orderId}` : 'Nueva orden'}</h1>
      {failed ? (
        <LoadError error={failed.error} retry={() => queries.forEach((q) => void q.refetch())} />
      ) : loading ? (
        <FormSkeleton fields={4} />
      ) : orderId !== undefined && order.data ? (
        order.data.status === 'CANCELADA' ? (
          <p className="muted">La orden está cancelada y no se puede editar.</p>
        ) : (
          <OrderForm
            orderId={orderId}
            fallbackCustomer={{ id: order.data.customerId, name: order.data.customerName }}
            initial={{
              customerId: String(order.data.customerId),
              concept: order.data.concept,
              items: order.data.items.map((l) => ({ productId: String(l.productId), kg: l.kg, unitPrice: l.unitPrice })),
            }}
          />
        )
      ) : (
        <OrderForm initial={readDraft() ?? emptyDraft} />
      )}
    </section>
  )
}
