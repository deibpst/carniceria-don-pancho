import { apiError, type ApiError } from '@don-pancho/contract'
import { logout, token } from '../auth/session'

/** Cualquier esquema zod del contrato (la web no depende de zod directamente). */
type Schema<T> = { parse(data: unknown): T }

export class ApiRequestError extends Error {
  readonly status: number
  readonly body: ApiError
  constructor(status: number, body: ApiError) {
    super(body.message)
    this.status = status
    this.body = body
  }
}

type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  /** Cabecera `Idempotency-Key` de las escrituras que suman: un reintento con la misma llave no se aplica dos veces. */
  idempotencyKey?: string
  /** Ruta que exige Bearer. Solo en estas, NO_AUTENTICADO significa sesión inválida y cierra sesión. */
  protectedRoute?: boolean
}

const NO_CONNECTION = 'No se pudo conectar con el servidor'

/** No llegó una respuesta legible: una escritura pudo guardarse o no. El mensaje dice si es seguro repetirla. */
class ConnectionError extends Error {
  constructor(opts: Options, cause: unknown) {
    const saving = opts.protectedRoute && (opts.method ?? 'GET') !== 'GET' // entrar a la app no es guardar
    super(
      opts.idempotencyKey
        ? 'No se pudo conectar. No salgas de esta pantalla; cuando vuelva la señal, guarda otra vez. No se duplicará.'
        : saving
          ? 'No se pudo conectar. Antes de guardar otra vez, revisa si ya quedó registrado.'
          : NO_CONNECTION,
      { cause },
    )
  }
}

/** Sin límite, con un servidor que no contesta el botón se queda en "Guardando…" y la carga en skeleton (P88). */
const TIMEOUT_MS = 20_000

/** Única puerta a la API: solo los módulos de src/api la usan, nunca los componentes. */
export async function request<T>(path: string, schema: Schema<T>, opts: Options = {}): Promise<T> {
  // `AbortController` y no `AbortSignal.timeout`: este último falta en navegadores viejos.
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  try {
    return await send(path, schema, opts, abort.signal)
  } catch (e) {
    throw e instanceof ApiRequestError ? e : new ConnectionError(opts, e)
  } finally {
    clearTimeout(timer)
  }
}

async function send<T>(path: string, schema: Schema<T>, opts: Options, signal: AbortSignal): Promise<T> {
  const headers = new Headers()
  if (opts.body !== undefined) headers.set('content-type', 'application/json')
  if (opts.idempotencyKey) headers.set('idempotency-key', opts.idempotencyKey)
  if (opts.protectedRoute) {
    const t = token.get()
    if (t) headers.set('authorization', `Bearer ${t}`)
  }
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    signal,
  })
  const data: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const parsed = apiError.safeParse(data)
    const body: ApiError = parsed.success ? parsed.data : { code: 'INTERNO', message: 'Error inesperado del servidor' }
    if (opts.protectedRoute && body.code === 'NO_AUTENTICADO') logout()
    throw new ApiRequestError(res.status, body)
  }
  return schema.parse(data)
}

/** Mensaje para mostrar al usuario; lo que no venga de la API ni de la red usa uno genérico. */
export const errorMessage = (e: unknown) =>
  e instanceof ApiRequestError || e instanceof ConnectionError ? e.message : NO_CONNECTION

/** Petición a una ruta protegida: manda Bearer y cierra sesión si la API responde NO_AUTENTICADO. */
export const authed = <T>(path: string, schema: Schema<T>, opts: Omit<Options, 'protectedRoute'> = {}) =>
  request(path, schema, { ...opts, protectedRoute: true })

/** Lista de elementos del contrato (la web no depende de zod, así que no hay z.array aquí). */
export const arrayOf = <T>(item: Schema<T>): Schema<T[]> => ({
  parse(data) {
    if (!Array.isArray(data)) throw new Error('Respuesta inesperada de la API')
    return data.map((d) => item.parse(d))
  },
})

/** Respuestas sin cuerpo (204). */
export const noBody: Schema<void> = { parse: () => undefined }
