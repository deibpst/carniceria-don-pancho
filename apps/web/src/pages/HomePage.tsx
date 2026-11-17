import Layout from '../components/Layout'
import { logout } from '../auth/session'
import { setMode, useIsWide, useMode } from '../mode'

/** Un solo botón visible según el ancho (REQUIREMENTS §3.4): PC en pantalla ancha, Móvil en angosta. */
function ModePicker() {
  const wide = useIsWide()
  return (
    <section className="card">
      <h1>¿Cómo vas a usar la app?</h1>
      <p className="muted">{wide ? 'Modo PC: puedes editar.' : 'Modo Móvil: solo lectura.'}</p>
      <button className="button" onClick={() => setMode(wide ? 'pc' : 'movil')}>
        {wide ? 'PC' : 'Móvil'}
      </button>
    </section>
  )
}

export default function HomePage() {
  const mode = useMode()
  return (
    <Layout
      actions={
        <button className="button button-ghost" onClick={logout}>
          Cerrar sesión
        </button>
      }
    >
      {mode === null ? (
        <ModePicker />
      ) : (
        <section className="card">
          <h1>Inicio</h1>
          <p className="muted">Modo {mode === 'pc' ? 'PC' : 'Móvil'}.</p>
        </section>
      )}
    </Layout>
  )
}
