import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import UpdatePrompt from './UpdatePrompt'

const register = vi.hoisted(() => ({ needRefresh: false, update: vi.fn(), setNeedRefresh: vi.fn() }))
vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [register.needRefresh, register.setNeedRefresh],
    offlineReady: [false, vi.fn()],
    updateServiceWorker: register.update,
  }),
}))

it('sin versión nueva no muestra nada', () => {
  register.needRefresh = false
  const { container } = render(<UpdatePrompt />)
  expect(container.innerHTML).toBe('')
})

it('con versión nueva avisa; Actualizar recarga y Después lo descarta', () => {
  register.needRefresh = true
  render(<UpdatePrompt />)
  expect(screen.getByRole('status').textContent).toContain('versión nueva')
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }))
  expect(register.update).toHaveBeenCalledWith(true)
  fireEvent.click(screen.getByRole('button', { name: 'Después' }))
  expect(register.setNeedRefresh).toHaveBeenCalledWith(false)
})
