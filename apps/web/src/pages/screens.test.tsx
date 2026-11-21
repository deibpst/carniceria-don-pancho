import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { mode, token } from '../auth/session'
import { dayStartIso, monthStartYmd } from '../lib/dates'
import { readDraft, writeDraft } from '../lib/orderDraft'
import { baseRoutes, customerA, customerListA, orderA, productA, summaryA } from '../test/fixtures'
import { editControls, renderApp, stubApi } from '../test/utils'
import CustomerFormPage from './CustomerFormPage'

const bodyOf = (fetchMock: ReturnType<typeof stubApi>, method: string, url: string) => {
  const call = fetchMock.mock.calls.find(([u, i]) => u === `/api${url}` && (i as RequestInit | undefined)?.method === method)
  const init = call?.[1] as RequestInit | undefined
  return JSON.parse(String(init?.body))
}

beforeEach(() => token.set('t'))
afterEach(() => mode.set(null))

const listRoutes: [string, string][] = [
  ['/ordenes', 'Ana Pérez'],
  ['/ordenes/3', 'Fiesta'],
  ['/clientes', 'Ana Pérez'],
  ['/clientes/1/estado-de-cuenta', 'Fiesta'],
  ['/productos', 'Bistec'],
]
const editRoutes = [
  '/ordenes/nueva',
  '/ordenes/3/editar',
  '/clientes/nuevo',
  '/clientes/1/editar',
  '/productos/nuevo',
  '/productos/7/editar',
  '/productos/7/stock',
  '/cuenta',
]

describe('Móvil sin controles de edición', () => {
  it.each(listRoutes)('%s en Móvil no tiene controles de edición', async (route, text) => {
    mode.set('movil')
    stubApi(baseRoutes)
    const { container } = renderApp(<App />, route)
    await screen.findAllByText(text)
    expect(editControls(container)).toEqual([])
  })

  it.each(editRoutes)('%s en Móvil redirige al listado, sin controles', async (route) => {
    mode.set('movil')
    stubApi(baseRoutes)
    const { container } = renderApp(<App />, route)
    await screen.findByRole('heading', { name: 'Órdenes' })
    await screen.findAllByText('Ana Pérez')
    expect(editControls(container)).toEqual([])
    expect(screen.queryByRole('link', { name: 'Cuenta' })).toBeNull()
  })

  it.each(listRoutes)('%s en PC sí tiene controles (el test de Móvil no es vacío)', async (route, text) => {
    mode.set('pc')
    stubApi(baseRoutes)
    const { container } = renderApp(<App />, route)
    await screen.findAllByText(text)
    expect(editControls(container).length).toBeGreaterThan(0)
  })
})

describe('skeletons', () => {
  it.each([...listRoutes.map(([r]) => r), '/clientes/1/editar', '/productos/7/editar', '/productos/7/stock'])(
    '%s muestra skeleton, no spinner, mientras carga',
    (route) => {
      mode.set('pc')
      stubApi(baseRoutes)
      const { container } = renderApp(<App />, route)
      expect(container.querySelector('[data-skeleton]')).not.toBeNull()
      expect(screen.queryByRole('progressbar')).toBeNull()
    },
  )
})

