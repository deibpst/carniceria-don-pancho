import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import { dayStartIso, todayYmd } from '../lib/dates'
import { readDraft } from '../lib/orderDraft'
import { baseRoutes, orderA, orderPiece, productA, productB, productPiece } from '../test/fixtures'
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

  it('repite completos el cliente y el producto elegidos: en pantalla angosta el selector los corta', async () => {
    stubApi(baseRoutes)
    const { container } = renderNew()
    await screen.findByLabelText('Cliente')
    const shown = () => [...container.querySelectorAll('p')].map((p) => p.textContent)
    expect(shown()).toEqual([])
    await fillLine()
    expect(shown()).toEqual(['Ana Pérez', 'Bistec'])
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

  describe('fecha de la orden', () => {
    const dateField = () => screen.getByLabelText('Fecha') as HTMLInputElement
    const renderEditA = () => {
      const fetchMock = stubApi({ ...baseRoutes, 'PUT /orders/3': [200, orderA] })
      renderApp(
        <Routes>
          <Route path="/ordenes/:id/editar" element={<OrderFormPage />} />
          <Route path="/ordenes/:id" element={<p>detalle</p>} />
        </Routes>,
        '/ordenes/3/editar',
      )
      return fetchMock
    }

    it('orden nueva: la fecha es hoy y no puede ser futura', async () => {
      stubApi(baseRoutes)
      renderNew()
      await screen.findByLabelText('Concepto')
      const today = todayYmd(new Date())
      expect(dateField().type).toBe('date')
      expect(dateField().required).toBe(true)
      expect([dateField().value, dateField().max]).toEqual([today, today])
    })

    it('fecha elegida: manda el inicio de ese día CDMX y el borrador la conserva', async () => {
      const fetchMock = stubApi({ ...baseRoutes, 'POST /orders': [201, orderA] })
      const first = renderNew()
      await fillLine()
      await waitFor(() => expect((screen.getByLabelText('Precio por kg') as HTMLInputElement).value).toBe('175.00'))
      fireEvent.change(dateField(), { target: { value: '2026-11-06' } })
      expect(readDraft()?.date).toBe('2026-11-06')
      first.unmount()
      renderNew()
      await screen.findByLabelText('Concepto')
      expect(dateField().value).toBe('2026-11-06') // restaurada del borrador
      fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      expect(await screen.findByText('detalle')).toBeTruthy()
      expect(bodyOf(fetchMock, '/orders').date).toBe(dayStartIso('2026-11-06'))
    })

    it('editar: aparece la fecha de la orden; sin cambiarla no se manda (conserva su hora)', async () => {
      const fetchMock = renderEditA()
      await screen.findByLabelText('Concepto')
      expect(dateField().value).toBe('2026-11-10') // orderA: 10-nov-2026 12:00 CDMX
      fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      expect(await screen.findByText('detalle')).toBeTruthy()
      expect(bodyOf(fetchMock, '/orders/3')).not.toHaveProperty('date')
    })

    it('editar: al cambiar la fecha se manda el inicio del nuevo día', async () => {
      const fetchMock = renderEditA()
      await screen.findByLabelText('Concepto')
      fireEvent.change(dateField(), { target: { value: '2026-11-05' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      expect(await screen.findByText('detalle')).toBeTruthy()
      expect(bodyOf(fetchMock, '/orders/3').date).toBe(dayStartIso('2026-11-05'))
    })

    it('fecha futura rechazada por el servidor: muestra el aviso y no navega', async () => {
      const message = 'La fecha de la orden no puede ser futura'
      stubApi({ ...baseRoutes, 'POST /orders': [400, { code: 'VALIDACION', message }] })
      renderNew()
      await fillLine()
      fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      expect((await screen.findByRole('alert')).textContent).toBe(message)
      expect(screen.queryByText('detalle')).toBeNull()
    })
  })

  describe('productos por pieza', () => {
    const routes = { ...baseRoutes, 'GET /products': [200, [productA, productB, productPiece]] as [number, unknown], 'GET /products/9/last-price': [200, null] as [number, unknown] }
    const renderEdit = (order = orderPiece) => {
      const fetchMock = stubApi({ ...routes, 'GET /orders/4': [200, order], 'PUT /orders/4': [200, order] })
      renderApp(
        <Routes>
          <Route path="/ordenes/:id/editar" element={<OrderFormPage />} />
          <Route path="/ordenes/:id" element={<p>detalle</p>} />
        </Routes>,
        '/ordenes/4/editar',
      )
      return fetchMock
    }
    const piecesField = () => screen.getByLabelText('Cantidad (piezas)') as HTMLInputElement
    const pickPieceProduct = async () => {
      fireEvent.change(await screen.findByLabelText('Producto'), { target: { value: '9' } })
      await waitFor(() => expect((screen.getByLabelText('Precio por kg') as HTMLInputElement).value).toBe('120.00'))
    }

    it('solo aparece para productos por pieza: requerido, numérico y antes de Kg; los de kg no lo muestran', async () => {
      stubApi(routes)
      renderNew()
      fireEvent.change(await screen.findByLabelText('Producto'), { target: { value: '7' } })
      expect(screen.queryByLabelText('Cantidad (piezas)')).toBeNull()
      await pickPieceProduct()
      const pieces = piecesField()
      expect([pieces.required, pieces.inputMode]).toEqual([true, 'numeric'])
      expect(pieces.compareDocumentPosition(screen.getByLabelText('Kg')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      fireEvent.change(screen.getByLabelText('Producto'), { target: { value: '8' } }) // vuelve a un producto por kg
      expect(screen.queryByLabelText('Cantidad (piezas)')).toBeNull()
    })

    it('manda `pieces` como número solo en las líneas por pieza; las de kg no llevan el campo', async () => {
      const fetchMock = stubApi({ ...routes, 'POST /orders': [201, orderPiece] })
      renderNew()
      await fillLine() // línea 1: Bistec por kg
      await waitFor(() => expect((screen.getByLabelText('Precio por kg') as HTMLInputElement).value).toBe('175.00'))
      fireEvent.click(screen.getByRole('button', { name: 'Otra línea' }))
      fireEvent.change(screen.getAllByLabelText('Producto')[1], { target: { value: '9' } })
      await waitFor(() => expect((screen.getAllByLabelText('Precio por kg')[1] as HTMLInputElement).value).toBe('120.00'))
      fireEvent.change(piecesField(), { target: { value: '1' } })
      fireEvent.change(screen.getAllByLabelText('Kg')[1], { target: { value: '20' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      expect(await screen.findByText('detalle')).toBeTruthy()
      expect(bodyOf(fetchMock, '/orders').items).toEqual([
        { productId: 7, kg: '2', unitPrice: '175.00' },
        { productId: 9, kg: '20', unitPrice: '120.00', pieces: 1 },
      ])
    })

    it('cambiar el producto de la línea limpia las piezas (no viajan a un producto por kg) y el borrador las guarda', async () => {
      const fetchMock = stubApi({ ...routes, 'POST /orders': [201, orderA] })
      renderNew()
      await fillLine()
      await pickPieceProduct()
      fireEvent.change(piecesField(), { target: { value: '3' } })
      expect(readDraft()?.items[0]?.pieces).toBe('3')
      fireEvent.change(screen.getByLabelText('Producto'), { target: { value: '7' } })
      await waitFor(() => expect(readDraft()?.items[0]?.pieces).toBe(''))
      fireEvent.change(screen.getByLabelText('Kg'), { target: { value: '2' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      expect(await screen.findByText('detalle')).toBeTruthy()
      expect(bodyOf(fetchMock, '/orders').items[0]).not.toHaveProperty('pieces')
    })

    it('STOCK_INSUFICIENTE por unidad: dice "pz" para piezas y "kg" para kg, aun del mismo producto', async () => {
      stubApi({
        ...routes,
        'POST /orders': [409, { code: 'STOCK_INSUFICIENTE', message: 'Stock insuficiente', details: [
          { productId: 9, unit: 'kg', requested: '5.000', available: '0.000' },
          { productId: 9, unit: 'pieza', requested: '3', available: '2' },
        ] }],
      })
      renderNew()
      await fillLine()
      fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      const alert = await screen.findByRole('alert')
      expect(within(alert).getByText('Pezcuezo: se necesitan 3 pz y hay 2 pz')).toBeTruthy()
      expect(within(alert).getByText('Pezcuezo: se necesitan 5.000 kg y hay 0.000 kg')).toBeTruthy()
    })

    it('editar una línea por pieza: carga las piezas y las conserva en el PUT', async () => {
      const fetchMock = renderEdit()
      await screen.findByLabelText('Concepto')
      expect(piecesField().value).toBe('1') // solo la línea de Pezcuezo lo muestra
      expect(screen.getAllByLabelText('Kg')).toHaveLength(2)
      fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      expect(await screen.findByText('detalle')).toBeTruthy()
      expect(bodyOf(fetchMock, '/orders/4').items).toEqual([
        { productId: 7, kg: '2.000', unitPrice: '180.00' },
        { productId: 9, kg: '20.000', unitPrice: '120.00', pieces: 1 },
      ])
    })

    it('línea heredada en kg de un producto que hoy es por pieza: piezas opcionales con pista, y el PUT no manda `pieces`', async () => {
      const legacyOrder = { ...orderPiece, items: [{ ...orderPiece.items[1], pieces: null }] }
      const fetchMock = renderEdit(legacyOrder)
      await screen.findByLabelText('Concepto')
      expect(piecesField().required).toBe(false)
      const hint = screen.getByText('Línea anterior en kg: déjala vacía para conservarla')
      expect(piecesField().getAttribute('aria-describedby')).toBe(hint.id)
      fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      expect(await screen.findByText('detalle')).toBeTruthy()
      expect(bodyOf(fetchMock, '/orders/4').items).toEqual([{ productId: 9, kg: '20.000', unitPrice: '120.00' }])
    })

    it('al editar, una línea NUEVA de un producto por pieza sigue exigiendo piezas (no hay hint)', async () => {
      renderEdit({ ...orderPiece, items: [orderPiece.items[0]] }) // la orden solo tenía Bistec
      await screen.findByLabelText('Concepto')
      fireEvent.click(screen.getByRole('button', { name: 'Otra línea' }))
      fireEvent.change(screen.getAllByLabelText('Producto')[1], { target: { value: '9' } })
      expect(piecesField().required).toBe(true)
      expect(screen.queryByText(/déjala vacía/)).toBeNull()
    })

    it('con una línea heredada del MISMO producto, solo esa es opcional: la línea nueva que se agrega exige piezas', async () => {
      const legacyOrder = { ...orderPiece, items: [{ ...orderPiece.items[1], pieces: null }] }
      const fetchMock = renderEdit(legacyOrder)
      await screen.findByLabelText('Concepto')
      fireEvent.click(screen.getByRole('button', { name: 'Otra línea' }))
      fireEvent.change(screen.getAllByLabelText('Producto')[1], { target: { value: '9' } })
      await waitFor(() => expect(screen.getAllByLabelText('Cantidad (piezas)')).toHaveLength(2))
      const [first, second] = screen.getAllByLabelText('Cantidad (piezas)') as HTMLInputElement[]
      expect([first.required, second.required]).toEqual([false, true])
      expect(screen.getAllByText('Línea anterior en kg: déjala vacía para conservarla')).toHaveLength(1)
      fireEvent.change(second, { target: { value: '2' } })
      fireEvent.change(screen.getAllByLabelText('Kg')[1], { target: { value: '30' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      expect(await screen.findByText('detalle')).toBeTruthy()
      // `legacy` es de la pantalla: no viaja a la API
      expect(bodyOf(fetchMock, '/orders/4').items).toEqual([
        { productId: 9, kg: '20.000', unitPrice: '120.00' },
        { productId: 9, kg: '30', unitPrice: '120.00', pieces: 2 },
      ])
    })

    it('cambiar el producto de la línea heredada la deja de tratar como heredada, aunque se vuelva a elegir el mismo', async () => {
      renderEdit({ ...orderPiece, items: [{ ...orderPiece.items[1], pieces: null }] })
      await screen.findByLabelText('Concepto')
      expect(piecesField().required).toBe(false)
      fireEvent.change(screen.getByLabelText('Producto'), { target: { value: '8' } })
      expect(screen.queryByLabelText('Cantidad (piezas)')).toBeNull()
      fireEvent.change(screen.getByLabelText('Producto'), { target: { value: '9' } })
      expect(piecesField().required).toBe(true)
      expect(screen.queryByText(/déjala vacía/)).toBeNull()
    })

    it('solo acepta de 1 a 100000 piezas (el tope del contrato) con un mensaje claro', async () => {
      stubApi(routes)
      renderNew()
      await pickPieceProduct()
      const pieces = piecesField()
      expect(pieces.title).toBe('Un número entero de 1 a 100000')
      const valid = (v: string) => {
        fireEvent.change(pieces, { target: { value: v } })
        return pieces.validity.valid
      }
      expect(['1', '12', '99999', '100000'].map(valid)).toEqual([true, true, true, true])
      expect(['0', '100001', '999999', '1.5', '-1', '01'].map(valid)).toEqual([false, false, false, false, false, false])
    })

  })

  describe('doble clic', () => {
    it('en "Guardar de todos modos" manda una sola petición con confirmOverstock (no crea órdenes duplicadas)', async () => {
      const fetchMock = stubApi({
        ...baseRoutes,
        'POST /orders': [409, { code: 'STOCK_INSUFICIENTE', message: 'Stock insuficiente', details: [{ productId: 7, unit: 'kg', requested: '30.000', available: '25.000' }] }],
      })
      const original = fetchMock.getMockImplementation()!
      let posts = 0
      let hangFrom = 1
      fetchMock.mockImplementation((url, init) =>
        url === '/api/orders' && init?.method === 'POST' && ++posts >= hangFrom ? new Promise<Response>(() => {}) : original(url, init),
      )
      renderNew()
      await fillLine()
      hangFrom = 2 // la 1.ª responde 409; las siguientes se quedan colgadas (guardando)
      const save = screen.getByRole('button', { name: 'Guardar orden' })
      fireEvent.click(save)
      const again = await screen.findByRole('button', { name: 'Guardar de todos modos' })
      fireEvent.click(again)
      fireEvent.click(again) // segundo clic antes de que la pantalla pinte "guardando"
      await new Promise((r) => setTimeout(r, 20))
      expect(posts).toBe(2) // 409 + una sola con confirmOverstock
    })

    it('si se edita algo mientras guarda, se puede volver a guardar (el guardado descartado no deja el botón trabado)', async () => {
      const fetchMock = stubApi({ ...baseRoutes, 'POST /orders': [201, orderA] })
      const original = fetchMock.getMockImplementation()!
      let posts = 0
      fetchMock.mockImplementation((url, init) =>
        url === '/api/orders' && init?.method === 'POST' ? (++posts, new Promise<Response>(() => {})) : original(url, init),
      )
      renderNew()
      await fillLine()
      fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      fireEvent.change(screen.getByLabelText('Concepto'), { target: { value: 'Fiesta 2' } })
      fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }))
      await waitFor(() => expect(posts).toBe(2))
    })

    it('un doble clic en "Guardar orden" manda una sola petición', async () => {
      const fetchMock = stubApi({ ...baseRoutes, 'POST /orders': [201, orderA] })
      const original = fetchMock.getMockImplementation()!
      let posts = 0
      fetchMock.mockImplementation((url, init) =>
        url === '/api/orders' && init?.method === 'POST' ? (++posts, new Promise<Response>(() => {})) : original(url, init),
      )
      renderNew()
      await fillLine()
      const save = screen.getByRole('button', { name: 'Guardar orden' })
      fireEvent.click(save)
      fireEvent.click(save)
      await new Promise((r) => setTimeout(r, 20))
      expect(posts).toBe(1)
    })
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
