import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'

export const renderApp = (ui: ReactElement, route = '/') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )

/** fetch falso: `routes` mapea "MÉTODO /ruta" a [status, cuerpo]. */
export const stubApi = (routes: Record<string, [number, unknown]>) => {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const path = url.replace(/^\/api/, '')
    const method = init?.method ?? 'GET'
    // Sin coincidencia exacta se ignora la query (los filtros llevan fechas que cambian).
    const hit = routes[`${method} ${path}`] ?? routes[`${method} ${path.split('?')[0]}`]
    if (!hit) throw new Error(`fetch sin stub: ${init?.method ?? 'GET'} ${url}`)
    return Promise.resolve(new Response(JSON.stringify(hit[1]), { status: hit[0] }))
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/**
 * Botones de editar, borrar o guardar (estándares: en Móvil no deben existir, ni deshabilitados).
 * "Descargar PDF" no está aquí: es lectura y sí se ve en Móvil (cliente, 2026-11-27).
 * "Agregar nota" es lo único que se escribe en Móvil (cliente, 2026-12-02): solo ese botón queda fuera.
 */
export const editControls = (root: HTMLElement) =>
  [...root.querySelectorAll('button, [role="button"], a')].filter(
    (el) =>
      el.textContent !== 'Agregar nota' &&
      /editar|borrar|eliminar|guardar|cancelar orden|ajustar|descartar|nuev[oa]|agregar|crear|otra línea|quitar|whatsapp|animales|llegada|registrar|anular/i.test(
        `${el.textContent ?? ''} ${el.getAttribute('aria-label') ?? ''}`,
      ),
  )
