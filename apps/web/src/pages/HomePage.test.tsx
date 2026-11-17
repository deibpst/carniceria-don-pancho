import { fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { mode } from '../auth/session'
import { useCanEdit } from '../mode'
import { editControls, renderApp } from '../test/utils'
import HomePage from './HomePage'

const wide = (matches: boolean) => {
  window.matchMedia = ((query: string) => ({ matches, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
}

function Probe() {
  return <p data-testid="can-edit">{String(useCanEdit())}</p>
}

afterEach(() => mode.set(null))

describe('useCanEdit', () => {
  it('true solo en modo PC', () => {
    mode.set('pc')
    renderApp(<Probe />)
    expect(screen.getByTestId('can-edit').textContent).toBe('true')
  })
  it('false en Móvil', () => {
    mode.set('movil')
    renderApp(<Probe />)
    expect(screen.getByTestId('can-edit').textContent).toBe('false')
  })
  it('false sin modo', () => {
    renderApp(<Probe />)
    expect(screen.getByTestId('can-edit').textContent).toBe('false')
  })
})

describe('HomePage', () => {
  it('pantalla ancha: ofrece solo el botón PC; angosta: solo Móvil', () => {
    wide(true)
    const { unmount } = renderApp(<HomePage />)
    expect(screen.getByRole('button', { name: 'PC' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Móvil' })).toBeNull()
    unmount()
    wide(false)
    renderApp(<HomePage />)
    expect(screen.getByRole('button', { name: 'Móvil' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'PC' })).toBeNull()
  })

  it('elegir el modo lo guarda en sessionStorage', () => {
    wide(false)
    renderApp(<HomePage />)
    fireEvent.click(screen.getByRole('button', { name: 'Móvil' }))
    expect(sessionStorage.getItem('mode')).toBe('movil')
  })

  it('editControls detecta botones de editar/guardar (que el test de Móvil no sea vacío)', () => {
    const { container } = renderApp(<button>Guardar</button>)
    expect(editControls(container)).toHaveLength(1)
  })

  it('Móvil sin controles de edición', () => {
    mode.set('movil')
    const { container } = renderApp(<HomePage />)
    expect(editControls(container)).toEqual([])
  })
})
