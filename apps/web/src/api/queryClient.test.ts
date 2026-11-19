import { onlineManager } from '@tanstack/react-query'
import { afterEach, expect, it } from 'vitest'
import { queryClient } from './queryClient'

afterEach(() => onlineManager.setOnline(true))

// Sin esto, offline la petición queda en pausa y la pantalla se queda en skeleton (nunca llega el error).
it('sin conexión las consultas fallan en vez de quedar en pausa', async () => {
  onlineManager.setOnline(false)
  await expect(
    queryClient.fetchQuery({ queryKey: ['offline'], queryFn: () => Promise.reject(new Error('sin red')) }),
  ).rejects.toThrow('sin red')
})

it('sin conexión las mutaciones también fallan', async () => {
  onlineManager.setOnline(false)
  const mutation = queryClient.getMutationCache().build(queryClient, { mutationFn: () => Promise.reject(new Error('sin red')) })
  await expect(mutation.execute(undefined)).rejects.toThrow('sin red')
})
