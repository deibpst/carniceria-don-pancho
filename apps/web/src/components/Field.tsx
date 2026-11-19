import type { InputHTMLAttributes } from 'react'

/** `error`: mensaje del campo (p. ej. contraseña actual incorrecta), junto al campo y sin cerrar sesión. */
export default function Field({ label, error, ...input }: { label: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <>
      <label className="field">
        {label}
        <input className="input" required aria-invalid={error ? true : undefined} {...input} />
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </>
  )
}
