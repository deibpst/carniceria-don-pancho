import { afterEach, describe, expect, it, vi } from 'vitest'
import { authed, errorMessage, noBody, request } from './client'

afterEach(() => vi.unstubAllGlobals())

const GENERIC = 'No se pudo conectar con el servidor'
const RETRY_SAFE = 'No se pudo conectar. No salgas de esta pantalla; cuando vuelva la señal, guarda otra vez. No se duplicará.'
const CHECK_FIRST = 'No se pudo conectar. Antes de guardar otra vez, revisa si ya quedó registrado.'

const offline = () => vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
/** Contesta 200 pero el cuerpo no llega entero. */
const cutOff = () => vi.stubGlobal('fetch', () => Promise.resolve(new Response('{"id":', { status: 200 })))
const strict = {
  parse(data: unknown) {
    if (data === null) throw new Error('vacío')
    return data
  },
}
const shown = (call: Promise<unknown>) => call.then(() => 'sin error', errorMessage)

describe.each([
  ['sin red', offline],
  ['respuesta cortada', cutOff],
])('mensaje de conexión (%s)', (_name, fail) => {
  it.each([
    ['escritura protegida: se puede repetir', () => authed('/orders', strict, { method: 'POST', idempotencyKey: 'a'.repeat(32) }), RETRY_SAFE],
    ['escritura sin protección: revisar antes', () => authed('/customers', strict, { method: 'POST' }), CHECK_FIRST],
    ['carga de una pantalla', () => authed('/orders', strict), GENERIC],
    ['entrar a la app no es guardar', () => request('/auth/login', strict, { method: 'POST' }), GENERIC],
  ])('%s', async (_case, call, message) => {
    fail()
    expect(await shown(call())).toBe(message)
  })
})

describe('servidor que no contesta', () => {
  afterEach(() => vi.useRealTimers())

  /** Como `fetch`: solo termina si se aborta. */
  const mute = () =>
    vi.stubGlobal(
      'fetch',
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('abortada', 'AbortError')))),
    )

  it.each([
    ['escritura protegida', { method: 'POST' as const, idempotencyKey: 'a'.repeat(32) }, RETRY_SAFE],
    ['escritura sin protección', { method: 'POST' as const }, CHECK_FIRST],
    ['carga de una pantalla', {}, GENERIC],
  ])('%s: se corta a los 20 s', async (_name, opts, message) => {
    vi.useFakeTimers()
    mute()
    let result: string | undefined
    void shown(authed('/orders', strict, opts)).then((m) => (result = m))
    await vi.advanceTimersByTimeAsync(19_999)
    expect(result).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(result).toBe(message)
  })

  it('si contesta a tiempo no queda ningún temporizador', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 200 })))
    await authed('/orders', strict)
    expect(vi.getTimerCount()).toBe(0)
  })
})

it('una respuesta 204 sin cuerpo no es un error', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(null, { status: 204 })))
  expect(await shown(authed('/customers/1', noBody, { method: 'DELETE' }))).toBe('sin error')
})
