import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { token } from '../auth/session'
import { dayStartIso, todayYmd } from '../lib/dates'
import { baseRoutes, orderA, orderPiece } from '../test/fixtures'
import { editControls, renderApp, stubApi } from '../test/utils'

beforeEach(() => token.set('t'))
afterEach(() => {
  vi.useRealTimers()
})

const calls = (fetchMock: ReturnType<typeof stubApi>, method: string, url: string) =>
  fetchMock.mock.calls.filter(([u, i]) => u === `/api${url}` && (i as RequestInit | undefined)?.method === method)
const bodyOf = (fetchMock: ReturnType<typeof stubApi>, method: string, url: string) => {
  const init = calls(fetchMock, method, url)[0]?.[1] as RequestInit | undefined
  return JSON.parse(String(init?.body))
}

/** Cada "Anular" lleva el monto en su nombre accesible para distinguir abonos (el vigente de orderA es de $100.00). */
const anular = { name: 'Anular abono de $100.00' }
const fillPayment = (amount: string) => fireEvent.change(screen.getByLabelText('Monto'), { target: { value: amount } })
/** Deja colgada la petición POST a `url`: la mutación queda en curso (pending). */
const hang = (fetchMock: ReturnType<typeof stubApi>, url: string) => {
  const original = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation((u, init) => (u === `/api${url}` && init?.method === 'POST' ? new Promise<Response>(() => {}) : original(u, init)))
}
const renderDetail = (routes = baseRoutes) => {
  const fetchMock = stubApi(routes)
  renderApp(<App />, '/ordenes/3')
  return fetchMock
}

