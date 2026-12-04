import type { Order, OrderInput } from '@don-pancho/contract'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useCustomers } from '../api/customers'
import { stockShortages, useCreateOrder, useOrder, useUpdateOrder } from '../api/orders'
import { useFetchLastPrice, useProducts } from '../api/products'
import { newSubmitKey, wasAlreadySaved } from '../api/submitKey'
import FormError from '../components/FormError'
import LoadError from '../components/LoadError'
import SelectField from '../components/SelectField'
import { FormSkeleton } from '../components/Skeleton'
import { dayStartIso, todayYmd } from '../lib/dates'
import { categoryLabel } from '../lib/labels'
import { clearDraft, emptyDraft, emptyLine, readDraft, writeDraft, type Draft, type DraftLine } from '../lib/orderDraft'

type Props = { initial: Draft; orderId?: number; fallbackCustomer?: { id: number; name: string } }

/**
 * Cantidad (piezas) de una línea: obligatoria en productos por pieza, antes de Kg. Dos excepciones, solo para líneas que
 * VIENEN de la orden que se edita (el servidor cuenta cuántas se permiten): línea en kg heredada de un producto que hoy
 * es por pieza (`legacy`: opcional, déjala vacía para conservarla) y línea por pieza de un producto que volvió a kg
 * (se muestra para que no se pierda en silencio). Las líneas nuevas siguen el modo actual del producto.
 */
