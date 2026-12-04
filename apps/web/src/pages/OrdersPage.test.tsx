import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { token } from '../auth/session'
import { monthStartYmd, dayStartIso } from '../lib/dates'
import { formatDay } from '../lib/statement'
import { baseRoutes } from '../test/fixtures'
import { renderApp, stubApi } from '../test/utils'

const narrow = window.matchMedia

beforeEach(() => {
  token.set('t')
  stubApi(baseRoutes)
})
afterEach(() => void (window.matchMedia = narrow))

const panel = () => document.querySelector('details')!
const summary = () => panel().querySelector('summary')!
const monthStart = () => formatDay(dayStartIso(monthStartYmd(new Date())))

describe('filtros de órdenes en pantalla angosta', () => {
  it('"Nueva orden" va antes de los filtros, que empiezan plegados y dicen desde cuándo se lista', () => {
    renderApp(<App />, '/ordenes')
    const create = screen.getByRole('link', { name: 'Nueva orden' })
    expect(create.compareDocumentPosition(panel())).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(panel().open).toBe(false)
    expect(summary().textContent).toBe(`Filtros · desde ${monthStart()}`)
  })

  it('la línea plegada nombra todos los filtros activos, y el formulario los conserva', async () => {
    renderApp(<App />, '/ordenes?cliente=1&estado=CANCELADA&desde=2026-11-01&hasta=2026-11-30')
    await waitFor(() => expect(summary().textContent).toBe('Filtros · desde 1 nov 2026 · hasta 30 nov 2026 · Ana Pérez · Cancelada'))
    expect((within(panel()).getByLabelText('Cliente') as HTMLSelectElement).value).toBe('1')
  })

  it('al filtrar se pliega y la línea refleja lo elegido', async () => {
    renderApp(<App />, '/ordenes')
    panel().open = true
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'ACTIVA' } })
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }))
    expect(panel().open).toBe(false)
    await waitFor(() => expect(summary().textContent).toBe(`Filtros · desde ${monthStart()} · Activa`))
  })
})

describe('filtros de órdenes en la PC', () => {
  it('siguen a la vista, sin panel plegable', () => {
    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    renderApp(<App />, '/ordenes')
    expect(document.querySelector('details')).toBeNull()
    expect(screen.getByRole('button', { name: 'Filtrar' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Nueva orden' })).toBeTruthy()
  })
})
