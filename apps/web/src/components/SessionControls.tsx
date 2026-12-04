import { logout } from '../auth/session'
import ThemeToggle from './ThemeToggle'

/** Cerrar sesión y tema: en la barra superior en la PC; en la pantalla "Cuenta" en pantalla angosta. */
export default function SessionControls() {
  return (
    <>
      <button type="button" className="button button-ghost" onClick={logout}>
        Cerrar sesión
      </button>
      <ThemeToggle />
    </>
  )
}
