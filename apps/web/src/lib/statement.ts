import { phone, type Period, type Statement, type StatementPayment } from '@don-pancho/contract'
import { todayYmd } from './dates'

/** Monto del servidor con separador de miles. Solo agrupa dígitos del string: no convierte a number ni redondea (P8). */
export const moneyGrouped = (decimal: string) => {
  const [int, frac] = decimal.split('.')
  return `$${int.replace(/\B(?=(\d{3})+$)/g, ',')}${frac === undefined ? '' : `.${frac}`}`
}

const dayFmt = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'medium' })
/** Día de calendario en CDMX, p. ej. "19 nov 2026". */
export const formatDay = (iso: string) => dayFmt.format(new Date(iso))

/** A qué se aplicó un abono; igual en pantalla y PDF. */
export const paymentTarget = (p: StatementPayment) =>
  p.order.openingBalance ? 'Abono a saldo inicial' : `Abono a orden #${p.orderId} (${p.order.concept}, ${formatDay(p.order.createdAt)})`

/** "Del 16 al 30 nov 2026" (o con ambos extremos si cruza de mes). `range.to` es exclusivo: se muestra el día anterior. */
export const periodLabel = (range: Statement['range']) => {
  const last = new Date(new Date(range.to).getTime() - 1).toISOString()
  const sameMonth = todayYmd(new Date(range.from)).slice(0, 7) === todayYmd(new Date(last)).slice(0, 7)
  return sameMonth
    ? `Del ${Number(todayYmd(new Date(range.from)).slice(8))} al ${formatDay(last)}`
    : `Del ${formatDay(range.from)} al ${formatDay(last)}`
}

const periodSlug: Record<Period, string> = { week: 'semana', fortnight: 'quincena', month: 'mes', year: 'anio' }

/** `Estado-<cliente sin acentos>-<inicio del periodo YYYY-MM-DD>-<periodo>.pdf` */
export const statementFileName = (customerName: string, rangeFrom: string, period: Period) => {
  const slug = customerName
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return ['Estado', slug, todayYmd(new Date(rangeFrom)), periodSlug[period]].filter(Boolean).join('-') + '.pdf'
}

/** Enlace de WhatsApp (wa.me, formato internacional sin "+", doc oficial). `null` si no son 10 dígitos. */
export const whatsappUrl = (customerPhone: string) =>
  phone.safeParse(customerPhone).success ? `https://wa.me/52${customerPhone}` : null
