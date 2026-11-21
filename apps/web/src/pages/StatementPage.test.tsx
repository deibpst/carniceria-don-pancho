import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { mode, token } from '../auth/session'
import { downloadStatementPdf } from '../lib/statementPdf'
import { baseRoutes, statementA, statementPiece } from '../test/fixtures'
import { renderApp, stubApi } from '../test/utils'

vi.mock('../lib/statementPdf', () => ({ downloadStatementPdf: vi.fn() }))

beforeEach(() => token.set('t'))
afterEach(() => {
  mode.set(null)
  vi.mocked(downloadStatementPdf).mockReset()
})

const route = '/clientes/1/estado-de-cuenta'

describe('estado de cuenta', () => {
  it('pide el periodo elegido a la API y muestra los montos tal cual (con miles)', async () => {
    mode.set('pc')
    const fetchMock = stubApi({ ...baseRoutes, 'GET /customers/1/statement': [200, { ...statementA, total: '12345.60' }] })
    renderApp(<App />, route)
    expect(await screen.findAllByText('$12,345.60')).not.toHaveLength(0)
    expect(String(fetchMock.mock.calls.find(([u]) => String(u).includes('/statement'))?.[0])).toContain('period=month')
    fireEvent.change(screen.getByLabelText('Periodo'), { target: { value: 'week' } })
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).includes('period=week'))).toBe(true))
  })

  it('por orden muestra abonado y pendiente; después los abonos del periodo con su orden y al final el saldo total', async () => {
    mode.set('pc')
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
    mode.set('pc')
    stubApi({ ...baseRoutes, 'GET /customers/1/statement': [200, { ...statementA, payments: [], balance: '500.00' }] })
    renderApp(<App />, route)
    expect(await screen.findByText('Sin abonos en este periodo.')).toBeTruthy()
    expect(screen.getByText('Saldo pendiente total').closest('li')!.textContent).toContain('$500.00')
  })

  it('WhatsApp abre wa.me/52+teléfono en pestaña nueva', async () => {
    mode.set('pc')
    stubApi(baseRoutes)
    renderApp(<App />, route)
    const link = await screen.findByRole('link', { name: 'Enviar por WhatsApp' })
    expect(link.getAttribute('href')).toBe('https://wa.me/525512345678')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
  })

  it('Descargar PDF genera con el estado de cuenta y el periodo elegido', async () => {
    mode.set('pc')
    stubApi(baseRoutes)
    renderApp(<App />, route)
    fireEvent.click(await screen.findByRole('button', { name: 'Descargar PDF' }))
    await waitFor(() => expect(downloadStatementPdf).toHaveBeenCalledWith(statementA, 'month'))
  })

  it('si falla el PDF muestra el error', async () => {
    mode.set('pc')
    vi.mocked(downloadStatementPdf).mockRejectedValue(new Error('fuente'))
    stubApi(baseRoutes)
    renderApp(<App />, route)
    fireEvent.click(await screen.findByRole('button', { name: 'Descargar PDF' }))
    expect((await screen.findByRole('alert')).textContent).toBe('No se pudo generar el PDF')
  })

  it('línea por pieza: "1 pz · 20.000 kg × $120.00"; la línea en kg de la misma orden no lleva piezas', async () => {
    mode.set('pc')
    stubApi({ ...baseRoutes, 'GET /customers/1/statement': [200, statementPiece] })
    renderApp(<App />, route)
    expect(await screen.findByText('1 pz · 20.000 kg × $120.00')).toBeTruthy()
    expect(screen.getByText('$2,400.00')).toBeTruthy()
    expect(screen.getByText('2.000 kg × $180.00')).toBeTruthy()
  })

  it('en Móvil se ve la vista previa y el selector, sin PDF ni WhatsApp', async () => {
    mode.set('movil')
    stubApi(baseRoutes)
    renderApp(<App />, route)
    expect(await screen.findAllByText('Fiesta')).not.toHaveLength(0)
    expect(screen.getByLabelText('Periodo')).toBeTruthy()
    expect(screen.queryByText(/PDF|WhatsApp/)).toBeNull()
  })

  it('cliente inexistente: error de la API con reintento, sin botones de exportación', async () => {
    mode.set('pc')
    stubApi({ ...baseRoutes, 'GET /customers/1/statement': [404, { code: 'NO_ENCONTRADO', message: 'Cliente no encontrado' }] })
    renderApp(<App />, route)
    expect((await screen.findByRole('alert')).textContent).toBe('Cliente no encontrado')
    expect(screen.queryByRole('button', { name: 'Descargar PDF' })).toBeNull()
  })
})
