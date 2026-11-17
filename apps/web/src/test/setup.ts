import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { mode, token } from '../auth/session'

// jsdom no trae matchMedia: por defecto "no coincide" (pantalla angosta, tema claro).
window.matchMedia ??= (query: string) =>
  ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
  token.set(null)
  mode.set(null)
})
