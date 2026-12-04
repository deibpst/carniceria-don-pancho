import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { token } from '../auth/session'
import { readDraft } from '../lib/orderDraft'
import { baseRoutes, cuartoDelantero, orderA, pezcuezo, productA } from '../test/fixtures'
import { renderApp, stubApi } from '../test/utils'

beforeEach(() => token.set('abc'))

const RETRY_SAFE = 'No se pudo conectar. No salgas de esta pantalla; cuando vuelva la señal, guarda otra vez. No se duplicará.'

type Api = ReturnType<typeof stubApi>

const keysOf = (api: Api, path: string) =>
  api.mock.calls
    .filter(([url, init]) => url === `/api${path}` && init?.method === 'POST')
    .map(([, init]) => new Headers(init?.headers).get('idempotency-key'))

/** El primer POST a `path` se pierde (red caída); los siguientes contestan lo de `routes`. */
function loseFirst(routes: Record<string, [number, unknown]>, path: string) {
  const api = stubApi(routes)
  const answer = api.getMockImplementation()!
  let lost = false
  api.mockImplementation((url, init) => {
    if (lost || url !== `/api${path}` || init?.method !== 'POST') return answer(url, init)
    lost = true
    return Promise.reject(new TypeError('Failed to fetch'))
  })
  return api
}

const press = async (name: string, api: Api, path: string, times: number) => {
  const button = screen.getByRole('button', { name }) as HTMLButtonElement
  await waitFor(() => expect(button.disabled).toBe(false))
  fireEvent.click(button)
  await waitFor(() => expect(keysOf(api, path)).toHaveLength(times))
}

async function fillOrder() {
  fireEvent.change(await screen.findByLabelText('Cliente'), { target: { value: '1' } })
  fireEvent.change(screen.getByLabelText('Concepto'), { target: { value: 'Fiesta' } })
  fireEvent.change(screen.getByLabelText('Producto'), { target: { value: String(productA.id) } })
  fireEvent.change(screen.getByLabelText('Kg'), { target: { value: '2' } })
}

describe('llave de envío', () => {
  it('abono: el reintento repite la llave; el siguiente abono usa otra', async () => {
    const path = '/orders/3/payments'
    const api = loseFirst({ ...baseRoutes, [`POST ${path}`]: [201, orderA] }, path)
    renderApp(<App />, '/ordenes/3')
    const amount = (await screen.findByLabelText('Monto')) as HTMLInputElement
    fireEvent.change(amount, { target: { value: '10' } })
    await press('Registrar abono', api, path, 1)
    expect(await screen.findByText(RETRY_SAFE)).toBeTruthy()
    await press('Registrar abono', api, path, 2)
    await waitFor(() => expect(amount.value).toBe(''))
    fireEvent.change(amount, { target: { value: '10' } })
    await press('Registrar abono', api, path, 3)
    const [first, retry, next] = keysOf(api, path)
    expect(first).toMatch(/^[0-9a-f]{32}$/)
    expect(retry).toBe(first)
    expect(next).not.toBe(first)
  })

  it('orden nueva: la llave se guarda con el borrador y sobrevive a salir y volver', async () => {
    const api = loseFirst({ ...baseRoutes, 'POST /orders': [201, orderA] }, '/orders')
    const { unmount } = renderApp(<App />, '/ordenes/nueva')
    await fillOrder()
    await press('Guardar orden', api, '/orders', 1)
    expect(await screen.findByText(RETRY_SAFE)).toBeTruthy()
    unmount()
    renderApp(<App />, '/ordenes/nueva')
    await screen.findByLabelText('Cliente')
    await press('Guardar orden', api, '/orders', 2)
    const [first, retry] = keysOf(api, '/orders')
    expect(first).toMatch(/^[0-9a-f]{32}$/)
    expect(retry).toBe(first)
    await waitFor(() => expect(readDraft()).toBeNull())
  })

  it('ENVIO_REPETIDO en una orden: muestra el aviso y el siguiente guardado usa otra llave', async () => {
    const message = 'El envío anterior sí se guardó. Revísalo antes de volver a guardar.'
    const api = stubApi({ ...baseRoutes, 'POST /orders': [409, { code: 'ENVIO_REPETIDO', message }] })
    renderApp(<App />, '/ordenes/nueva')
    await fillOrder()
    await press('Guardar orden', api, '/orders', 1)
    expect(await screen.findByText(message)).toBeTruthy()
    await press('Guardar orden', api, '/orders', 2)
    const [first, second] = keysOf(api, '/orders')
    expect(second).not.toBe(first)
  })

  it.each([
    ['llegada', '/productos/llegada', '/animals/5/arrivals', 'Animal', '5', 'Guardar llegada', [pezcuezo, cuartoDelantero]],
    ['ajuste de stock', '/productos/7/stock', '/products/7/stock-adjust', 'Cambio en kg (negativo para restar)', '2', 'Guardar ajuste', productA],
  ])('%s: el reintento repite la llave', async (_name, route, path, label, value, button, response) => {
    const api = loseFirst({ ...baseRoutes, [`POST ${path}`]: [200, response] }, path)
    renderApp(<App />, route)
    fireEvent.change(await screen.findByLabelText(label), { target: { value } })
    await press(button, api, path, 1)
    expect(await screen.findByText(RETRY_SAFE)).toBeTruthy()
    await press(button, api, path, 2)
    const [first, retry] = keysOf(api, path)
    expect(first).toMatch(/^[0-9a-f]{32}$/)
    expect(retry).toBe(first)
  })

  it('abono general: el reintento repite la llave', async () => {
    const path = '/customers/1/payments'
    const api = loseFirst({ ...baseRoutes, [`POST ${path}`]: [201, { payments: [] }] }, path)
    renderApp(<App />, '/clientes/1/estado-de-cuenta')
    fireEvent.change(await screen.findByLabelText('Monto'), { target: { value: '10' } })
    await press('Registrar abono', api, path, 1)
    expect(await screen.findByText(RETRY_SAFE)).toBeTruthy()
    await press('Registrar abono', api, path, 2)
    const [first, retry] = keysOf(api, path)
    expect(first).toMatch(/^[0-9a-f]{32}$/)
    expect(retry).toBe(first)
  })
})
