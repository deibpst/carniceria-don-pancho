import { Navigate } from 'react-router'
import { setMode, useIsWide, useMode } from '../mode'

/** Un solo botón visible según el ancho (REQUIREMENTS §3.4): PC en pantalla ancha, Móvil en angosta. */
function ModePicker() {
  const wide = useIsWide()
  return (
    <section className="card">
      <h1>¿Cómo vas a usar la app?</h1>
      <p className="muted">{wide ? 'Modo PC: puedes editar.' : 'Modo Móvil: solo lectura (puedes agregar notas).'}</p>
      <button className="button" onClick={() => setMode(wide ? 'pc' : 'movil')}>
        {wide ? 'PC' : 'Móvil'}
      </button>
    </section>
  )
}

/** `/`: elegir modo; con modo elegido entra a Órdenes. */
export default function HomePage() {
  return useMode() === null ? <ModePicker /> : <Navigate to="/ordenes" replace />
}
