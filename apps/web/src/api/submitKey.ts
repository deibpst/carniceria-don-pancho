import { useRef } from 'react'
import { ApiRequestError } from './client'

/** Valor para `Idempotency-Key`. `crypto.randomUUID` no existe fuera de https. */
export const newSubmitKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')

/** La API avisa que esa llave ya se guardó con otros datos: tras revisar, el siguiente envío es nuevo. */
export const wasAlreadySaved = (e: unknown) => e instanceof ApiRequestError && e.body.code === 'ENVIO_REPETIDO'

/** Llave que se repite en cada reintento desde el mismo formulario y cambia al guardarse. */
export function useSubmitKey() {
  const key = useRef<string | null>(null)
  return async <T>(send: (key: string) => Promise<T>): Promise<T> => {
    key.current ??= newSubmitKey()
    try {
      const result = await send(key.current)
      key.current = null
      return result
    } catch (e) {
      if (wasAlreadySaved(e)) key.current = null
      throw e
    }
  }
}
