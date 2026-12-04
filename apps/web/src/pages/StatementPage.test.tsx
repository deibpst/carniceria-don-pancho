import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { token } from '../auth/session'
import { dayStartIso, todayYmd } from '../lib/dates'
import { downloadStatementPdf } from '../lib/statementPdf'
import { baseRoutes, paymentA, statementA, statementPiece } from '../test/fixtures'
import { renderApp, stubApi } from '../test/utils'

vi.mock('../lib/statementPdf', () => ({ downloadStatementPdf: vi.fn() }))

beforeEach(() => token.set('t'))
afterEach(() => {
  vi.mocked(downloadStatementPdf).mockReset()
})

const route = '/clientes/1/estado-de-cuenta'

describe('estado de cuenta', () => {
  it('pide el periodo elegido a la API y muestra los montos tal cual (con miles)', async () => {
    const fetchMock = stubApi({ ...baseRoutes, 'GET /customers/1/statement': [200, { ...statementA, total: '12345.60' }] })
    renderApp(<App />, route)
    expect(await screen.findAllByText('$12,345.60')).not.toHaveLength(0)
    expect(String(fetchMock.mock.calls.find(([u]) => String(u).includes('/statement'))?.[0])).toContain('period=month')
    fireEvent.change(screen.getByLabelText('Periodo'), { target: { value: 'week' } })
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).includes('period=week'))).toBe(true))
  })

  it('por orden muestra abonado y pendiente; después los abonos del periodo con su orden y al final el saldo total', async () => {
    const s = {
      ...statementA,
      orders: [{ ...statementA.orders[0], paid: '1000.00', pending: '2345.60' }],
      balance: '12345.60',
    }
    stubApi({ ...baseRoutes, 'GET /customers/1/statement': [200, s] })
    renderApp(<App />, route)
    expect(await screen.findByText('Abonado $1,000.00 · Pendiente $2,345.60')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Abonos del periodo' })).toBeTruthy()
    // Abono vigente: fecha, orden (concepto y fecha de la orden), monto y pendiente actual de esa orden.
    expect(screen.getByText('12 nov 2026 · Abono a orden #3 (Fiesta, 10 nov 2026)')).toBeTruthy()
    expect(screen.getAllByText('Pendiente de la orden $260.00')).toHaveLength(2)
    // Anulado: monto tachado y motivo.
    expect(screen.getByText('$50.00').closest('s')).not.toBeNull()
    expect(screen.getByText('Anulado: Error de captura')).toBeTruthy()
    const balance = screen.getByText('Saldo pendiente total').closest('li')!
    expect(balance.textContent).toContain('$12,345.60')
    expect(screen.getByText('Total del periodo')).toBeTruthy() // se conserva
    // El saldo es lo último de la pantalla.
    expect(screen.getByText('Saldo pendiente total').compareDocumentPosition(screen.getByText('Total del periodo'))).toBe(
      Node.DOCUMENT_POSITION_PRECEDING,
    )
  })

  it('sin abonos en el periodo lo dice y aun así muestra el saldo total', async () => {
    stubApi({ ...baseRoutes, 'GET /customers/1/statement': [200, { ...statementA, payments: [], balance: '500.00' }] })
    renderApp(<App />, route)
    expect(await screen.findByText('Sin abonos en este periodo.')).toBeTruthy()
    expect(screen.getByText('Saldo pendiente total').closest('li')!.textContent).toContain('$500.00')
  })

  it('WhatsApp abre wa.me/52+teléfono en pestaña nueva', async () => {
    stubApi(baseRoutes)
    renderApp(<App />, route)
    const link = await screen.findByRole('link', { name: 'Enviar por WhatsApp' })
    expect(link.getAttribute('href')).toBe('https://wa.me/525512345678')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
  })

  it('Descargar PDF genera con el estado de cuenta y el periodo elegido', async () => {
    stubApi(baseRoutes)
    renderApp(<App />, route)
    fireEvent.click(await screen.findByRole('button', { name: 'Descargar PDF' }))
    await waitFor(() => expect(downloadStatementPdf).toHaveBeenCalledWith(statementA, 'month'))
  })

  it('si falla el PDF muestra el error', async () => {
    vi.mocked(downloadStatementPdf).mockRejectedValue(new Error('fuente'))
    stubApi(baseRoutes)
    renderApp(<App />, route)
    fireEvent.click(await screen.findByRole('button', { name: 'Descargar PDF' }))
    expect((await screen.findByRole('alert')).textContent).toBe('No se pudo generar el PDF')
  })

  it('línea por pieza: "1 pz · 20.000 kg × $120.00"; la línea en kg de la misma orden no lleva piezas', async () => {
    stubApi({ ...baseRoutes, 'GET /customers/1/statement': [200, statementPiece] })
    renderApp(<App />, route)
    expect(await screen.findByText('1 pz · 20.000 kg × $120.00')).toBeTruthy()
    expect(screen.getByText('$2,400.00')).toBeTruthy()
    expect(screen.getByText('2.000 kg × $180.00')).toBeTruthy()
  })

  it('muestra el saldo anterior, los abonos vigentes del periodo y al final el saldo total', async () => {
    stubApi({
      ...baseRoutes,
      'GET /customers/1/statement': [200, { ...statementA, previousBalance: '1500.00', paidInPeriod: '100.00', balance: '1760.00' }],
    })
    renderApp(<App />, route)
    expect((await screen.findByText('Saldo anterior')).closest('li')!.textContent).toContain('$1,500.00')
    expect(screen.getByText('Abonos vigentes del periodo').closest('li')!.textContent).toContain('$100.00')
    // El saldo anterior va antes de las órdenes, el saldo total después de los abonos.
    expect(screen.getByText('Saldo anterior').compareDocumentPosition(screen.getByText('Total del periodo'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    expect(screen.getByText('Saldo pendiente total').compareDocumentPosition(screen.getByText('Abonos vigentes del periodo'))).toBe(
      Node.DOCUMENT_POSITION_PRECEDING,
    )
  })

  describe('abono general', () => {
    const post = (fetchMock: ReturnType<typeof stubApi>) =>
      fetchMock.mock.calls.filter(([u, i]) => u === '/api/customers/1/payments' && (i as RequestInit | undefined)?.method === 'POST')

    it('registra un abono para el cliente: manda monto, fecha (inicio del día CDMX) y nota, y limpia el formulario', async () => {
      const today = todayYmd(new Date())
      const fetchMock = stubApi({ ...baseRoutes, 'POST /customers/1/payments': [201, { payments: [paymentA] }] })
      renderApp(<App />, route)
      expect(await screen.findByText('Se aplica a las órdenes más antiguas primero.')).toBeTruthy()
      const date = screen.getByLabelText('Fecha') as HTMLInputElement
      expect(date.value).toBe(today)
      expect(date.max).toBe(today)
      fireEvent.change(screen.getByLabelText('Monto'), { target: { value: ' 150.50 ' } })
      fireEvent.change(screen.getByLabelText('Nota (opcional)'), { target: { value: ' Efectivo ' } })
      fireEvent.click(screen.getByRole('button', { name: 'Registrar abono' }))
      await waitFor(() => expect(post(fetchMock)).toHaveLength(1))
      expect(JSON.parse(String((post(fetchMock)[0]![1] as RequestInit).body))).toEqual({
        amount: '150.50',
        paidAt: dayStartIso(today),
        note: 'Efectivo',
      })
      await waitFor(() => expect((screen.getByLabelText('Monto') as HTMLInputElement).value).toBe(''))
    })

    it('tras registrar refresca el estado de cuenta', async () => {
      const fetchMock = stubApi({ ...baseRoutes, 'POST /customers/1/payments': [201, { payments: [paymentA] }] })
      renderApp(<App />, route)
      await screen.findByLabelText('Monto')
      const statementCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).includes('/statement')).length
      const before = statementCalls()
      fireEvent.change(screen.getByLabelText('Monto'), { target: { value: '10' } })
      fireEvent.click(screen.getByRole('button', { name: 'Registrar abono' }))
      await waitFor(() => expect(statementCalls()).toBeGreaterThan(before))
    })

    it('abono mayor al saldo: muestra el aviso del servidor y conserva lo escrito', async () => {
      const message = 'El abono ($999.00) es mayor al saldo pendiente del cliente ($260.00)'
      stubApi({
        ...baseRoutes,
        'POST /customers/1/payments': [409, { code: 'ABONO_EXCEDE_PENDIENTE', message, details: { pending: '260.00' } }],
      })
      renderApp(<App />, route)
      await screen.findByLabelText('Monto')
      fireEvent.change(screen.getByLabelText('Monto'), { target: { value: '999' } })
      fireEvent.click(screen.getByRole('button', { name: 'Registrar abono' }))
      expect((await screen.findByRole('alert')).textContent).toBe(message)
      expect((screen.getByLabelText('Monto') as HTMLInputElement).value).toBe('999')
    })

    it('sin saldo pendiente no hay formulario', async () => {
      stubApi({ ...baseRoutes, 'GET /customers/1/statement': [200, { ...statementA, balance: '0.00' }] })
      renderApp(<App />, route)
      await screen.findByText('Saldo pendiente total')
      expect(screen.queryByLabelText('Monto')).toBeNull()
    })
  })

  it('cliente inexistente: error de la API con reintento, sin botones de exportación', async () => {
    stubApi({ ...baseRoutes, 'GET /customers/1/statement': [404, { code: 'NO_ENCONTRADO', message: 'Cliente no encontrado' }] })
    renderApp(<App />, route)
    expect((await screen.findByRole('alert')).textContent).toBe('Cliente no encontrado')
    expect(screen.queryByRole('button', { name: 'Descargar PDF' })).toBeNull()
  })
})

