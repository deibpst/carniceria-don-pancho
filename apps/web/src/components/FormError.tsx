import { errorMessage } from '../api/client'

export default function FormError({ error }: { error: unknown }) {
  return error ? (
    <p role="alert" className="error">
      {errorMessage(error)}
    </p>
  ) : null
}
