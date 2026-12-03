import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { logout, mode, token } from '../auth/session'
import { dayStartIso } from '../lib/dates'
import { readDraft, writeDraft, emptyDraft } from '../lib/orderDraft'
import { buildStatementDoc } from '../lib/statementPdf'
import { baseRoutes, orderA, paymentA, statementA } from '../test/fixtures'
import { editControls, renderApp, stubApi } from '../test/utils'
import LoginPage from './LoginPage'

beforeEach(() => token.set('t'))
afterEach(() => mode.set(null))

const body = (fetchMock: ReturnType<typeof stubApi>, method: string, url: string) => {
  const call = fetchMock.mock.calls.find(([u, i]) => u === `/api${url}` && (i as RequestInit | undefined)?.method === method)
  return call && (JSON.parse(String((call[1] as RequestInit).body)) as unknown)
}

const note = { id: 1, text: 'Pasa mañana', createdAt: '2026-11-12T18:00:00.000Z' }
const opening = { orderId: 40, amount: '1500.00', date: '2026-10-05T06:00:00.000Z', paid: '100.00', pending: '1400.00', payments: [{ ...paymentA, id: 90, orderId: 40 }] }
const withOpening = {
  ...statementA,
  openingBalance: opening,
  orders: [{ ...orderA, notes: [note] }],
  payments: [{ ...opening.payments[0]!, order: { concept: 'Saldo inicial', createdAt: opening.date, pending: '1400.00', openingBalance: true } }],
}

describe('notas de orden', () => {
  it.each(['pc', 'movil'] as const)('en %s se ven y se agregan; el campo se limpia', async (m) => {
    mode.set(m)
    const fetchMock = stubApi({ ...baseRoutes, 'GET /orders/3': [200, { ...orderA, notes: [note] }], 'POST /orders/3/notes': [201, orderA] })
    const { container } = renderApp(<App />, '/ordenes/3')
    expect(await screen.findByText('Pasa mañana')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Nueva nota'), { target: { value: '  llamar  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar nota' }))
    await waitFor(() => expect(body(fetchMock, 'POST', '/orders/3/notes')).toEqual({ text: 'llamar' }))
    await waitFor(() => expect((screen.getByLabelText('Nueva nota') as HTMLTextAreaElement).value).toBe(''))
    if (m === 'movil') expect(editControls(container)).toEqual([])
  })

  it('orden cancelada: se leen, sin formulario', async () => {
    mode.set('movil')
    stubApi({ ...baseRoutes, 'GET /orders/3': [200, { ...orderA, status: 'CANCELADA', notes: [note] }] })
    renderApp(<App />, '/ordenes/3')
    expect(await screen.findByText('Pasa mañana')).toBeTruthy()
    expect(screen.queryByLabelText('Nueva nota')).toBeNull()
  })
})

describe('saldo inicial en el estado de cuenta', () => {
  const route = '/clientes/1/estado-de-cuenta'

  it('PC: muestra monto, abonos y notas; guarda el monto con la fecha capturada', async () => {
    mode.set('pc')
    const fetchMock = stubApi({ ...baseRoutes, 'GET /customers/1/statement': [200, withOpening], 'PUT /customers/1/opening-balance': [200, opening] })
    renderApp(<App />, route)
    const amount = (await screen.findByLabelText('Monto del saldo inicial')) as HTMLInputElement
    expect(amount.value).toBe('1500.00')
    expect((screen.getByLabelText('Fecha del saldo inicial') as HTMLInputElement).value).toBe('2026-10-05')
    expect(screen.getByText('Nota: Pasa mañana')).toBeTruthy()
    expect(screen.getByText('12 nov 2026 · Abono a saldo inicial')).toBeTruthy()
    expect(screen.getByText('Se aplica primero al saldo inicial y luego a las órdenes más antiguas.')).toBeTruthy()
    fireEvent.change(amount, { target: { value: ' 900 ' } })
    fireEvent.change(screen.getByLabelText('Fecha del saldo inicial'), { target: { value: '2026-09-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar saldo inicial' }))
    await waitFor(() => expect(body(fetchMock, 'PUT', '/customers/1/opening-balance')).toEqual({ amount: '900', date: dayStartIso('2026-09-01') }))
  })

  it('Móvil: se lee, sin formulario ni anular', async () => {
    mode.set('movil')
    stubApi({ ...baseRoutes, 'GET /customers/1/statement': [200, withOpening] })
    const { container } = renderApp(<App />, route)
    expect(await screen.findByRole('heading', { name: 'Saldo inicial' })).toBeTruthy()
    expect(screen.getByText('Abonado $100.00 · Pendiente $1,400.00')).toBeTruthy()
    expect(editControls(container)).toEqual([])
  })

  it('el PDF lleva las notas, el abono a saldo inicial y la marca Menudeo solo en ese perfil', () => {
    const t = JSON.stringify(buildStatementDoc({ ...withOpening, profile: 'MENUDEO' }, 'logo'))
    expect(t).toContain('Estado de cuenta · Menudeo')
    expect(t).toContain('Pasa mañana')
    expect(t).toContain('Abono a saldo inicial')
    expect(JSON.stringify(buildStatementDoc(withOpening, 'logo'))).not.toContain('Menudeo')
  })
})

describe('perfil de menudeo', () => {
  const menudeo: Record<string, [number, unknown]> = { ...baseRoutes, 'GET /auth/me': [200, { profile: 'MENUDEO' }], 'GET /products': [200, []] }

  it('marca "Menudeo" arriba y no ofrece animales ni llegadas', async () => {
    mode.set('pc')
    stubApi(menudeo)
    renderApp(<App />, '/productos')
    expect(await within(screen.getByRole('banner')).findByText('Menudeo')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Nuevo producto' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Animales' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Registrar llegada' })).toBeNull()
  })

  it('producto nuevo: solo categorías Res y Puerco, sin "por pieza"', async () => {
    mode.set('pc')
    stubApi(menudeo)
    renderApp(<App />, '/productos/nuevo')
    const select = await screen.findByLabelText('Categoría')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Elige una categoría', 'Res', 'Puerco'])
    expect(screen.queryByLabelText('Se cuenta por pieza')).toBeNull()
  })

  it('cerrar sesión borra el borrador de orden', () => {
    writeDraft({ ...emptyDraft, concept: 'x' })
    logout()
    expect(readDraft()).toBeNull()
  })

  it('login con una cuenta pendiente: el botón lleva al alta con código', async () => {
    stubApi({ 'GET /auth/status': [200, { configured: true, canSetup: true }] })
    renderApp(<LoginPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Tengo un código de activación' }))
    expect(screen.getByLabelText('Código de activación')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Ya tengo cuenta' }))
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeTruthy()
  })
})
