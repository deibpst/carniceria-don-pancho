import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { token } from '../auth/session'
import { baseRoutes } from '../test/fixtures'
import { renderApp, stubApi } from '../test/utils'

const narrow = window.matchMedia
const wide = () => {
  window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
}

beforeEach(() => {
  token.set('t')
  stubApi(baseRoutes)
  vi.stubGlobal('scrollTo', vi.fn())
})
afterEach(() => void (window.matchMedia = narrow))

const nav = () => screen.getByRole('navigation', { name: 'Principal' })
const session = () => screen.queryAllByRole('button', { name: 'Cerrar sesión' })
const theme = () => screen.queryAllByRole('button', { name: /Cambiar a modo/ })

describe('navegación en pantalla angosta', () => {
  it('las cuatro secciones van en la barra inferior, después del contenido; sin sesión ni tema', () => {
    renderApp(<App />, '/ordenes')
    expect(within(nav()).getAllByRole('link').map((a) => a.textContent)).toEqual(['Órdenes', 'Clientes', 'Productos', 'Cuenta'])
    expect(screen.getByRole('main').compareDocumentPosition(nav())).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(session()).toEqual([])
    expect(theme()).toEqual([])
  })

  it('"Cuenta" ofrece el tema y cerrar sesión, una sola vez cada uno', () => {
    renderApp(<App />, '/cuenta')
    expect(session()).toHaveLength(1)
    expect(theme()).toHaveLength(1)
    fireEvent.click(session()[0]!)
    expect(token.get()).toBeNull()
  })

  it('cambiar de sección desde la barra empieza arriba', () => {
    renderApp(<App />, '/ordenes')
    fireEvent.click(within(nav()).getByRole('link', { name: 'Clientes' }))
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
  })
})

describe('navegación en la PC', () => {
  it('todo sigue en la barra superior y "Cuenta" no lo repite', () => {
    wide()
    renderApp(<App />, '/cuenta')
    const bar = screen.getByRole('banner')
    expect(within(bar).getByRole('navigation', { name: 'Principal' })).toBeTruthy()
    expect(within(bar).getByRole('button', { name: 'Cerrar sesión' })).toBeTruthy()
    expect(session()).toHaveLength(1)
    expect(theme()).toHaveLength(1)
  })
})
