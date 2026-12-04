import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAnimals, useRegisterArrival } from '../api/animals'
import Field from '../components/Field'
import FormError from '../components/FormError'
import LoadError from '../components/LoadError'
import SelectField from '../components/SelectField'
import { FormSkeleton } from '../components/Skeleton'

/** `/productos/llegada`: suma al stock las piezas de N animales (cantidad × piezas de su receta). */
export default function ArrivalPage() {
  const navigate = useNavigate()
  const animals = useAnimals()
  const arrival = useRegisterArrival()
  const [animalId, setAnimalId] = useState('')
  const [count, setCount] = useState('1')
  const animal = animals.data?.find((a) => String(a.id) === animalId)
  const n = Number(count)
  const validCount = Number.isInteger(n) && n >= 1 && n <= 100

  return (
    <section className="card">
      <h1>Registrar llegada</h1>
      {animals.isPending ? (
        <FormSkeleton fields={3} />
      ) : animals.isLoadingError ? (
        <LoadError error={animals.error} retry={() => void animals.refetch()} />
      ) : animals.data.length === 0 ? (
        <p className="muted">
          Aún no hay animales.{' '}
          <Link to="/animales/nuevo">Nuevo animal</Link>
        </p>
      ) : (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault()
            const note = String(new FormData(e.currentTarget).get('note') ?? '').trim()
            arrival.mutate(
              { id: Number(animalId), count: n, ...(note ? { note } : {}) },
              { onSuccess: () => navigate('/productos') },
            )
          }}
        >
          <SelectField label="Animal" required value={animalId} onChange={(e) => setAnimalId(e.target.value)}>
            <option value="">Elige un animal</option>
            {animals.data.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </SelectField>
          <Field label="Cantidad (1 a 100)" type="number" min={1} max={100} step={1} value={count} onChange={(e) => setCount(e.target.value)} />
          {/* Siempre en el DOM: una región aria-live que aparece junto con su texto no siempre se anuncia. */}
          <p className="muted" aria-live="polite">
            {animal && validCount ? animal.pieces.map((p) => `+${p.quantity * n} ${p.productName}`).join(', ') : ''}
          </p>
          <Field label="Nota (opcional)" name="note" required={false} autoComplete="off" />
          <FormError error={arrival.error} />
          <button className="button" disabled={arrival.isPending}>
            {arrival.isPending ? 'Guardando…' : 'Guardar llegada'}
          </button>
        </form>
      )}
    </section>
  )
}
