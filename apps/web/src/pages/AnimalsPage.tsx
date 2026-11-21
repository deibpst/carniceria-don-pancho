import { Link } from 'react-router'
import { useAnimals } from '../api/animals'
import LoadError from '../components/LoadError'
import { ListSkeleton } from '../components/Skeleton'

/** `/animales`: recetas de despiece (solo edición: la ruta vive dentro de `EditOnly`). */
export default function AnimalsPage() {
  const animals = useAnimals()

  return (
    <section className="content">
      <h1>Animales</h1>
      <div className="toolbar">
        <Link className="button" to="/animales/nuevo">
          Nuevo animal
        </Link>
      </div>
      {animals.isPending ? (
        <ListSkeleton actions />
      ) : animals.isError ? (
        <LoadError error={animals.error} retry={() => void animals.refetch()} />
      ) : animals.data.length === 0 ? (
        <p className="muted">Aún no hay animales.</p>
      ) : (
        <ul className="list">
          {animals.data.map((a) => (
            <li key={a.id} className="row">
              <div className="row-main">
                <strong>{a.name}</strong>
                <span className="muted">{a.pieces.map((p) => `${p.quantity} ${p.productName}`).join(', ')}</span>
              </div>
              <div className="row-actions">
                <Link className="button button-ghost" to={`/animales/${a.id}/editar`}>
                  Editar
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
