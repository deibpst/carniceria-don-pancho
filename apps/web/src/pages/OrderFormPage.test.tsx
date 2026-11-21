import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mode } from '../auth/session'
import { readDraft } from '../lib/orderDraft'
import { baseRoutes, orderA } from '../test/fixtures'
import { renderApp, stubApi } from '../test/utils'
import OrderFormPage from './OrderFormPage'

const bodyOf = (fetchMock: ReturnType<typeof stubApi>, url: string) => {
  const call = fetchMock.mock.calls.find(([u, i]) => u === `/api${url}` && (i as RequestInit | undefined)?.body !== undefined)
  const init = call?.[1] as RequestInit | undefined
  return JSON.parse(String(init?.body))
}

const renderNew = () =>
  renderApp(
    <Routes>
      <Route path="/ordenes/nueva" element={<OrderFormPage />} />
      <Route path="/ordenes/:id" element={<p>detalle</p>} />
    </Routes>,
    '/ordenes/nueva',
  )

const fillLine = async () => {
  fireEvent.change(await screen.findByLabelText('Cliente'), { target: { value: '1' } })
  fireEvent.change(screen.getByLabelText('Concepto'), { target: { value: 'Fiesta' } })
  fireEvent.change(screen.getByLabelText('Producto'), { target: { value: '7' } })
  fireEvent.change(screen.getByLabelText('Kg'), { target: { value: '2' } })
}

beforeEach(() => mode.set('pc'))
afterEach(() => mode.set(null))

describe('OrderFormPage', () => {
  it('muestra skeleton mientras cargan clientes y productos', () => {
    stubApi(baseRoutes)
    const { container } = renderNew()
    expect(container.querySelector('[data-skeleton]')).not.toBeNull()
  })

  it('al elegir producto rellena el último precio; sin último precio usa el del producto', async () => {
    stubApi(baseRoutes)
    renderNew()
    fireEvent.change(await screen.findByLabelText('Producto'), { target: { value: '7' } })
    await waitFor(() => expect((screen.getByLabelText('Precio por kg') as HTMLInputElement).value).toBe('175.00'))
    fireEvent.change(screen.getByLabelText('Producto'), { target: { value: '8' } })
    await waitFor(() => expect((screen.getByLabelText('Precio por kg') as HTMLInputElement).value).toBe('120.00'))
  })

  it('al enfocar el precio se selecciona todo el monto', async () => {
    stubApi(baseRoutes)
    renderNew()
    const price = await screen.findByLabelText('Precio por kg')
    let selected = false
    price.addEventListener('focus', () => void 0)
    ;(price as HTMLInputElement).select = () => void (selected = true)
    fireEvent.focus(price)
    expect(selected).toBe(true)
  })

  it('crea la orden con strings (sin recalcular dinero), borra el borrador y va al detalle', async () => {
    const fetchMock = stubApi({ ...baseRoutes, 'POST /orders': [201, orderA] })
    renderNew()
    await fillLine()
    await waitFor(() => expect((screen.getByLabelText('Precio por kg') as HTMLInputElement).value).toBe('175.00'))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
    expect(await screen.findByText('detalle')).toBeTruthy()
    expect(bodyOf(fetchMock, '/orders')).toEqual({
      customerId: 1,
      concept: 'Fiesta',
      items: [{ productId: 7, kg: '2', unitPrice: '175.00' }],
    })
    expect(readDraft()).toBeNull()
  })

  it('conserva el borrador en sessionStorage y lo restaura al volver', async () => {
    stubApi(baseRoutes)
    const first = renderNew()
    await fillLine()
    expect(readDraft()?.concept).toBe('Fiesta')
    first.unmount()
    renderNew()
    expect((await screen.findByLabelText('Concepto') as HTMLInputElement).value).toBe('Fiesta')
    expect((screen.getByLabelText('Cliente') as HTMLSelectElement).value).toBe('1')
  })

  it('STOCK_INSUFICIENTE: advierte y reenvía con confirmOverstock al aceptar', async () => {
    let calls = 0
    const fetchMock = stubApi({
      ...baseRoutes,
      'POST /orders': [409, { code: 'STOCK_INSUFICIENTE', message: 'Stock insuficiente', details: [{ productId: 7, unit: 'kg', requested: '30.000', available: '25.000' }] }],
    })
    // Segunda llamada (con confirmOverstock) responde 201.
    const original = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url, init) =>
      url === '/api/orders' && init?.method === 'POST' && ++calls === 2
        ? Promise.resolve(new Response(JSON.stringify(orderA), { status: 201 }))
        : original(url, init),
    )
    renderNew()
    await fillLine()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText(/Bistec/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar de todos modos' }))
    expect(await screen.findByText('detalle')).toBeTruthy()
    const posts = fetchMock.mock.calls.filter(([u, i]) => u === '/api/orders' && (i as RequestInit).method === 'POST')
    expect(JSON.parse(String((posts[0][1] as RequestInit).body)).confirmOverstock).toBeUndefined()
    expect(JSON.parse(String((posts[1][1] as RequestInit).body)).confirmOverstock).toBe(true)
  })

  it('editar con total por debajo de lo abonado: muestra el aviso del servidor y no navega', async () => {
    const message = 'El nuevo total ($200.00) es menor a lo ya abonado ($250.00)'
    stubApi({
      ...baseRoutes,
      'PUT /orders/3': [409, { code: 'TOTAL_MENOR_A_ABONADO', message, details: { paid: '250.00' } }],
    })
    renderApp(
      <Routes>
        <Route path="/ordenes/:id/editar" element={<OrderFormPage />} />
        <Route path="/ordenes/:id" element={<p>detalle</p>} />
      </Routes>,
      '/ordenes/3/editar',
    )
    await screen.findByLabelText('Concepto')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
    expect((await screen.findByRole('alert')).textContent).toBe(message)
    expect(screen.queryByText('detalle')).toBeNull()
  })

  it('editar: carga la orden y manda PUT', async () => {
    const fetchMock = stubApi({ ...baseRoutes, 'PUT /orders/3': [200, orderA] })
    renderApp(
      <Routes>
        <Route path="/ordenes/:id/editar" element={<OrderFormPage />} />
        <Route path="/ordenes/:id" element={<p>detalle</p>} />
      </Routes>,
      '/ordenes/3/editar',
    )
    expect((await screen.findByLabelText('Concepto') as HTMLInputElement).value).toBe('Fiesta')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
    expect(await screen.findByText('detalle')).toBeTruthy()
    expect(bodyOf(fetchMock, '/orders/3').items).toEqual([{ productId: 7, kg: '2.000', unitPrice: '180.00' }])
  })
})
