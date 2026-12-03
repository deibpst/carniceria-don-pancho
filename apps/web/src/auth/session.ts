import { useSyncExternalStore } from 'react'
import { queryClient } from '../api/queryClient'
import { clearDraft } from '../lib/orderDraft'

/** Valor persistido en un Storage, con copia en memoria por si el navegador bloquea el storage. */
function persisted(storage: () => Storage, key: string) {
  const listeners = new Set<() => void>()
  let value: string | null = null
  try {
    value = storage().getItem(key)
  } catch {
    // storage bloqueado: solo memoria
  }
  return {
    get: () => value,
    set(next: string | null) {
      value = next
      try {
        if (next === null) storage().removeItem(key)
        else storage().setItem(key, next)
      } catch {
        // storage bloqueado: solo memoria
      }
      listeners.forEach((l) => l())
    },
    subscribe(l: () => void) {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
  }
}

export const token = persisted(() => localStorage, 'token')
export const mode = persisted(() => sessionStorage, 'mode')

export const useToken = () => useSyncExternalStore(token.subscribe, token.get)

/** Cierra la sesión: borra token, modo y todo lo cacheado de la sesión anterior. */
export function logout() {
  token.set(null)
  mode.set(null)
  clearDraft() // el borrador no pasa de un perfil a otro en la misma pestaña
  queryClient.clear()
}
