import { Navigate, NavLink, Outlet } from 'react-router'
import { useMe } from '../api/auth'
import { useToken } from '../auth/session'
import { useIsWide } from '../lib/useIsWide'
import SessionControls from './SessionControls'
import StaleNotice from './StaleNotice'

const link = ({ isActive }: { isActive: boolean }) => `button button-ghost${isActive ? ' is-active' : ''}`

const sections = [
  ['/ordenes', 'Órdenes'],
  ['/clientes', 'Clientes'],
  ['/productos', 'Productos'],
  ['/cuenta', 'Cuenta'],
] as const

/** Marca visible solo en la cuenta de menudeo, para no confundir los dos perfiles. */
function ProfileBadge() {
  return useMe().data?.profile === 'MENUDEO' ? <strong className="badge">Menudeo</strong> : null
}

/**
 * Rutas protegidas: sin sesión → login. En la PC la barra va arriba; en pantalla angosta las secciones van en una barra
 * inferior y sesión y tema pasan a "Cuenta".
 */
export default function AppShell() {
  const authenticated = useToken() !== null
  const wide = useIsWide()
  if (!authenticated) return <Navigate to="/login" replace />

  const nav = (
    <nav className={wide ? 'nav' : 'tabbar'} aria-label="Principal">
      {sections.map(([to, label]) => (
        // La barra inferior se toca estando a media página: la sección nueva empieza arriba.
        <NavLink key={to} to={to} className={link} onClick={wide ? undefined : () => window.scrollTo(0, 0)}>
          {label}
        </NavLink>
      ))}
    </nav>
  )

  return (
    <>
      <header className="topbar">
        <ProfileBadge />
        {wide && (
          <>
            {nav}
            <SessionControls />
          </>
        )}
      </header>
      {wide && <StaleNotice />}
      <main className="page">
        <Outlet />
      </main>
      {!wide && (
        // El aviso va pegado a la barra inferior: se ve aunque se esté a media pantalla.
        <div className="dock">
          <StaleNotice />
          {nav}
        </div>
      )}
    </>
  )
}
