import type { ReactNode } from 'react'
import ThemeToggle from './ThemeToggle'

/** Barra superior común (tema + acciones de la pantalla) y contenido. */
export default function Layout({ actions, children }: { actions?: ReactNode; children: ReactNode }) {
  return (
    <>
      <header className="topbar">
        {actions}
        <ThemeToggle />
      </header>
      <main className="page">{children}</main>
    </>
  )
}
