import { authStatus, authToken, type LoginInput, type SetupInput } from '@don-pancho/contract'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { token } from '../auth/session'
import { request } from './client'

const statusKey = ['auth', 'status'] as const

/** ¿Ya hay usuario creado? Decide entre primer uso y login. */
export const useAuthStatus = () =>
  useQuery({ queryKey: statusKey, queryFn: () => request('/auth/status', authStatus) })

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
