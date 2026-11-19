import { useRegisterSW } from 'virtual:pwa-register/react'

/** Avisa de una versión nueva de la app; recarga solo cuando el usuario acepta (no pierde lo capturado). */
export default function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW()
  if (!needRefresh) return null
  return (
    <div className="update-banner" role="status">
      <span>Hay una versión nueva de la app.</span>
      <button className="button" onClick={() => updateServiceWorker(true)}>
        Actualizar
      </button>
      <button className="button button-ghost" onClick={() => setNeedRefresh(false)}>
        Después
      </button>
    </div>
  )
}
