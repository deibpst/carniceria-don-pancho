import { useState, type FormEvent } from 'react'
import { useAuthStatus, useLogin, useSetup } from '../api/auth'
import { errorMessage } from '../api/client'
import Field from '../components/Field'
import FormError from '../components/FormError'
import Layout from '../components/Layout'

const values = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault()
  const f = new FormData(e.currentTarget)
  return (name: string) => String(f.get(name) ?? '')
}

function LoginForm() {
  const login = useLogin()
  return (
    <form
      className="form"
      onSubmit={(e) => {
        const v = values(e)
        login.mutate({ user: v('user'), password: v('password') })
      }}
    >
      <Field label="Usuario" name="user" autoComplete="username" />
      <Field label="Contraseña" name="password" type="password" autoComplete="current-password" />
      <FormError error={login.error} />
      <button className="button" disabled={login.isPending}>
        {login.isPending ? 'Entrando…' : 'Entrar'}
      </button>
    </form>
  )
}

function SetupForm({ first }: { first: boolean }) {
  const setup = useSetup()
  return (
    <form
      className="form"
      onSubmit={(e) => {
        const v = values(e)
        setup.mutate({ setupCode: v('setupCode'), user: v('user'), password: v('password') })
      }}
    >
      <p className="muted">{first ? 'Primer uso: crea' : 'Crea'} tu usuario con el código de activación.</p>
      <Field label="Código de activación" name="setupCode" autoComplete="off" />
      <Field label="Usuario" name="user" autoComplete="username" />
      <Field label="Contraseña" name="password" type="password" autoComplete="new-password" minLength={4} />
      <FormError error={setup.error} />
      <button className="button" disabled={setup.isPending}>
        {setup.isPending ? 'Creando…' : 'Crear cuenta'}
      </button>
    </form>
  )
}

/** Mismas clases que el formulario real (mismo padding y alto), sin texto. */
const LoginSkeleton = () => (
  <div className="form" aria-busy="true">
    {[0, 1].map((i) => (
      <div key={i} className="field">
        <span className="skeleton">Usuario</span>
        <div data-skeleton className="input skeleton" />
      </div>
    ))}
    <div data-skeleton className="button skeleton" />
  </div>
)

export default function LoginPage() {
  const status = useAuthStatus()
  // Con una cuenta ya creada puede faltar la del otro perfil: se llega a su alta con un botón.
  const [activating, setActivating] = useState(false)
  return (
    <Layout>
      <section className="card">
        <h1>Carnicería Don Pancho</h1>
        {status.isPending ? (
          <LoginSkeleton />
        ) : status.isLoadingError ? (
          <div className="form">
            <p role="alert" className="error">
              {errorMessage(status.error)}
            </p>
            <button className="button" onClick={() => void status.refetch()}>
              Reintentar
            </button>
          </div>
        ) : !status.data.configured ? (
          <SetupForm first />
        ) : (
          <>
            {activating && status.data.canSetup ? <SetupForm first={false} /> : <LoginForm />}
            {status.data.canSetup && (
              <button className="button button-ghost" onClick={() => setActivating(!activating)}>
                {activating ? 'Ya tengo cuenta' : 'Tengo un código de activación'}
              </button>
            )}
          </>
        )}
      </section>
    </Layout>
  )
}
