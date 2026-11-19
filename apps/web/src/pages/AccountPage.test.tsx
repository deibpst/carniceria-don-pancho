import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mode, token } from '../auth/session'
import { renderApp, stubApi } from '../test/utils'
import AccountPage from './AccountPage'

beforeEach(() => {
  token.set('t-viejo')
  mode.set('pc')
})
afterEach(() => mode.set(null))

const submit = (password = 'actual') => {
  fireEvent.change(screen.getByLabelText('Usuario nuevo'), { target: { value: 'dueño2' } })
  fireEvent.change(screen.getByLabelText('Contraseña actual'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
}

describe('AccountPage', () => {
  it('éxito: guarda el token nuevo (P20) y avisa', async () => {
    const fetchMock = stubApi({ 'PATCH /auth/account': [200, { token: 't-nuevo' }] })
    renderApp(<AccountPage />)
    submit()
    await waitFor(() => expect(token.get()).toBe('t-nuevo'))
    expect((await screen.findByRole('status')).textContent).toContain('Cambios guardados')
    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(JSON.parse(String(init.body))).toEqual({ currentPassword: 'actual', user: 'dueño2' })
    expect((init.headers as Headers).get('authorization')).toBe('Bearer t-viejo')
  })

  it('CONTRASENA_INCORRECTA (403) se muestra en el campo y NO cierra sesión (P40)', async () => {
    stubApi({ 'PATCH /auth/account': [403, { code: 'CONTRASENA_INCORRECTA', message: 'La contraseña actual es incorrecta' }] })
    renderApp(<AccountPage />)
    submit('mala')
    expect((await screen.findByRole('alert')).textContent).toContain('La contraseña actual es incorrecta')
    expect(screen.getByLabelText('Contraseña actual').getAttribute('aria-invalid')).toBe('true')
    expect(token.get()).toBe('t-viejo')
  })

  it('NO_AUTENTICADO (401) sí cierra sesión', async () => {
    stubApi({ 'PATCH /auth/account': [401, { code: 'NO_AUTENTICADO', message: 'Sesión inválida' }] })
    renderApp(<AccountPage />)
    submit()
    await waitFor(() => expect(token.get()).toBeNull())
  })
})
