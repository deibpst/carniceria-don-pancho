import { Navigate, NavLink, Outlet } from 'react-router'
import { useMe } from '../api/auth'
import { logout, useToken } from '../auth/session'
import ThemeToggle from './ThemeToggle'

const link = ({ isActive }: { isActive: boolean }) => `button button-ghost${isActive ? ' is-active' : ''}`

/** Marca visible solo en la cuenta de menudeo, para no confundir los dos perfiles. */
function ProfileBadge() {
  return useMe().data?.profile === 'MENUDEO' ? <strong className="badge">Menudeo</strong> : null
}

/** Rutas protegidas: sin sesión → login. Barra de navegación y contenido. */
export default function AppShell() {
  const authenticated = useToken() !== null
  if (!authenticated) return <Navigate to="/login" replace />

  return (
    <>
      <header className="topbar">
        <ProfileBadge />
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
          <NavLink to="/cuenta" className={link}>
            Cuenta
          </NavLink>
        </nav>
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
