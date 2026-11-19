import { describe, expect, it } from 'vitest'
import { dayStartIso, monthStartYmd, nextDayStartIso, todayYmd } from './dates'

describe('fechas CDMX', () => {
  it('todayYmd usa el día de CDMX, no el de UTC (domingo 23:59 CDMX = lunes UTC)', () => {
    expect(todayYmd(new Date('2026-03-02T05:59:00Z'))).toBe('2026-03-01')
    expect(todayYmd(new Date('2026-03-02T06:00:00Z'))).toBe('2026-03-02')
  })
  it('monthStartYmd: primer día del mes en CDMX (1 de mes 00:30 UTC sigue en el mes anterior)', () => {
    expect(monthStartYmd(new Date('2026-04-01T00:30:00Z'))).toBe('2026-03-01')
    expect(monthStartYmd(new Date('2026-04-15T12:00:00Z'))).toBe('2026-04-01')
  })
  it('dayStartIso: medianoche CDMX en UTC (-06:00 sin horario de verano)', () => {
    expect(dayStartIso('2026-07-10')).toBe('2026-07-10T06:00:00.000Z')
  })
  it('nextDayStartIso: inicio del día siguiente, cruza fin de mes y año bisiesto', () => {
    expect(nextDayStartIso('2026-07-10')).toBe('2026-07-11T06:00:00.000Z')
    expect(nextDayStartIso('2028-02-28')).toBe('2028-02-29T06:00:00.000Z')
    expect(nextDayStartIso('2026-12-31')).toBe('2027-01-01T06:00:00.000Z')
  })
})
