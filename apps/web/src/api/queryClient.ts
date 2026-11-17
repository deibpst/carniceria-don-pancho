import { QueryClient } from '@tanstack/react-query'

// Sin reintentos: los errores de la API son 4xx con mensaje para el usuario.
export const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