describe('OrderDetailPage: abonos', () => {
  it('muestra abonado, pendiente y los abonos; el anulado va tachado con su motivo', async () => {
    renderDetail()
    expect(await screen.findByRole('heading', { name: 'Abonos' })).toBeTruthy()
    const totals = screen.getByText('Abonado').closest('li')!
    expect(within(totals).getByText('$100.00')).toBeTruthy()
    expect(within(screen.getByText('Pendiente').closest('li')!).getByText('$260.00')).toBeTruthy()
    const live = screen.getByText(/Efectivo/).closest('li')!
    expect(live.textContent).toContain('12 nov 2026')
    expect(within(live).getByText('$100.00').closest('s')).toBeNull()
    expect(screen.getByText('$50.00').closest('s')).not.toBeNull()
    expect(screen.getByText('Anulado: Error de captura')).toBeTruthy()
  })

  it('sin abonos lo dice', async () => {
    renderDetail({ ...baseRoutes, 'GET /orders/3': [200, { ...orderA, paid: '0.00', pending: '360.00', payments: [] }] })
    expect(await screen.findByText('Sin abonos.')).toBeTruthy()
  })

  it('registrar abono: monto, fecha (hoy, máximo hoy) y nota; manda POST con el inicio del día CDMX y limpia el formulario', async () => {
    const today = todayYmd(new Date())
    const fetchMock = renderDetail({ ...baseRoutes, 'POST /orders/3/payments': [201, { ...orderA, paid: '150.00', pending: '210.00' }] })
    const date = (await screen.findByLabelText('Fecha')) as HTMLInputElement
    expect(date.type).toBe('date')
    expect(date.value).toBe(today)
    expect(date.max).toBe(today)
    fillPayment(' 50.00 ')
    fireEvent.change(screen.getByLabelText('Nota (opcional)'), { target: { value: ' Transferencia ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar abono' }))
    await waitFor(() => expect(calls(fetchMock, 'POST', '/orders/3/payments')).toHaveLength(1))
    expect(bodyOf(fetchMock, 'POST', '/orders/3/payments')).toEqual({ amount: '50.00', paidAt: dayStartIso(today), note: 'Transferencia' })
    await waitFor(() => expect((screen.getByLabelText('Monto') as HTMLInputElement).value).toBe(''))
  })

  it('la nota es opcional: sin ella no se manda', async () => {
    const fetchMock = renderDetail({ ...baseRoutes, 'POST /orders/3/payments': [201, orderA] })
    await screen.findByLabelText('Monto')
    fillPayment('10')
    fireEvent.click(screen.getByRole('button', { name: 'Registrar abono' }))
    await waitFor(() => expect(calls(fetchMock, 'POST', '/orders/3/payments')).toHaveLength(1))
    expect(bodyOf(fetchMock, 'POST', '/orders/3/payments')).toEqual({ amount: '10', paidAt: dayStartIso(todayYmd(new Date())) })
  })

  it('abono mayor al pendiente: muestra el aviso del servidor y conserva lo escrito', async () => {
    const message = 'El abono ($500.00) es mayor al pendiente de la orden ($260.00)'
    renderDetail({
      ...baseRoutes,
      'POST /orders/3/payments': [409, { code: 'ABONO_EXCEDE_PENDIENTE', message, details: { pending: '260.00' } }],
    })
    await screen.findByLabelText('Monto')
    fillPayment('500')
    fireEvent.click(screen.getByRole('button', { name: 'Registrar abono' }))
    expect((await screen.findByRole('alert')).textContent).toBe(message)
    expect((screen.getByLabelText('Monto') as HTMLInputElement).value).toBe('500')
  })

  it('"Registrar abono" queda deshabilitado mientras se envía (sin doble envío)', async () => {
    const fetchMock = renderDetail()
    hang(fetchMock, '/orders/3/payments')
    await screen.findByLabelText('Monto')
    fillPayment('10')
    const button = screen.getByRole('button', { name: 'Registrar abono' }) as HTMLButtonElement
    expect(button.disabled).toBe(false)
    fireEvent.click(button)
    await waitFor(() => expect(button.disabled).toBe(true))
    expect(calls(fetchMock, 'POST', '/orders/3/payments')).toHaveLength(1)
  })

  it('"Sí, anular" queda deshabilitado mientras se envía', async () => {
    const fetchMock = renderDetail()
    hang(fetchMock, '/orders/3/payments/21/void')
    fireEvent.click(await screen.findByRole('button', anular))
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'Duplicado' } })
    const button = screen.getByRole('button', { name: 'Sí, anular' }) as HTMLButtonElement
    expect(button.disabled).toBe(false)
    fireEvent.click(button)
    await waitFor(() => expect(button.disabled).toBe(true))
    expect(calls(fetchMock, 'POST', '/orders/3/payments/21/void')).toHaveLength(1)
  })

  it('la fecha por defecto sigue a "hoy" si la pantalla queda abierta pasada la medianoche CDMX', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-18T18:00:00Z')) // 12:00 CDMX
    renderDetail()
    const date = (await screen.findByLabelText('Fecha')) as HTMLInputElement
    expect([date.value, date.max]).toEqual(['2026-11-18', '2026-11-18'])
    vi.setSystemTime(new Date('2026-11-19T18:00:00Z')) // al día siguiente
    fireEvent.change(screen.getByLabelText('Nota (opcional)'), { target: { value: 'x' } }) // provoca un render
    expect([date.value, date.max]).toEqual(['2026-11-19', '2026-11-19'])
  })

  it('una fecha ya elegida no se pisa al cambiar el día; solo el máximo avanza', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-18T18:00:00Z'))
    renderDetail()
    const date = (await screen.findByLabelText('Fecha')) as HTMLInputElement
    fireEvent.change(date, { target: { value: '2026-11-10' } })
    vi.setSystemTime(new Date('2026-11-19T18:00:00Z'))
    fireEvent.change(screen.getByLabelText('Nota (opcional)'), { target: { value: 'x' } })
    expect([date.value, date.max]).toEqual(['2026-11-10', '2026-11-19'])
  })

  it('anular pide el motivo en línea antes de mandar nada, y manda POST .../void', async () => {
    const fetchMock = renderDetail({ ...baseRoutes, 'POST /orders/3/payments/21/void': [200, orderA] })
    fireEvent.click(await screen.findByRole('button', anular))
    expect(calls(fetchMock, 'POST', '/orders/3/payments/21/void')).toHaveLength(0)
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: ' Se cobró de más ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sí, anular' }))
    await waitFor(() => expect(calls(fetchMock, 'POST', '/orders/3/payments/21/void')).toHaveLength(1))
    expect(bodyOf(fetchMock, 'POST', '/orders/3/payments/21/void')).toEqual({ reason: 'Se cobró de más' })
  })

  it('anular sin motivo no manda nada; "No" cierra la confirmación', async () => {
    const fetchMock = renderDetail({ ...baseRoutes, 'POST /orders/3/payments/21/void': [200, orderA] })
    fireEvent.click(await screen.findByRole('button', anular))
    fireEvent.click(screen.getByRole('button', { name: 'Sí, anular' }))
    expect(calls(fetchMock, 'POST', '/orders/3/payments/21/void')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'No' }))
    expect(screen.queryByLabelText('Motivo')).toBeNull()
    expect(screen.getByRole('button', anular)).toBeTruthy()
  })

  it('el abono anulado no ofrece anular de nuevo (solo el vigente)', async () => {
    renderDetail()
    expect(await screen.findAllByRole('button', { name: /^Anular/ })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Anular abono de $50.00' })).toBeNull()
  })

  it('orden saldada: no ofrece registrar abono, pero sí anular uno', async () => {
    renderDetail({ ...baseRoutes, 'GET /orders/3': [200, { ...orderA, paid: '360.00', pending: '0.00' }] })
    await screen.findByRole('heading', { name: 'Abonos' })
    expect(screen.queryByRole('button', { name: 'Registrar abono' })).toBeNull()
    expect(screen.queryByLabelText('Monto')).toBeNull()
    expect(screen.getByRole('button', anular)).toBeTruthy()
  })

  it('orden cancelada: se ven los abonos, sin registrar ni anular', async () => {
    renderDetail({ ...baseRoutes, 'GET /orders/3': [200, { ...orderA, status: 'CANCELADA', paid: '0.00', pending: '0.00' }] })
    expect(await screen.findByText('Anulado: Error de captura')).toBeTruthy()
    expect(editControls(document.body)).toEqual([])
    expect(screen.queryByLabelText('Monto')).toBeNull()
  })

  it('cancelar con abonos avisa el monto abonado y que se anularán', async () => {
    renderDetail()
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar orden' }))
    expect(screen.getByText('Tiene $100.00 en abonos; se anularán. ¿Cancelar?')).toBeTruthy()
  })

  it('cancelar sin abonos: aviso de siempre', async () => {
    renderDetail({ ...baseRoutes, 'GET /orders/3': [200, { ...orderA, paid: '0.00', pending: '360.00', payments: [] }] })
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar orden' }))
    expect(screen.getByText('¿Cancelar la orden? Se devuelve el stock.')).toBeTruthy()
  })

})

