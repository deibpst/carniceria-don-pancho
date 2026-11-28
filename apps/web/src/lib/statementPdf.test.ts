import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { statementA, statementPiece } from '../test/fixtures'
import { buildStatementDoc, createStatementPdf } from './statementPdf'

const text = (doc: unknown) => JSON.stringify(doc)

describe('buildStatementDoc', () => {
  it('dibuja los montos tal cual los manda la API (con miles) y el periodo', () => {
    const t = text(
      buildStatementDoc(
        {
          ...statementA,
          total: '1234.50',
          orders: [{ ...statementA.orders[0], total: '1234.50', items: [{ ...statementA.orders[0].items[0], lineTotal: '1234.50' }] }],
        },
        'logo-url',
      ),
    )
    expect(t).toContain('Total del periodo: $1,234.50')
    expect(t).toContain('Total de la orden: $1,234.50')
    expect(t).toContain('Del 1 al 30 nov 2026')
    expect(t).toContain('Ana Pérez')
    expect(t).toContain('Zopoco, Michoacán')
  })

  it('por orden: abonado y pendiente; abonos del periodo con su orden, anulados con motivo; saldo pendiente total al final', () => {
    const t = text(
      buildStatementDoc(
        { ...statementA, orders: [{ ...statementA.orders[0], paid: '1000.00', pending: '2345.60' }], balance: '12345.60', total: '3345.60' },
        'logo-url',
      ),
    )
    expect(t).toContain('Abonado: $1,000.00 · Pendiente: $2,345.60')
    expect(t).toContain('Abonos del periodo')
    expect(t).toContain('Abono a orden #3 (Fiesta, 10 nov 2026)')
    expect(t).toContain('12 nov 2026')
    expect(t).toContain('$100.00')
    expect(t).toContain('$260.00') // pendiente actual de la orden del abono
    expect(t).toContain('Anulado: Error de captura')
    expect(t).toContain('"decoration":"lineThrough"') // el monto anulado va tachado
    expect(t).toContain('Total del periodo: $3,345.60') // se conserva
    expect(t).toContain('Saldo pendiente total: $12,345.60')
    expect(t.indexOf('Saldo pendiente total')).toBeGreaterThan(t.indexOf('Abonos del periodo'))
    expect(t.indexOf('Abonos del periodo')).toBeGreaterThan(t.indexOf('Total del periodo'))
  })

  it('saldo anterior antes de las órdenes y abonos vigentes justo antes del saldo total', () => {
    const t = text(buildStatementDoc({ ...statementA, previousBalance: '1500.00', paidInPeriod: '100.00', balance: '1760.00' }, 'logo-url'))
    expect(t).toContain('Saldo anterior: $1,500.00')
    expect(t).toContain('Abonos vigentes del periodo: $100.00')
    expect(t.indexOf('Saldo anterior')).toBeLessThan(t.indexOf('Orden #3'))
    expect(t.indexOf('Abonos vigentes del periodo')).toBeGreaterThan(t.indexOf('Abonos del periodo'))
    expect(t.indexOf('Saldo pendiente total')).toBeGreaterThan(t.indexOf('Abonos vigentes del periodo'))
  })

  it('tabla de líneas con columna "Cant.": "1 pz" en la línea por pieza y vacía en la de kg', () => {
    const doc = buildStatementDoc(statementPiece, 'logo-url')
    const tables = JSON.stringify(doc).match(/"body":\[\[.*?\]\]/)![0]
    expect(tables).toContain('"text":"Cant."')
    const body = (JSON.parse(`{${tables}}`) as { body: { text: string }[][] }).body
    expect(body.map((row) => row.map((c) => c.text))).toEqual([
      ['Producto', 'Cant.', 'Kg', 'Precio/kg', 'Importe'],
      ['Bistec', '', '2.000', '$180.00', '$360.00'],
      ['Pezcuezo', '1 pz', '20.000', '$120.00', '$2,400.00'],
    ])
  })

  it('sin abonos dice que no hay y aun así muestra el saldo', () => {
    const t = text(buildStatementDoc({ ...statementA, payments: [], balance: '500.00' }, 'logo-url'))
    expect(t).toContain('Sin abonos en este periodo.')
    expect(t).toContain('Saldo pendiente total: $500.00')
  })

  it('sin órdenes dice que no hay y muestra el total de la API', () => {
    const t = text(buildStatementDoc({ ...statementA, orders: [], total: '0.00' }, 'logo-url'))
    expect(t).toContain('Sin órdenes en este periodo.')
    expect(t).toContain('Total del periodo: $0.00')
  })
})

describe('createStatementPdf (pdfmake real; fuentes y logo por URL)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('genera un PDF válido con acentos, bajando las fuentes embebidas', async () => {
    const requested: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        requested.push(url)
        const file = url.includes('Regular') ? 'fonts/GeistMono-Regular.ttf' : url.includes('Bold') ? 'fonts/GeistMono-Bold.ttf' : 'logo-pdf.png'
        return new Response(readFileSync(join(__dirname, '../assets', file)))
      }),
    )
    const pdf = await createStatementPdf(statementA)
    const buffer = await pdf.getBuffer()
    expect(new TextDecoder('latin1').decode(buffer.slice(0, 5))).toBe('%PDF-')
    expect(requested.some((u) => u.includes('GeistMono-Regular'))).toBe(true)
    expect(requested.some((u) => u.includes('GeistMono-Bold'))).toBe(true)
    expect(requested.some((u) => u.includes('logo-pdf'))).toBe(true)
  })
})
