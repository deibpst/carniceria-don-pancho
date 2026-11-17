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
    const hit = routes[`${init?.method ?? 'GET'} ${url.replace(/^\/api/, '')}`]
    if (!hit) throw new Error(`fetch sin stub: ${init?.method ?? 'GET'} ${url}`)
    return Promise.resolve(new Response(JSON.stringify(hit[1]), { status: hit[0] }))
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/** Botones de editar, borrar o guardar (estándares: en Móvil no deben existir, ni deshabilitados). */
export const editControls = (root: HTMLElement) =>
  [...root.querySelectorAll('button, [role="button"], a')].filter((el) =>
    /editar|borrar|eliminar|guardar|cancelar orden|nuevo|agregar|crear/i.test(
      `${el.textContent ?? ''} ${el.getAttribute('aria-label') ?? ''}`,
    ),
  )