describe('órdenes', () => {
  it('el listado pide por defecto desde el inicio del mes CDMX y sin `to`', async () => {
    mode.set('pc')
    const fetchMock = stubApi(baseRoutes)
    renderApp(<App />, '/ordenes')
    await screen.findAllByText('Ana Pérez')
    const url = String(fetchMock.mock.calls.find(([u]) => String(u).startsWith('/api/orders'))?.[0])
    expect(url).toContain(`from=${encodeURIComponent(dayStartIso(monthStartYmd(new Date())))}`)
    expect(url).not.toContain('to=')
  })

  it('cancelar pide confirmación y manda POST /orders/:id/cancel', async () => {
    mode.set('pc')
    const fetchMock = stubApi({ ...baseRoutes, 'POST /orders/3/cancel': [200, { ...orderA, status: 'CANCELADA' }] })
    renderApp(<App />, '/ordenes/3')
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar orden' }))
    expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === 'POST')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Sí, cancelar' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => u === '/api/orders/3/cancel')).toBe(true))
  })

  it('el listado muestra el pendiente de cada orden, tal cual lo manda la API', async () => {
    mode.set('pc')
    stubApi(baseRoutes)
    renderApp(<App />, '/ordenes')
    expect(await screen.findByText('pendiente $260.00')).toBeTruthy()
  })

  it('una orden cancelada se marca Cancelada y no muestra pendiente', async () => {
    mode.set('pc')
    stubApi({ ...baseRoutes, 'GET /orders': [200, [{ ...summaryA, status: 'CANCELADA', pending: '0.00' }]] })
    renderApp(<App />, '/ordenes')
    const row = await screen.findByRole('link', { name: /#3/ })
    expect(within(row).getByText('Cancelada')).toBeTruthy()
    expect(within(row).queryByText(/pendiente/)).toBeNull()
  })

  it('una orden cancelada no ofrece editar ni cancelar', async () => {
    mode.set('pc')
    stubApi({ ...baseRoutes, 'GET /orders/3': [200, { ...orderA, status: 'CANCELADA', pending: '0.00' }] })
    renderApp(<App />, '/ordenes/3')
    await screen.findByText('Fiesta')
    expect(editControls(document.body)).toEqual([])
  })
})

describe('clientes', () => {
  it('la lista muestra el saldo pendiente de cada cliente', async () => {
    mode.set('pc')
    stubApi({ ...baseRoutes, 'GET /customers': [200, [customerListA, { ...customerListA, id: 2, name: 'Beto', pending: '0.00' }]] })
    renderApp(<App />, '/clientes')
    expect(await screen.findByText('Saldo pendiente $260.00')).toBeTruthy()
    expect(screen.getByText('Saldo pendiente $0.00')).toBeTruthy()
  })

  it('borrar pide confirmación en la fila y manda DELETE', async () => {
    mode.set('pc')
    const fetchMock = stubApi({ ...baseRoutes, 'DELETE /customers/1': [204, null] })
    renderApp(<App />, '/clientes')
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar' }))
    expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === 'DELETE')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Sí, borrar' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => u === '/api/customers/1')).toBe(true))
  })

  it('cliente nuevo desde la orden: queda vinculado en el borrador y se conserva lo ya escrito', async () => {
    mode.set('pc')
    writeDraft({ customerId: '', concept: 'Fiesta', items: [{ productId: '7', kg: '2', unitPrice: '175.00' }] })
    const fetchMock = stubApi({ ...baseRoutes, 'POST /customers': [201, customerA] })
    renderApp(
      <Routes>
        <Route path="/clientes/nuevo" element={<CustomerFormPage />} />
        <Route path="/ordenes/nueva" element={<p>orden nueva</p>} />
      </Routes>,
      '/clientes/nuevo?desdeOrden=1',
    )
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Ana Pérez' } })
    fireEvent.change(screen.getByLabelText('Teléfono (10 dígitos)'), { target: { value: '5512345678' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cliente' }))
    expect(await screen.findByText('orden nueva')).toBeTruthy()
    expect(bodyOf(fetchMock, 'POST', '/customers')).toEqual({ name: 'Ana Pérez', phone: '5512345678' })
    expect(readDraft()).toEqual({ customerId: '1', concept: 'Fiesta', items: [{ productId: '7', kg: '2', unitPrice: '175.00' }] })
  })

  it('sin desdeOrden vuelve al listado y no toca el borrador', async () => {
    mode.set('pc')
    stubApi({ ...baseRoutes, 'POST /customers': [201, customerA] })
    renderApp(
      <Routes>
        <Route path="/clientes/nuevo" element={<CustomerFormPage />} />
        <Route path="/clientes" element={<p>listado</p>} />
      </Routes>,
      '/clientes/nuevo',
    )
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Ana Pérez' } })
    fireEvent.change(screen.getByLabelText('Teléfono (10 dígitos)'), { target: { value: '5512345678' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cliente' }))
    expect(await screen.findByText('listado')).toBeTruthy()
    expect(readDraft()).toBeNull()
  })
})

describe('productos', () => {
  it('lista la categoría Cortes premium', async () => {
    mode.set('pc')
    const premium = { ...productA, id: 9, name: 'Rib eye', category: 'CORTES_PREMIUM' as const }
    stubApi({ ...baseRoutes, 'GET /products': [200, [productA, premium]] })
    renderApp(<App />, '/productos')
    expect(await screen.findByRole('heading', { name: 'Cortes premium' })).toBeTruthy()
    expect(screen.getByText('Rib eye')).toBeTruthy()
  })

  it('ajustar stock manda deltaKg como string y nota opcional', async () => {
    mode.set('pc')
    const fetchMock = stubApi({ ...baseRoutes, 'POST /products/7/stock-adjust': [200, baseRoutes['GET /products'][1]] })
    renderApp(<App />, '/productos/7/stock')
    fireEvent.change(await screen.findByLabelText('Cambio en kg (negativo para restar)'), { target: { value: '-1.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ajuste' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => u === '/api/products/7/stock-adjust')).toBe(true))
    expect(bodyOf(fetchMock, 'POST', '/products/7/stock-adjust')).toEqual({ deltaKg: '-1.5' })
  })
})
