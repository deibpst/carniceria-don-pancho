import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { token } from '../auth/session'
import { renderApp, stubApi } from '../test/utils'
import LoginPage from './LoginPage'

const fill = async (label: string, value: string) =>
  fireEvent.change(await screen.findByLabelText(label), { target: { value } })

describe('LoginPage', () => {
  it('sin usuario creado muestra primer uso y guarda el token al crear la cuenta', async () => {
    const fetchMock = stubApi({
      'GET /auth/status': [200, { configured: false, canSetup: true }],
      'POST /auth/setup': [200, { token: 't-setup' }],
    })
    renderApp(<LoginPage />)
    await fill('Código de activación', 'abc')
    await fill('Usuario', 'dueño')
    await fill('Contraseña', 'secreta')
    fireEvent.click(await screen.findByRole('button', { name: 'Crear cuenta' }))
    await waitFor(() => expect(token.get()).toBe('t-setup'))
    const setupCall = fetchMock.mock.calls.find(([url]) => url === '/api/auth/setup')
    const init = setupCall?.[1] as RequestInit | undefined
    expect(JSON.parse(String(init?.body))).toEqual({
      setupCode: 'abc',
      user: 'dueño',
      password: 'secreta',
    })
  })

  it('con usuario creado muestra login; guarda el token', async () => {
    stubApi({
      'GET /auth/status': [200, { configured: true, canSetup: false }],
      'POST /auth/login': [200, { token: 't-login' }],
    })
    renderApp(<LoginPage />)
    await fill('Usuario', 'dueño')
    await fill('Contraseña', 'secreta')
    fireEvent.click(await screen.findByRole('button', { name: 'Entrar' }))
    await waitFor(() => expect(token.get()).toBe('t-login'))
  })

  it('login incorrecto muestra el mensaje de la API y no toca la sesión', async () => {
    stubApi({
      'GET /auth/status': [200, { configured: true, canSetup: false }],
      'POST /auth/login': [401, { code: 'NO_AUTENTICADO', message: 'Usuario o contraseña incorrectos' }],
    })
    renderApp(<LoginPage />)
    await fill('Usuario', 'x')
    await fill('Contraseña', 'y')
    fireEvent.click(await screen.findByRole('button', { name: 'Entrar' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Usuario o contraseña incorrectos')
    expect(token.get()).toBeNull()
  })

  it('mientras carga el estado muestra skeleton, no spinner', () => {
    stubApi({ 'GET /auth/status': [200, { configured: true, canSetup: false }] })
    const { container } = renderApp(<LoginPage />)
    expect(container.querySelector('[data-skeleton]')).not.toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })
})
