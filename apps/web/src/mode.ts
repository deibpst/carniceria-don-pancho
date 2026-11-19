import { useSyncExternalStore } from 'react'
import { mode } from './auth/session'

export type Mode = 'pc' | 'movil'

/** Decidido por el usuario (P42): sobre los ~956 px de un iPhone Pro Max girado y bajo las PC de 1280 px. */
export const BREAKPOINT_PX = 1024

/** Modo elegido tras el login (sessionStorage). Cualquier otro valor guardado cuenta como "sin elegir". */
export function useMode(): Mode | null {
  const m = useSyncExternalStore(mode.subscribe, mode.get)
  return m === 'pc' || m === 'movil' ? m : null
}

const query = `(min-width: ${BREAKPOINT_PX}px)`

export function useIsWide() {
  return useSyncExternalStore(
    (cb) => {
      const mql = matchMedia(query)
      mql.addEventListener('change', cb)
      return () => mql.removeEventListener('change', cb)
    },
    () => matchMedia(query).matches,
  )
}

/** Única fuente de "se puede editar": los controles de edición no se renderizan si es false. */
export const useCanEdit = () => useMode() === 'pc'

export const setMode = (m: Mode) => mode.set(m)
