import type { Animal, Customer, CustomerListItem, Order, OrderSummary, Payment, Product, Statement } from '@don-pancho/contract'

const stamp = { createdAt: '2026-11-10T18:00:00.000Z', updatedAt: '2026-11-10T18:00:00.000Z' }

export const customerA: Customer = { id: 1, name: 'Ana Pérez', phone: '5512345678', ...stamp }
/** `GET /customers` devuelve el cliente + saldo pendiente. */
export const customerListA: CustomerListItem = { ...customerA, pending: '260.00' }
export const productA: Product = { id: 7, name: 'Bistec', category: 'RES_CARNE', price: '180.00', stockKg: '25.000', countsPieces: false, stockPieces: 0, ...stamp }
export const productB: Product = { id: 8, name: 'Chorizo', category: 'EMBUTIDOS', price: '120.00', stockKg: '5.000', countsPieces: false, stockPieces: 0, ...stamp }

/** Un abono vigente y uno anulado: las pantallas de la orden y del estado de cuenta se prueban con ambos. */
export const paymentA: Payment = {
  id: 21, orderId: 3, amount: '100.00', paidAt: '2026-11-12T06:00:00.000Z', note: 'Efectivo',
  createdAt: stamp.createdAt, voidedAt: null, voidReason: null,
}
export const paymentVoidedA: Payment = {
  id: 22, orderId: 3, amount: '50.00', paidAt: '2026-11-13T06:00:00.000Z', note: null,
  createdAt: stamp.createdAt, voidedAt: '2026-11-14T18:00:00.000Z', voidReason: 'Error de captura',
}

export const orderA: Order = {
  id: 3,
  customerId: 1,
  customerName: 'Ana Pérez',
  concept: 'Fiesta',
  status: 'ACTIVA',
  total: '360.00',
  items: [{ id: 11, productId: 7, productName: 'Bistec', kg: '2.000', unitPrice: '180.00', lineTotal: '360.00', pieces: null }],
  paid: '100.00',
  pending: '260.00',
  payments: [paymentA, paymentVoidedA],
  notes: [],
  ...stamp,
}
export const { items: _items, payments: _payments, notes: _notes, ...orderSummaryA } = orderA
export const summaryA: OrderSummary = orderSummaryA

export const statementA: Statement = {
  customer: customerA,
  profile: 'PRINCIPAL',
  openingBalance: null,
  range: { from: '2026-11-01T06:00:00.000Z', to: '2026-12-01T06:00:00.000Z' },
  orders: [orderA],
  total: '360.00',
  previousBalance: '0.00',
  paidInPeriod: '100.00', // solo el abono vigente; el anulado no cuenta
  payments: [paymentA, paymentVoidedA].map((p) => ({ ...p, order: { concept: 'Fiesta', createdAt: stamp.createdAt, pending: '260.00', openingBalance: false } })),
  balance: '260.00',
}

/** Producto por pieza: el precio sigue siendo por kg, el stock vive en piezas. No está en `baseRoutes`: cada test lo agrega. */
export const productPiece: Product = { id: 9, name: 'Pezcuezo', category: 'RES_CARNE', price: '120.00', stockKg: '0.000', countsPieces: true, stockPieces: 4, ...stamp }

/** Orden mixta: una línea en kg y una por pieza (1 pz · 20 kg × $120 = $2,400). */
export const orderPiece: Order = {
  id: 4,
  customerId: 1,
  customerName: 'Ana Pérez',
  concept: 'Pezcuezo',
  status: 'ACTIVA',
  total: '2760.00',
  items: [
    { id: 12, productId: 7, productName: 'Bistec', kg: '2.000', unitPrice: '180.00', lineTotal: '360.00', pieces: null },
    { id: 13, productId: 9, productName: 'Pezcuezo', kg: '20.000', unitPrice: '120.00', lineTotal: '2400.00', pieces: 1 },
  ],
  paid: '0.00',
  pending: '2760.00',
  payments: [],
  notes: [],
  ...stamp,
}
export const statementPiece: Statement = { ...statementA, orders: [orderPiece], total: '2760.00', paidInPeriod: '0.00', payments: [], balance: '2760.00' }

export const pezcuezo: Product = { id: 9, name: 'Pezcuezo de becerro', category: 'RES_CARNE', price: '120.00', stockKg: '0.000', countsPieces: true, stockPieces: 0, ...stamp }
export const cuartoDelantero: Product = { id: 10, name: 'Cuarto delantero', category: 'RES_CARNE', price: '90.00', stockKg: '0.000', countsPieces: true, stockPieces: 0, ...stamp }
export const becerro: Animal = {
  id: 5,
  name: 'Becerro',
  pieces: [
    { productId: 9, quantity: 1, productName: 'Pezcuezo de becerro' },
    { productId: 10, quantity: 2, productName: 'Cuarto delantero' },
  ],
  ...stamp,
}

/** Respuestas base para renderizar cualquier pantalla con datos. */
export const baseRoutes: Record<string, [number, unknown]> = {
  'GET /auth/me': [200, { profile: 'PRINCIPAL' }],
  'GET /customers': [200, [customerListA]],
  'GET /products': [200, [productA, productB]],
  'GET /products/7/last-price': [200, { unitPrice: '175.00', orderId: 2, createdAt: stamp.createdAt }],
  'GET /products/8/last-price': [200, null],
  'GET /orders': [200, [summaryA]],
  'GET /orders/3': [200, orderA],
  'GET /customers/1/statement': [200, statementA],
  'GET /animals': [200, [becerro]],
}
