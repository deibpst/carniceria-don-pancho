import type { Period, Statement } from '@don-pancho/contract'
import type { Content, TableCell } from 'pdfmake'
import type { TDocumentDefinitions } from 'pdfmake/interfaces'
import boldUrl from '../assets/fonts/GeistMono-Bold.ttf?url'
import regularUrl from '../assets/fonts/GeistMono-Regular.ttf?url'
import logoUrl from '../assets/logo-pdf.png?url'
import { BUSINESS } from './business'
import { formatDateTime } from './dates'
import { formatDay, moneyGrouped, paymentTarget, periodLabel, statementFileName } from './statement'

const FONT = 'GeistMono'
const HEADER_FILL = '#eeeeee'

const cell = (
  text: string,
  style: { bold?: boolean; alignment?: 'right'; fillColor?: string; decoration?: 'lineThrough' } = {},
): TableCell => ({ text, ...style })

/** Solo dibuja: todos los montos son los que calculó la API (P5, P8). */
export function buildStatementDoc(s: Statement, logo: string): TDocumentDefinitions {
  const orders: Content[] = s.orders.map((o) => ({
    stack: [
      { text: `Orden #${o.id} · ${o.concept} · ${formatDay(o.createdAt)}`, bold: true, margin: [0, 12, 0, 4] },
      {
        table: {
          headerRows: 1,
          widths: ['*', 'auto', 'auto', 'auto', 'auto'],
          body: [
            [
              cell('Producto', { bold: true, fillColor: HEADER_FILL }),
              cell('Cant.', { bold: true, alignment: 'right', fillColor: HEADER_FILL }),
              cell('Kg', { bold: true, alignment: 'right', fillColor: HEADER_FILL }),
              cell('Precio/kg', { bold: true, alignment: 'right', fillColor: HEADER_FILL }),
              cell('Importe', { bold: true, alignment: 'right', fillColor: HEADER_FILL }),
            ],
            ...o.items.map((i) => [
              cell(i.productName),
              cell(i.pieces === null ? '' : `${i.pieces} pz`, { alignment: 'right' }), // vacía en líneas por kg
              cell(i.kg, { alignment: 'right' }),
              cell(moneyGrouped(i.unitPrice), { alignment: 'right' }),
              cell(moneyGrouped(i.lineTotal), { alignment: 'right' }),
            ]),
          ],
        },
        layout: 'lightHorizontalLines',
      },
      { text: `Total de la orden: ${moneyGrouped(o.total)}`, alignment: 'right', margin: [0, 4, 0, 0] },
      { text: `Abonado: ${moneyGrouped(o.paid)} · Pendiente: ${moneyGrouped(o.pending)}`, alignment: 'right' },
      ...o.notes.map((n): Content => ({ text: `Nota (${formatDateTime(n.createdAt)}): ${n.text}`, margin: [0, 4, 0, 0] })),
    ],
  }))

  // Abonos por fecha del abono (pueden ser de órdenes de periodos anteriores); anulados tachados con su motivo.
  const payments: Content = s.payments.length
    ? {
        table: {
          headerRows: 1,
          widths: ['auto', '*', 'auto', 'auto'],
          body: [
            [
              cell('Fecha', { bold: true, fillColor: HEADER_FILL }),
              cell('Abono', { bold: true, fillColor: HEADER_FILL }),
              cell('Monto', { bold: true, alignment: 'right', fillColor: HEADER_FILL }),
              cell('Pendiente', { bold: true, alignment: 'right', fillColor: HEADER_FILL }),
            ],
            ...s.payments.map((p) => [
              cell(formatDay(p.paidAt)),
              cell(paymentTarget(p) + (p.voidedAt ? `\nAnulado: ${p.voidReason}` : '')),
              cell(moneyGrouped(p.amount), { alignment: 'right', ...(p.voidedAt ? { decoration: 'lineThrough' as const } : {}) }),
              cell(moneyGrouped(p.order.pending), { alignment: 'right' }),
            ]),
          ],
        },
        layout: 'lightHorizontalLines',
      }
    : 'Sin abonos en este periodo.'

  return {
    pageSize: 'LETTER',
    pageMargins: [40, 40, 40, 50],
    defaultStyle: { font: FONT, fontSize: 9 },
    images: { logo },
    footer: (page, pages) => ({ text: `Página ${page} de ${pages}`, alignment: 'center', fontSize: 8 }),
    content: [
      {
        columns: [
          { image: 'logo', width: 120 },
          {
            stack: [
              { text: BUSINESS.name, bold: true, fontSize: 12 },
              BUSINESS.address,
              `Tel. ${BUSINESS.phone}`,
            ],
            alignment: 'right',
          },
        ],
      },
      { text: s.profile === 'MENUDEO' ? 'Estado de cuenta · Menudeo' : 'Estado de cuenta', bold: true, fontSize: 16, margin: [0, 20, 0, 4] },
      { text: s.customer.name, bold: true },
      periodLabel(s.range),
      { text: `Saldo anterior: ${moneyGrouped(s.previousBalance)}`, bold: true, margin: [0, 12, 0, 0] },
      ...(orders.length ? orders : [{ text: 'Sin órdenes en este periodo.', margin: [0, 12, 0, 0] } as Content]),
      { text: `Total del periodo: ${moneyGrouped(s.total)}`, bold: true, fontSize: 12, alignment: 'right', margin: [0, 16, 0, 0] },
      { text: 'Abonos del periodo', bold: true, fontSize: 12, margin: [0, 16, 0, 4] },
      payments,
      { text: `Abonos vigentes del periodo: ${moneyGrouped(s.paidInPeriod)}`, alignment: 'right', margin: [0, 8, 0, 0] },
      { text: `Saldo pendiente total: ${moneyGrouped(s.balance)}`, bold: true, fontSize: 12, alignment: 'right', margin: [0, 16, 0, 0] },
    ],
  }
}

/** pdfmake baja las fuentes y el logo por URL absoluta (fetch); se carga solo al exportar. */
const abs = (u: string) => new URL(u, window.location.href).href

export async function createStatementPdf(s: Statement) {
  const { default: pdfMake } = await import('pdfmake/build/pdfmake')
  pdfMake.addFonts({
    [FONT]: { normal: abs(regularUrl), bold: abs(boldUrl), italics: abs(regularUrl), bolditalics: abs(boldUrl) },
  })
  return pdfMake.createPdf(buildStatementDoc(s, abs(logoUrl)))
}

export async function downloadStatementPdf(s: Statement, period: Period) {
  const pdf = await createStatementPdf(s)
  await pdf.download(statementFileName(s.customer.name, s.range.from, period))
}
