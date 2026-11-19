import { QueryClient } from '@tanstack/react-query'

// Sin reintentos: los errores de la API son 4xx con mensaje para el usuario.
// networkMode 'always': sin conexión la petición falla y sale el error con "Reintentar"; con el modo por defecto
// quedaría en pausa y la pantalla se vería en skeleton para siempre (doc de TanStack Query, Network Mode).
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, networkMode: 'always', refetchOnReconnect: true },
    mutations: { networkMode: 'always' },
  },
})
