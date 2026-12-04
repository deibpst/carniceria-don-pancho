import { notifyManager, useIsFetching, useQueryClient, type Query } from '@tanstack/react-query'
import { useCallback, useSyncExternalStore } from 'react'

/** Falló la actualización de datos que ya están en pantalla (sin datos, la pantalla muestra `LoadError`). */
const stale = { type: 'active' as const, predicate: (q: Query) => q.state.status === 'error' && q.state.data !== undefined }

/** Aviso sin quitar la pantalla: así no se pierde lo capturado ni la llave de envío del formulario. */
export default function StaleNotice() {
  const client = useQueryClient()
  const subscribe = useCallback((onChange: () => void) => client.getQueryCache().subscribe(notifyManager.batchCalls(onChange)), [client])
  const show = useSyncExternalStore(subscribe, () => client.getQueryCache().findAll(stale).length > 0)
  const retrying = useIsFetching(stale) > 0

  return show ? (
    <div role="status" className="stale-banner">
      <span>No se pudo actualizar: puede faltar lo último guardado.</span>
      <button className="button button-ghost" disabled={retrying} onClick={() => void client.refetchQueries(stale)}>
        Reintentar
      </button>
    </div>
  ) : null
}