describe('OrderDetailPage: productos por pieza', () => {
  it('línea por pieza: "1 pz · 20.000 kg × $120.00" con su importe; la de kg queda como siempre', async () => {
    renderDetail({ ...baseRoutes, 'GET /orders/3': [200, orderPiece] })
    expect(await screen.findByText('1 pz · 20.000 kg × $120.00')).toBeTruthy()
    expect(screen.getByText('$2,400.00')).toBeTruthy()
    expect(screen.getByText('2.000 kg × $180.00')).toBeTruthy()
    expect(screen.queryByText(/pz · 2\.000/)).toBeNull()
  })

})

describe('OrderDetailPage: ir a registrar abono', () => {
  const jump = { name: 'Ir a registrar abono' }
  const narrow = window.matchMedia
  afterEach(() => void (window.matchMedia = narrow))

  it('en pantalla angosta hay un botón arriba que lleva al campo Monto', async () => {
    renderDetail()
    const button = await screen.findByRole('button', jump)
    expect(button.textContent).toBe('Registrar abono')
    expect(button.compareDocumentPosition(screen.getByRole('heading', { name: 'Abonos' }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    fireEvent.click(button)
    expect(document.activeElement).toBe(screen.getByLabelText('Monto'))
  })

  it('junto al formulario repite el pendiente, que tras el salto queda fuera de la vista', async () => {
    renderDetail()
    const form = (await screen.findByLabelText('Monto')).closest('form')!
    expect(form.previousElementSibling?.textContent).toBe('Pendiente $260.00')
  })

  it.each([
    ['sin saldo pendiente', { ...orderA, paid: '360.00', pending: '0.00' }],
    ['cancelada', { ...orderA, status: 'CANCELADA' as const }],
  ])('orden %s: no se ofrece', async (_name, order) => {
    renderDetail({ ...baseRoutes, 'GET /orders/3': [200, order] })
    await screen.findByText('Fiesta')
    expect(screen.queryByRole('button', jump)).toBeNull()
  })

  it('en la PC no se agrega', async () => {
    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    renderDetail()
    const form = (await screen.findByLabelText('Monto')).closest('form')!
    expect(screen.queryByRole('button', jump)).toBeNull()
    expect(form.previousElementSibling?.textContent).not.toContain('Pendiente')
  })
})
