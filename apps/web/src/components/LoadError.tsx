import { errorMessage } from '../api/client'

/** Error de carga de una pantalla con reintento (mismo patrón que el login). */
export default function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="form">
      <p role="alert" className="error">
        {errorMessage(error)}
      </p>
      <button className="button" onClick={retry}>
        Reintentar
      </button>
    </div>
  )
}