describe('estado de cuenta: ir a registrar abono', () => {
  const jump = { name: 'Ir a registrar abono' }
  const narrow = window.matchMedia
  afterEach(() => void (window.matchMedia = narrow))
  const open = (balance: string) => {
    stubApi({ ...baseRoutes, 'GET /customers/1/statement': [200, { ...statementA, balance }] })
    renderApp(<App />, route)
  }

  it('en pantalla angosta hay un botón arriba que lleva a "Monto", con el saldo del cliente junto al formulario', async () => {
    open('12345.60')
    const button = await screen.findByRole('button', jump)
    expect(button.compareDocumentPosition(screen.getByRole('heading', { name: 'Abonos del periodo' }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    fireEvent.click(button)
    expect(document.activeElement).toBe(screen.getByLabelText('Monto'))
    expect(screen.getByLabelText('Monto').closest('form')!.previousElementSibling?.textContent).toBe('Pendiente $12,345.60')
  })

  it('sin saldo no se ofrece', async () => {
    open('0.00')
    await screen.findByText('Saldo pendiente total')
    expect(screen.queryByRole('button', jump)).toBeNull()
  })

  it('en la PC no se agrega', async () => {
    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    open('260.00')
    await screen.findByLabelText('Monto')
    expect(screen.queryByRole('button', jump)).toBeNull()
  })
})

describe('estado de cuenta: formularios de abono y saldo inicial', () => {
  const narrow = window.matchMedia
  afterEach(() => void (window.matchMedia = narrow))
  const forms = async () => {
    stubApi(baseRoutes)
    renderApp(<App />, route)
    return [await screen.findByLabelText('Monto'), screen.getByLabelText('Monto del saldo inicial')].map((i) => i.closest('form')!.className)
  }

  it('en pantalla angosta van en una sola columna', async () => {
    expect(await forms()).toEqual(['form', 'form'])
  })

  it('en la PC siguen en renglón', async () => {
    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    expect(await forms()).toEqual(['toolbar', 'toolbar'])
  })
})