function PiecesField({ id, value, countsPieces, legacy, onChange }: { id: string; value: string; countsPieces: boolean; legacy: boolean; onChange: (v: string) => void }) {
  if (!countsPieces && !value) return null
  const hint = countsPieces
    ? legacy
      ? 'Línea anterior en kg: déjala vacía para conservarla'
      : null
    : 'Este producto ya no se cuenta por pieza: se conserva la línea anterior'
  return (
    <>
      <label className="field">
        Cantidad (piezas)
        <input
          className="input"
          required={countsPieces && !legacy}
          inputMode="numeric"
          pattern="[1-9][0-9]{0,4}|100000"
          title="Un número entero de 1 a 100000"
          aria-describedby={hint ? `${id}-hint` : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      {hint && (
        <p id={`${id}-hint`} className="muted">
          {hint}
        </p>
      )}
    </>
  )
}

function OrderForm({ initial, orderId, fallbackCustomer }: Props) {
  const navigate = useNavigate()
  const customers = useCustomers()
  const products = useProducts()
  const fetchLastPrice = useFetchLastPrice()
  const create = useCreateOrder()
  const update = useUpdateOrder()
  const mutation = orderId ? update : create
  const [form, setForm] = useState(initial)
  // Hoy en cada render (pantalla abierta pasada la medianoche CDMX): tope de la fecha y valor por defecto.
  // oxlint-disable-next-line react/purity -- leer el reloj en cada render es lo que se quiere aquí
  const today = todayYmd(new Date())
  // Un segundo clic antes de que la pantalla pinte "guardando" crearía la orden dos veces: `disabled` llega tarde, esto no.
  const sending = useRef(false)

  // Orden nueva: el borrador sigue al formulario (P6).
  useEffect(() => {
    if (!orderId) writeDraft(form)
  }, [form, orderId])

  const edit = (next: (f: Draft) => Draft) => {
    setForm(next)
    mutation.reset() // cualquier cambio descarta advertencias y errores anteriores
    sending.current = false // y los callbacks de un guardado ya descartado no volverán a avisar
  }
  const setLine = (i: number, patch: Partial<DraftLine>) =>
    edit((f) => ({ ...f, items: f.items.map((l, j) => (j === i ? { ...l, ...patch } : l)) }))

  /** Precio inicial: el del producto al instante; si hay último precio (P12) lo reemplaza mientras el usuario no lo haya tocado. */
  async function pickProduct(i: number, productId: string) {
    const product = products.data?.find((p) => String(p.id) === productId)
    // Las piezas de otro producto no aplican, y una línea que cambia de producto ya no es la línea heredada.
    setLine(i, { productId, unitPrice: product?.price ?? '', pieces: '', legacy: false })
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
    if (sending.current) return
    sending.current = true
    const input: OrderInput = {
      customerId: Number(form.customerId),
      concept: form.concept,
      // `pieces` solo en las líneas que lo llevan (productos por pieza, o una línea por pieza heredada): el servidor valida el resto.
      items: form.items.map((l) => ({
        productId: Number(l.productId),
        kg: l.kg.trim(),
        unitPrice: l.unitPrice.trim(),
        ...(l.pieces.trim() ? { pieces: Number(l.pieces) } : {}),
      })),
      ...(confirmOverstock ? { confirmOverstock: true } : {}),
      // La fecha solo viaja si el usuario la eligió (nueva) o la cambió (edición): así una orden editada conserva su hora.
      ...(form.date && (!orderId || form.date !== initial.date) ? { date: dayStartIso(form.date) } : {}),
    }
    const done = (o: Order) => {
      if (!orderId) clearDraft()
      navigate(`/ordenes/${o.id}`)
    }
    const callbacks = { onSuccess: done, onSettled: () => void (sending.current = false) }
    if (orderId) {
      update.mutate({ id: orderId, ...input }, callbacks)
      return
    }
    const key = form.key ?? newSubmitKey()
    setForm((f) => ({ ...f, key })) // sin `edit`: guardar la llave no es un cambio del usuario
    create.mutate(
      { ...input, key },
      { ...callbacks, onError: (e) => void (wasAlreadySaved(e) && setForm((f) => ({ ...f, key: undefined }))) },
    )
  }

  const shortages = stockShortages(mutation.error)
  const productName = (id: number) => products.data?.find((p) => p.id === id)?.name ?? `Producto ${id}`
  const customerOptions: { id: number; name: string }[] = [...(customers.data ?? [])]
  // Un cliente borrado después no impide corregir sus órdenes (P39): se conserva como opción.
  if (fallbackCustomer && !customerOptions.some((c) => c.id === fallbackCustomer.id)) customerOptions.push(fallbackCustomer)
  const dirty = form.customerId !== '' || form.concept !== '' || form.date !== undefined || form.items.some((l) => l.productId || l.kg || l.unitPrice || l.pieces)
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        send(false)
      }}
    >
      <SelectField
        label="Cliente"
        required
        value={form.customerId}
        full={customerOptions.find((c) => String(c.id) === form.customerId)?.name}
        onChange={(e) => edit((f) => ({ ...f, customerId: e.target.value }))}
      >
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
      <label className="field">
        Fecha
        <input
          className="input"
          type="date"
          required
          max={today}
          value={form.date ?? today}
          onChange={(e) => edit((f) => ({ ...f, date: e.target.value }))}
        />
      </label>

      {form.items.map((line, i) => (
        <fieldset key={i} className="line">
          <legend>Línea {i + 1}</legend>
          <SelectField
            label="Producto"
            required
            value={line.productId}
            full={products.data?.find((p) => String(p.id) === line.productId)?.name}
            onChange={(e) => void pickProduct(i, e.target.value)}
          >
            <option value="">Elige un producto</option>
            {products.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({categoryLabel[p.category]})
              </option>
            ))}
          </SelectField>
          <PiecesField
            id={`pieces-${i}`}
            value={line.pieces}
            countsPieces={products.data?.find((p) => String(p.id) === line.productId)?.countsPieces ?? false}
            legacy={line.legacy === true}
            onChange={(pieces) => setLine(i, { pieces })}
          />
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
              <li key={`${s.productId}-${s.unit}`}>
                {productName(s.productId)}: se necesitan {s.requested} {s.unit === 'kg' ? 'kg' : 'pz'} y hay {s.available} {s.unit === 'kg' ? 'kg' : 'pz'}
              </li>
            ))}
          </ul>
          <div className="row-actions">
            <button type="button" className="button" disabled={mutation.isPending} onClick={() => send(true)}>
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
  const failed = queries.find((q) => q.isLoadingError)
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
              date: todayYmd(new Date(order.data.createdAt)),
              items: order.data.items.map((l) => ({ productId: String(l.productId), kg: l.kg, unitPrice: l.unitPrice, pieces: l.pieces === null ? '' : String(l.pieces), legacy: l.pieces === null })),
            }}
          />
        )
      ) : (
        <OrderForm initial={readDraft() ?? emptyDraft} />
      )}
    </section>
  )
}
