import { focusManager } from '@tanstack/react-query'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { token } from '../auth/session'
import { baseRoutes } from '../test/fixtures'
import { renderApp, stubApi } from '../test/utils'

beforeEach(() => token.set('abc'))
afterEach(() => focusManager.setFocused(undefined))

const NOTICE = 'No se pudo actualizar: puede faltar lo último guardado.'

/** API falsa a la que se le puede cortar la red. */
function api() {
  const mock = stubApi(baseRoutes)
  const answer = mock.getMockImplementation()!
  let down = false
  mock.mockImplementation((url, init) => (down ? Promise.reject(new TypeError('Failed to fetch')) : answer(url, init)))
  return { mock, cut: (v: boolean) => void (down = v) }
}

/** Salir a otra app y volver: TanStack Query actualiza lo que está en pantalla. */
const leaveAndReturn = () => {
  focusManager.setFocused(false)
  focusManager.setFocused(true)
}

describe('actualización fallida con datos ya en pantalla', () => {
  it.each([
    ['abono de una orden', '/ordenes/3', 'Monto', '10'],
    ['abono general', '/clientes/1/estado-de-cuenta', 'Monto', '10'],
    ['llegada', '/productos/llegada', 'Animal', '5'],
    ['ajuste de stock', '/productos/7/stock', 'Cambio en kg (negativo para restar)', '2'],
    ['orden nueva', '/ordenes/nueva', 'Concepto', 'Fiesta'],
  ])('%s: el formulario y lo capturado siguen, con aviso y reintento', async (_name, route, label, value) => {
    const server = api()
    renderApp(<App />, route)
    const field = (await screen.findByLabelText(label)) as HTMLInputElement
    fireEvent.change(field, { target: { value } })
    expect(screen.queryByText(NOTICE)).toBeNull()

    server.cut(true)
    leaveAndReturn()
    expect(await screen.findByText(NOTICE)).toBeTruthy()
    expect(screen.getByLabelText(label)).toBe(field) // el mismo formulario: conserva su llave de envío
    expect(field.value).toBe(value)

    server.cut(false)
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull())
    expect(field.value).toBe(value)
  })

  it.each([
    ['pantalla angosta', false],
    ['PC', true],
  ])('%s: el aviso va fijo abajo, una sola vez', async (_name, wide) => {
    const narrow = window.matchMedia
    if (wide) window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    try {
      const server = api()
      renderApp(<App />, '/ordenes/3')
      await screen.findByLabelText('Monto')
      server.cut(true)
      leaveAndReturn()
      const notice = await screen.findByText(NOTICE)
      expect(notice.closest('.dock')).not.toBeNull()
      expect(screen.getAllByText(NOTICE)).toHaveLength(1)
      expect(document.querySelector('main')!.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    } finally {
      window.matchMedia = narrow
    }
  })

  it('si la pantalla nunca cargó, sigue el error completo con Reintentar y sin el aviso', async () => {
    api().cut(true)
    renderApp(<App />, '/ordenes/3')
    expect(await screen.findByText('No se pudo conectar con el servidor')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy()
    expect(screen.queryByText(NOTICE)).toBeNull()
  })
})
