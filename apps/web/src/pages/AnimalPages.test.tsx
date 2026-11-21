import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { mode, token } from '../auth/session'
import { baseRoutes, becerro, cuartoDelantero, pezcuezo, productA } from '../test/fixtures'
import { renderApp, stubApi } from '../test/utils'

const bodyOf = (fetchMock: ReturnType<typeof stubApi>, method: string, url: string) => {
  const call = fetchMock.mock.calls.find(([u, i]) => u === `/api${url}` && (i as RequestInit | undefined)?.method === method)
  return JSON.parse(String((call?.[1] as RequestInit | undefined)?.body))
}
const called = (fetchMock: ReturnType<typeof stubApi>, url: string) => fetchMock.mock.calls.some(([u]) => u === `/api${url}`)

beforeEach(() => {
  token.set('t')
  mode.set('pc')
})
afterEach(() => mode.set(null))

/** Productos con dos por pieza (los únicos que el formulario de animales ofrece) y uno por kg. */
const withPieceProducts: Record<string, [number, unknown]> = {
  ...baseRoutes,
  'GET /products': [200, [productA, pezcuezo, cuartoDelantero]],
}
const apiError = (message: string): [number, unknown] => [400, { code: 'VALIDACION', message }]

describe('Registrar llegada', () => {
  it('muestra la vista previa quantity × cantidad y manda POST /animals/:id/arrivals con count y nota; vuelve a productos', async () => {
    const fetchMock = stubApi({ ...baseRoutes, 'POST /animals/5/arrivals': [200, [pezcuezo, cuartoDelantero]] })
    renderApp(<App />, '/productos/llegada')
    fireEvent.change(await screen.findByLabelText('Animal'), { target: { value: '5' } })
    fireEvent.change(screen.getByLabelText('Cantidad (1 a 100)'), { target: { value: '2' } })
    expect(screen.getByText('+2 Pezcuezo de becerro, +4 Cuarto delantero')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Nota (opcional)'), { target: { value: ' camión 3 ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar llegada' }))
    await waitFor(() => expect(called(fetchMock, '/animals/5/arrivals')).toBe(true))
    expect(bodyOf(fetchMock, 'POST', '/animals/5/arrivals')).toEqual({ count: 2, note: 'camión 3' })
    expect(await screen.findByRole('heading', { name: 'Productos e inventario' })).toBeTruthy()
  })

  it('sin nota no manda `note`; la cantidad inicial es 1', async () => {
    const fetchMock = stubApi({ ...baseRoutes, 'POST /animals/5/arrivals': [200, [pezcuezo, cuartoDelantero]] })
    renderApp(<App />, '/productos/llegada')
    fireEvent.change(await screen.findByLabelText('Animal'), { target: { value: '5' } })
    expect(screen.getByText('+1 Pezcuezo de becerro, +2 Cuarto delantero')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar llegada' }))
    await waitFor(() => expect(called(fetchMock, '/animals/5/arrivals')).toBe(true))
    expect(bodyOf(fetchMock, 'POST', '/animals/5/arrivals')).toEqual({ count: 1 })
  })

  it.each(['0', '101', '1.5'])('cantidad %s: sin vista previa', async (count) => {
    stubApi(baseRoutes)
    const { container } = renderApp(<App />, '/productos/llegada')
    const region = () => container.querySelector('[aria-live="polite"]')
    fireEvent.change(await screen.findByLabelText('Animal'), { target: { value: '5' } })
    expect(region()?.textContent).toContain('+1 Pezcuezo') // con cantidad válida la región anuncia la vista previa
    fireEvent.change(screen.getByLabelText('Cantidad (1 a 100)'), { target: { value: count } })
    expect(screen.queryByText(/^\+\d/)).toBeNull()
    expect(region()?.textContent).toBe('') // la región sigue en el DOM, solo sin texto
  })

  it('la región aria-live existe desde el inicio, aún sin animal elegido', async () => {
    stubApi(baseRoutes)
    const { container } = renderApp(<App />, '/productos/llegada')
    await screen.findByLabelText('Animal')
    expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe('')
  })

  it('un error de la API se muestra y se queda en la pantalla', async () => {
    stubApi({ ...baseRoutes, 'POST /animals/5/arrivals': apiError('El producto "Cuarto delantero" no se cuenta por pieza') })
    renderApp(<App />, '/productos/llegada')
    fireEvent.change(await screen.findByLabelText('Animal'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar llegada' }))
    expect((await screen.findByRole('alert')).textContent).toBe('El producto "Cuarto delantero" no se cuenta por pieza')
    expect(screen.getByRole('heading', { name: 'Registrar llegada' })).toBeTruthy()
  })

  it('sin animales avisa y no ofrece el formulario', async () => {
    stubApi({ ...baseRoutes, 'GET /animals': [200, []] })
    renderApp(<App />, '/productos/llegada')
    expect(await screen.findByText(/Aún no hay animales/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Guardar llegada' })).toBeNull()
  })
})

describe('Animales', () => {
  it('la lista muestra nombre y piezas', async () => {
    stubApi(baseRoutes)
    renderApp(<App />, '/animales')
    expect(await screen.findByText('Becerro')).toBeTruthy()
    expect(screen.getByText('1 Pezcuezo de becerro, 2 Cuarto delantero')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Editar' }).getAttribute('href')).toBe('/animales/5/editar')
  })

  it('lista vacía avisa', async () => {
    stubApi({ ...baseRoutes, 'GET /animals': [200, []] })
    renderApp(<App />, '/animales')
    expect(await screen.findByText('Aún no hay animales.')).toBeTruthy()
  })

  it('nuevo: solo ofrece productos por pieza, no repite producto entre filas y manda POST /animals', async () => {
    const fetchMock = stubApi({ ...withPieceProducts, 'POST /animals': [201, becerro] })
    renderApp(<App />, '/animales/nuevo')
    fireEvent.change(await screen.findByLabelText('Nombre'), { target: { value: 'Becerro' } })
    const options = (i: number) => within(screen.getAllByLabelText('Producto')[i]!).getAllByRole('option').map((o) => o.textContent)
    expect(options(0)).toEqual(['Elige un producto', 'Pezcuezo de becerro', 'Cuarto delantero']) // sin Bistec (por kg)
    fireEvent.change(screen.getAllByLabelText('Producto')[0]!, { target: { value: '9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar pieza' }))
    expect(options(1)).toEqual(['Elige un producto', 'Cuarto delantero']) // Pezcuezo ya está en la fila 1
    fireEvent.change(screen.getAllByLabelText('Producto')[1]!, { target: { value: '10' } })
    fireEvent.change(screen.getAllByLabelText('Cantidad por animal')[1]!, { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar animal' }))
    await waitFor(() => expect(called(fetchMock, '/animals')).toBe(true))
    expect(bodyOf(fetchMock, 'POST', '/animals')).toEqual({
      name: 'Becerro',
      pieces: [{ productId: 9, quantity: 1 }, { productId: 10, quantity: 2 }],
    })
    expect(await screen.findByRole('heading', { name: 'Animales' })).toBeTruthy() // vuelve a la lista
  })

  it('sin productos por pieza explica cómo habilitarlos y no ofrece el formulario', async () => {
    stubApi(baseRoutes)
    renderApp(<App />, '/animales/nuevo')
    expect(await screen.findByText("Marca un producto como 'se cuenta por pieza' para usarlo aquí.")).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ir a productos' }).getAttribute('href')).toBe('/productos')
    expect(screen.queryByRole('button', { name: 'Guardar animal' })).toBeNull()
  })

  it('editar: carga la receta, permite quitar una pieza y manda PUT /animals/:id', async () => {
    const fetchMock = stubApi({ ...withPieceProducts, 'PUT /animals/5': [200, becerro] })
    renderApp(<App />, '/animales/5/editar')
    expect(((await screen.findByLabelText('Nombre')) as HTMLInputElement).value).toBe('Becerro')
    expect(screen.getAllByLabelText('Producto')).toHaveLength(2)
    expect(screen.getAllByLabelText('Cantidad por animal').map((i) => i.getAttribute('max'))).toEqual(['100000', '100000'])
    fireEvent.click(screen.getByRole('button', { name: 'Quitar pieza 1' })) // quita el pezcuezo
    expect(screen.queryByRole('button', { name: /^Quitar pieza/ })).toBeNull() // con una sola pieza no se puede quitar
    fireEvent.click(screen.getByRole('button', { name: 'Guardar animal' }))
    await waitFor(() => expect(called(fetchMock, '/animals/5')).toBe(true))
    expect(bodyOf(fetchMock, 'PUT', '/animals/5')).toEqual({ name: 'Becerro', pieces: [{ productId: 10, quantity: 2 }] })
  })

  it('editar un animal inexistente avisa', async () => {
    stubApi(withPieceProducts)
    renderApp(<App />, '/animales/99/editar')
    expect(await screen.findByText('Animal no encontrado.')).toBeTruthy()
  })

  it('un nombre repetido (400 de la API) se muestra y se queda en el formulario', async () => {
    stubApi({ ...withPieceProducts, 'POST /animals': apiError('Ya existe un animal con ese nombre') })
    renderApp(<App />, '/animales/nuevo')
    fireEvent.change(await screen.findByLabelText('Nombre'), { target: { value: 'Becerro' } })
    fireEvent.change(screen.getByLabelText('Producto'), { target: { value: '9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar animal' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Ya existe un animal con ese nombre')
    expect(screen.getByRole('heading', { name: 'Nuevo animal' })).toBeTruthy()
  })
})

describe('Productos: enlaces a animales y llegadas', () => {
  it('en PC la barra de productos los ofrece', async () => {
    stubApi(baseRoutes)
    renderApp(<App />, '/productos')
    expect((await screen.findByRole('link', { name: 'Animales' })).getAttribute('href')).toBe('/animales')
    expect(screen.getByRole('link', { name: 'Registrar llegada' }).getAttribute('href')).toBe('/productos/llegada')
  })

  it('en Móvil no existen', async () => {
    mode.set('movil')
    stubApi(baseRoutes)
    renderApp(<App />, '/productos')
    await screen.findByText('Bistec')
    expect(screen.queryByRole('link', { name: 'Animales' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Registrar llegada' })).toBeNull()
  })
})

describe('al guardar se invalidan animales y productos', () => {
  /** Como `renderApp`, pero con el QueryClient a la vista: se espía `invalidateQueries` (el conteo de GET no sirve, el staleTime es 0 y al volver a montar siempre se pide). */
  function renderSpying(route: string) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const spy = vi.spyOn(qc, 'invalidateQueries')
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[route]}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    return () => spy.mock.calls.map(([filters]) => filters?.queryKey?.[0])
  }
  const both = ['animals', 'products']

  it('llegada', async () => {
    stubApi({ ...baseRoutes, 'POST /animals/5/arrivals': [200, [pezcuezo, cuartoDelantero]] })
    const invalidated = renderSpying('/productos/llegada')
    fireEvent.change(await screen.findByLabelText('Animal'), { target: { value: '5' } })
    expect(invalidated()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Guardar llegada' }))
    await waitFor(() => expect(invalidated().sort()).toEqual(both))
  })

  it('animal nuevo', async () => {
    stubApi({ ...withPieceProducts, 'POST /animals': [201, becerro] })
    const invalidated = renderSpying('/animales/nuevo')
    fireEvent.change(await screen.findByLabelText('Nombre'), { target: { value: 'Becerro' } })
    fireEvent.change(screen.getByLabelText('Producto'), { target: { value: '9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar animal' }))
    await waitFor(() => expect(invalidated().sort()).toEqual(both))
  })

  it('animal editado', async () => {
    stubApi({ ...withPieceProducts, 'PUT /animals/5': [200, becerro] })
    const invalidated = renderSpying('/animales/5/editar')
    await screen.findByLabelText('Nombre')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar animal' }))
    await waitFor(() => expect(invalidated().sort()).toEqual(both))
  })

  it('un error de la API no invalida nada', async () => {
    stubApi({ ...baseRoutes, 'POST /animals/5/arrivals': apiError('no') })
    const invalidated = renderSpying('/productos/llegada')
    fireEvent.change(await screen.findByLabelText('Animal'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar llegada' }))
    await screen.findByRole('alert')
    expect(invalidated()).toEqual([])
  })
})
