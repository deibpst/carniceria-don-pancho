import { Navigate, NavLink, Outlet, useLocation } from 'react-router'
import { logout, useToken } from '../auth/session'
import { useCanEdit, useMode } from '../mode'
import ThemeToggle from './ThemeToggle'

const link = ({ isActive }: { isActive: boolean }) => `button button-ghost${isActive ? ' is-active' : ''}`

/** Rutas protegidas: sin sesión → login; sin modo elegido → selector de modo; con modo, barra de navegación. */
export default function AppShell() {
  const authenticated = useToken() !== null
  const mode = useMode()
  const canEdit = useCanEdit()
  const { pathname } = useLocation()
  if (!authenticated) return <Navigate to="/login" replace />
  if (mode === null && pathname !== '/') return <Navigate to="/" replace />

  return (
    <>
      <header className="topbar">
        {mode !== null && (
          <nav className="nav" aria-label="Principal">
            <NavLink to="/ordenes" className={link}>
              Órdenes
            </NavLink>
            <NavLink to="/clientes" className={link}>
              Clientes
            </NavLink>
            <NavLink to="/productos" className={link}>
              Productos
            </NavLink>
            {canEdit && (
              <NavLink to="/cuenta" className={link}>
                Cuenta
              </NavLink>
            )}
          </nav>
        )}
        <button className="button button-ghost" onClick={logout}>
          Cerrar sesión
        </button>
        <ThemeToggle />
      </header>
      <main className="page">
        <Outlet />
      </main>
    </>
  )
}
