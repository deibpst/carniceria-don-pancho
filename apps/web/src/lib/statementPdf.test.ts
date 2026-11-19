import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { statementA } from '../test/fixtures'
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
