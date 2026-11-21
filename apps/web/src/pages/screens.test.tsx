import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { mode, token } from '../auth/session'
import { dayStartIso, monthStartYmd } from '../lib/dates'
import { readDraft, writeDraft } from '../lib/orderDraft'
import { baseRoutes, customerA, customerListA, orderA, productA, productPiece, summaryA } from '../test/fixtures'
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
  '/productos/llegada',
  '/animales',
  '/animales/nuevo',
  '/animales/5/editar',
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
  it.each([...listRoutes.map(([r]) => r), '/clientes/1/editar', '/productos/7/editar', '/productos/7/stock', '/productos/llegada', '/animales', '/animales/nuevo', '/animales/5/editar'])(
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
    writeDraft({ customerId: '', concept: 'Fiesta', items: [{ productId: '7', kg: '2', unitPrice: '175.00', pieces: '' }] })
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
    expect(readDraft()).toEqual({ customerId: '1', concept: 'Fiesta', items: [{ productId: '7', kg: '2', unitPrice: '175.00', pieces: '' }] })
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

describe('productos por pieza', () => {
  const withPiece = (piece = productPiece): Record<string, [number, unknown]> => ({ ...baseRoutes, 'GET /products': [200, [productA, piece]] })
  const legacy = { ...productPiece, stockKg: '3.000' }

  it('la lista muestra "stock N pz" en productos por pieza y "stock X kg" en los demás', async () => {
    mode.set('pc')
    stubApi(withPiece())
    renderApp(<App />, '/productos')
    expect((await screen.findByText('Pezcuezo')).closest('li')!.textContent).toContain('stock 4 pz')
    expect(screen.getByText('Bistec').closest('li')!.textContent).toContain('stock 25.000 kg')
    expect(screen.queryByText(/de órdenes anteriores/)).toBeNull() // stockKg 0: no hay resto que mostrar
  })

  it('con kg congelados de órdenes anteriores (stockKg ≠ 0) lo muestra, también en Móvil y sin controles de edición', async () => {
    mode.set('movil')
    stubApi(withPiece(legacy))
    const { container } = renderApp(<App />, '/productos')
    expect((await screen.findByText('Pezcuezo')).closest('li')!.textContent).toContain('stock 4 pz + 3.000 kg de órdenes anteriores')
    expect(editControls(container)).toEqual([])
    cleanup()
    stubApi(withPiece({ ...productPiece, stockKg: '-2.000' }))
    renderApp(<App />, '/productos')
    expect((await screen.findByText('Pezcuezo')).closest('li')!.textContent).toContain('stock 4 pz - 2.000 kg de órdenes anteriores')
  })

  describe('formulario de producto', () => {
    const fill = async () => {
      fireEvent.change(await screen.findByLabelText('Nombre'), { target: { value: 'Pezcuezo' } })
      fireEvent.change(screen.getByLabelText('Categoría'), { target: { value: 'RES_CARNE' } })
      fireEvent.change(screen.getByLabelText('Precio por kg'), { target: { value: '120' } })
    }

    it('"Se cuenta por pieza" es una casilla con etiqueta, apagada por defecto, y manda countsPieces boolean al crear', async () => {
      mode.set('pc')
      const fetchMock = stubApi({ ...baseRoutes, 'POST /products': [201, productPiece] })
      renderApp(<App />, '/productos/nuevo')
      await fill()
      const box = screen.getByLabelText('Se cuenta por pieza') as HTMLInputElement
      expect([box.type, box.checked, box.required]).toEqual(['checkbox', false, false])
      fireEvent.click(screen.getByRole('button', { name: 'Guardar producto' }))
      await waitFor(() => expect(bodyOf(fetchMock, 'POST', '/products').countsPieces).toBe(false))
      cleanup()

      const second = stubApi({ ...baseRoutes, 'POST /products': [201, productPiece] })
      renderApp(<App />, '/productos/nuevo')
      await fill()
      fireEvent.click(screen.getByLabelText('Se cuenta por pieza'))
      fireEvent.click(screen.getByRole('button', { name: 'Guardar producto' }))
      await waitFor(() => expect(bodyOf(second, 'POST', '/products')).toEqual({ name: 'Pezcuezo', category: 'RES_CARNE', price: '120', countsPieces: true }))
    })

    it('al editar parte del valor del producto y manda el nuevo valor en el PATCH', async () => {
      mode.set('pc')
      const fetchMock = stubApi({ ...withPiece(), 'PATCH /products/9': [200, productPiece] })
      renderApp(<App />, '/productos/9/editar')
      const box = (await screen.findByLabelText('Se cuenta por pieza')) as HTMLInputElement
      expect(box.checked).toBe(true)
      fireEvent.click(box)
      fireEvent.click(screen.getByRole('button', { name: 'Guardar producto' }))
      await waitFor(() => expect(bodyOf(fetchMock, 'PATCH', '/products/9').countsPieces).toBe(false))
    })

    it.each([
      ['MODO_CON_STOCK', 'Ajusta el stock a 0 antes de cambiar el modo'],
      ['PRODUCTO_EN_ANIMAL', 'No se puede dejar de contar por pieza: el producto es pieza de un animal'],
    ])('%s: muestra el mensaje del servidor y no navega', async (code, message) => {
      mode.set('pc')
      stubApi({ ...withPiece(), 'PATCH /products/9': [409, { code, message }] })
      renderApp(<App />, '/productos/9/editar')
      fireEvent.click(await screen.findByLabelText('Se cuenta por pieza'))
      fireEvent.click(screen.getByRole('button', { name: 'Guardar producto' }))
      expect((await screen.findByRole('alert')).textContent).toBe(message)
      expect(screen.getByRole('heading', { name: 'Editar producto' })).toBeTruthy()
    })
  })

  describe('ajustar stock', () => {
    it('por pieza: campo "Cambio en piezas" (entero), sin campo de kg, y manda deltaPieces como número', async () => {
      mode.set('pc')
      const fetchMock = stubApi({ ...withPiece(), 'POST /products/9/stock-adjust': [200, productPiece] })
      renderApp(<App />, '/productos/9/stock')
      fireEvent.change(await screen.findByLabelText('Cambio en piezas (negativo para restar)'), { target: { value: '-2' } })
      expect(screen.queryByLabelText(/Cambio en kg/)).toBeNull()
      expect(screen.getByText(/Stock actual: 4 pz/)).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Dejar los kg en 0' })).toBeNull() // sin kg de órdenes anteriores
      fireEvent.change(screen.getByLabelText('Nota (opcional)'), { target: { value: ' llegó ' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar ajuste' }))
      await waitFor(() => expect(bodyOf(fetchMock, 'POST', '/products/9/stock-adjust')).toEqual({ deltaPieces: -2, note: 'llegó' }))
    })

    it('el cambio en piezas solo acepta enteros distintos de 0 de hasta 9 dígitos (el servidor rechaza lo que desborda el Int32)', async () => {
      mode.set('pc')
      stubApi(withPiece())
      renderApp(<App />, '/productos/9/stock')
      const field = (await screen.findByLabelText('Cambio en piezas (negativo para restar)')) as HTMLInputElement
      expect(field.title).toBe('Un número entero distinto de 0, de hasta 9 dígitos')
      const valid = (v: string) => {
        fireEvent.change(field, { target: { value: v } })
        return field.validity.valid
      }
      expect(['5', '-5', '999999999', '-999999999'].map(valid)).toEqual([true, true, true, true])
      expect(['0', '1000000000', '-1000000000', '1.5', '+3', 'abc'].map(valid)).toEqual([false, false, false, false, false, false])
    })

    it.each([
      ['3.000', '-3.000'],
      ['-2.500', '2.500'],
    ])('por pieza con %s kg de órdenes anteriores: lo muestra y "Dejar los kg en 0" manda deltaKg %s', async (stockKg, deltaKg) => {
      mode.set('pc')
      const fetchMock = stubApi({ ...withPiece({ ...productPiece, stockKg }), 'POST /products/9/stock-adjust': [200, productPiece] })
      renderApp(<App />, '/productos/9/stock')
      expect(await screen.findByText(/de órdenes anteriores/)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Dejar los kg en 0' }))
      await waitFor(() => expect(bodyOf(fetchMock, 'POST', '/products/9/stock-adjust')).toEqual({ deltaKg }))
    })

    it('por kg sigue igual: sin campo de piezas ni botón de kg en 0', async () => {
      mode.set('pc')
      stubApi(withPiece())
      renderApp(<App />, '/productos/7/stock')
      await screen.findByLabelText('Cambio en kg (negativo para restar)')
      expect(screen.queryByLabelText(/piezas/)).toBeNull()
      expect(screen.queryByRole('button', { name: 'Dejar los kg en 0' })).toBeNull()
    })
  })
})
