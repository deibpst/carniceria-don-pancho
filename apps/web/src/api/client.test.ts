import { authToken } from '@don-pancho/contract'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { token } from '../auth/session'
import { ApiRequestError, request } from './client'

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))

const stubFetch = (status: number, body: unknown) => {
  const fetchMock = vi.fn(() => json(status, body))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

beforeEach(() => token.set('abc'))
afterEach(() => token.set(null))

describe('request', () => {
  it('manda Bearer en rutas protegidas y valida la salida con el esquema', async () => {
    const fetchMock = stubFetch(200, { token: 'nuevo' })
    await expect(request('/x', authToken, { protectedRoute: true })).resolves.toEqual({ token: 'nuevo' })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/x')
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer abc')
  })

  it('NO_AUTENTICADO en ruta protegida cierra la sesión', async () => {
    stubFetch(401, { code: 'NO_AUTENTICADO', message: 'Sesión inválida' })
    await expect(request('/customers', authToken, { protectedRoute: true })).rejects.toBeInstanceOf(ApiRequestError)
    expect(token.get()).toBeNull()
  })

  it('NO_AUTENTICADO en /auth/login (ruta pública) no cierra la sesión', async () => {
    stubFetch(401, { code: 'NO_AUTENTICADO', message: 'Usuario o contraseña incorrectos' })
    await expect(request('/auth/login', authToken, { method: 'POST', body: {} })).rejects.toMatchObject({
      status: 401,
      body: { code: 'NO_AUTENTICADO' },
    })
    expect(token.get()).toBe('abc')
  })

  it('CONTRASENA_INCORRECTA (403) en ruta protegida no cierra la sesión (P40)', async () => {
    stubFetch(403, { code: 'CONTRASENA_INCORRECTA', message: 'Contraseña actual incorrecta' })
    await expect(request('/auth/account', authToken, { method: 'PATCH', body: {}, protectedRoute: true })).rejects.toMatchObject({
      status: 403,
      body: { code: 'CONTRASENA_INCORRECTA' },
    })
    expect(token.get()).toBe('abc')
  })

  it('respuesta de error que no cumple apiError se vuelve INTERNO', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('<html>', { status: 502 }))))
    await expect(request('/x', authToken, { protectedRoute: true })).rejects.toMatchObject({
      status: 502,
      body: { code: 'INTERNO' },
    })
  })
})
