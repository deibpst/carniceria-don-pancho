import { useState } from 'react'
import { useUpdateAccount } from '../api/auth'
import { ApiRequestError } from '../api/client'
import Field from '../components/Field'
import FormError from '../components/FormError'
import SessionControls from '../components/SessionControls'
import { useIsWide } from '../lib/useIsWide'

/** `/cuenta`: cambia usuario y/o contraseña; en pantalla angosta, además tema y cerrar sesión. Contraseña actual incorrecta se muestra en su campo y no cierra sesión (P40). */
export default function AccountPage() {
  const update = useUpdateAccount()
  const [saved, setSaved] = useState(false)
  const wide = useIsWide()
  const wrongPassword =
    update.error instanceof ApiRequestError && update.error.body.code === 'CONTRASENA_INCORRECTA' ? update.error.message : undefined

  return (
    <section className="card">
      <h1>Mi cuenta</h1>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          const form = e.currentTarget
          const f = new FormData(form)
          const user = String(f.get('user') ?? '').trim()
          const newPassword = String(f.get('newPassword') ?? '')
          setSaved(false)
          update.mutate(
            { currentPassword: String(f.get('currentPassword')), ...(user ? { user } : {}), ...(newPassword ? { newPassword } : {}) },
            {
              onSuccess: () => {
                form.reset()
                setSaved(true)
              },
            },
          )
        }}
      >
        <p className="muted">Deja vacío lo que no quieras cambiar.</p>
        <Field label="Usuario nuevo" name="user" required={false} autoComplete="username" />
        <Field label="Contraseña nueva" name="newPassword" type="password" required={false} minLength={4} autoComplete="new-password" />
        <Field
          label="Contraseña actual"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          error={wrongPassword}
        />
        {!wrongPassword && <FormError error={update.error} />}
        {saved && (
          <p role="status" className="muted">
            Cambios guardados.
          </p>
        )}
        <button className="button" disabled={update.isPending}>
          {update.isPending ? 'Guardando…' : 'Guardar cambios'}
        </button>
      </form>
      {!wide && (
        <div className="row-actions">
          <SessionControls />
        </div>
      )}
    </section>
  )
}
