import { useSyncExternalStore } from 'react'

/** Corte entre celular y PC decidido por el usuario (P42): sobre un iPhone Pro Max girado (~956 px), bajo las PC de 1280 px. */
const query = '(min-width: 1024px)'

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
