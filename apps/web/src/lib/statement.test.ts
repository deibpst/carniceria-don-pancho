import { describe, expect, it } from 'vitest'
import { money } from './labels'
import { periodLabel, statementFileName, whatsappUrl } from './statement'

describe('money', () => {
  it.each([
    ['0.00', '$0.00'],
    ['999.99', '$999.99'],
    ['1000.00', '$1,000.00'],
    ['1234.50', '$1,234.50'],
    ['12345678.90', '$12,345,678.90'],
    ['7', '$7'],
    ['-123.00', '$-123.00'],
    ['-1234.00', '$-1,234.00'],
  ])('%s → %s (solo agrupa dígitos, no recalcula)', (input, out) => expect(money(input)).toBe(out))
})

describe('periodLabel (`to` es exclusivo: se muestra el día anterior, en CDMX)', () => {
  it('mismo mes', () =>
    expect(periodLabel({ from: '2026-11-16T06:00:00.000Z', to: '2026-12-01T06:00:00.000Z' })).toBe('Del 16 al 30 nov 2026'))
  it('semana que cruza de mes', () =>
    expect(periodLabel({ from: '2026-10-26T06:00:00.000Z', to: '2026-11-02T06:00:00.000Z' })).toBe('Del 26 oct 2026 al 1 nov 2026'))
  it('año', () =>
    expect(periodLabel({ from: '2026-01-01T06:00:00.000Z', to: '2027-01-01T06:00:00.000Z' })).toBe('Del 1 ene 2026 al 31 dic 2026'))
})

describe('statementFileName', () => {
  it('quita acentos, une con guiones, usa el inicio del periodo en CDMX', () =>
    expect(statementFileName('Ana Pérez', '2026-11-01T06:00:00.000Z', 'month')).toBe('Estado-Ana-Perez-2026-11-01-mes.pdf'))
  it('el inicio se toma en CDMX, no en UTC (medianoche CDMX = 06:00Z)', () =>
    expect(statementFileName('Luis', '2026-11-02T06:00:00.000Z', 'week')).toBe('Estado-Luis-2026-11-02-semana.pdf'))
  it('símbolos y espacios dobles no dejan guiones sobrantes', () =>
    expect(statementFileName(' Ñandú  & Hijos ', '2026-11-16T06:00:00.000Z', 'fortnight')).toBe('Estado-Nandu-Hijos-2026-11-16-quincena.pdf'))
  it('un nombre sin letras ni números no deja un hueco', () =>
    expect(statementFileName('***', '2026-01-01T06:00:00.000Z', 'year')).toBe('Estado-2026-01-01-anio.pdf'))
})

describe('whatsappUrl', () => {
  it('antepone 52 (wa.me, formato internacional sin +)', () => expect(whatsappUrl('5512345678')).toBe('https://wa.me/525512345678'))
  it.each(['', '551234567', '55123456789', '55-1234-5678', '+525512345678', 'abcdefghij'])('inválido %j → null', (p) =>
    expect(whatsappUrl(p)).toBeNull(),
  )
})
