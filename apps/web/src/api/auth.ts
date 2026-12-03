import { authStatus, authToken, me, type AccountUpdate, type LoginInput, type SetupInput } from '@don-pancho/contract'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { token } from '../auth/session'
import { authed, request } from './client'

const statusKey = ['auth', 'status'] as const

/** ¿Ya hay usuario creado? Decide entre primer uso y login. */
export const useAuthStatus = () =>
  useQuery({ queryKey: statusKey, queryFn: () => request('/auth/status', authStatus) })

/** Perfil de la sesión. No cambia mientras dure: se pide una vez (cerrar sesión limpia la caché). */
export const useMe = () => useQuery({ queryKey: ['auth', 'me'], queryFn: () => authed('/auth/me', me), staleTime: Infinity })

export function useSetup() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: SetupInput) => request('/auth/setup', authToken, { method: 'POST', body: input }),
    onSuccess: (r) => token.set(r.token),
    // 409 YA_CONFIGURADO: refresca el estado para que la pantalla pase a login.
    onError: () => qc.invalidateQueries({ queryKey: statusKey }),
  })
}

export const useLogin = () =>
  useMutation({
    mutationFn: (input: LoginInput) => request('/auth/login', authToken, { method: 'POST', body: input }),
    onSuccess: (r) => token.set(r.token),
  })

/** Cambia usuario y/o contraseña. El token nuevo reemplaza al anterior (P20). CONTRASENA_INCORRECTA (403) no cierra sesión (P40). */
export const useUpdateAccount = () =>
  useMutation({
    mutationFn: (input: AccountUpdate) => authed('/auth/account', authToken, { method: 'PATCH', body: input }),
    onSuccess: (r) => token.set(r.token),
  })
