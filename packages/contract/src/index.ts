import { z } from "zod";

export { instant, wall } from "./cdmx";

// ── Primitivas ──────────────────────────────────────────────────────────────
/** Teléfono: 10 dígitos, sin código de país (la app antepone +52 para WhatsApp). */
export const phone = z.string().regex(/^\d{10}$/, "Debe tener 10 dígitos");
/** Decimal como string ("12.500"); nunca number, evita errores de flotante. */
export const decimalString = z.string().regex(/^-?\d+(\.\d+)?$/, "Decimal inválido");
/** Decimal de entrada que cabe en la columna de la BD: `int` dígitos enteros y `scale` decimales máximo (más no se redondea: se rechaza). */
const fitting = (int: number, scale: number) =>
  z.string().regex(new RegExp(`^-?\\d{1,${int}}(\\.\\d{1,${scale}})?$`), `Máximo ${int} enteros y ${scale} decimales`);
/** kg: Decimal(10,3). Con signo (ajustes de stock). */
const kgDecimal = fitting(7, 3);
const positive = (v: string) => Number(v) > 0;
/** kg y precios en entradas: > 0 y dentro de la columna (kg Decimal(10,3), precio Decimal(10,2)). */
const positiveKg = kgDecimal.refine(positive, "Debe ser mayor a 0");
const positivePrice = fitting(8, 2).refine(positive, "Debe ser mayor a 0");
const id = z.number().int().positive();
/** Piezas: entero > 0 (tope para no desbordar la columna Int). */
const piecesCount = z.number().int().min(1).max(100_000);
const isoDate = z.iso.datetime();

export const category = z.enum(["RES_CARNE", "RES_VISCERAS", "PUERCO", "POLLO", "EMBUTIDOS", "CORTES_PREMIUM", "MENUDEO_RES", "MENUDEO_PUERCO"]);
/** Cada usuario tiene un perfil: solo ve sus productos y órdenes; comparten clientes y saldo inicial. */
export const profile = z.enum(["PRINCIPAL", "MENUDEO"]);
/** El perfil de un producto sale de su categoría. */
export const profileCategories: Record<z.infer<typeof profile>, z.infer<typeof category>[]> = {
  PRINCIPAL: ["RES_CARNE", "RES_VISCERAS", "PUERCO", "POLLO", "EMBUTIDOS", "CORTES_PREMIUM"],
  MENUDEO: ["MENUDEO_RES", "MENUDEO_PUERCO"],
};
export const orderStatus = z.enum(["ACTIVA", "CANCELADA"]);
export const period = z.enum(["week", "fortnight", "month", "year"]);

// ── Errores ─────────────────────────────────────────────────────────────────
export const errorCode = z.enum([
  "VALIDACION", // 400
  "NO_AUTENTICADO", // 401
  "NO_ENCONTRADO", // 404
  "CODIGO_INVALIDO", // 403 (setup)
  "CONTRASENA_INCORRECTA", // 403 (PATCH /auth/account con currentPassword errónea; no es sesión inválida)
  "YA_CONFIGURADO", // 409 (setup con usuario ya creado)
  "ORDEN_CANCELADA", // 409
  "STOCK_INSUFICIENTE", // 409
  "ABONO_EXCEDE_PENDIENTE", // 409 (details: { pending })
  "TOTAL_MENOR_A_ABONADO", // 409 (editar orden: details: { paid })
  "MODO_CON_STOCK", // 409 (cambiar countsPieces con stock de la unidad actual ≠ 0)
  "PRODUCTO_EN_ANIMAL", // 409 (apagar countsPieces de un producto que es pieza de un animal)
  "SALDO_EN_OTRO_PERFIL", // 409 (borrar un cliente que debe en órdenes del otro perfil)
  "ENVIO_REPETIDO", // 409 (llave de envío ya usada con otros datos: el envío anterior sí se guardó)
  "INTERNO", // 500 (error inesperado; sin detalles)
]);
export const apiError = z.object({ code: errorCode, message: z.string(), details: z.unknown().optional() });
/** `requested`/`available` en la unidad indicada: kg con 3 decimales, piezas enteras. */
export const stockShortage = z.object({
  productId: id, unit: z.enum(["kg", "pieza"]), requested: decimalString, available: decimalString,
});
export const stockError = apiError.extend({ code: z.literal("STOCK_INSUFICIENTE"), details: z.array(stockShortage) });

/**
 * Cabecera `Idempotency-Key` (opcional) de las escrituras que suman: crear orden, abonos, llegada y ajuste de stock.
 * Repetir la misma llave devuelve el primer resultado sin volver a aplicarlo.
 */
export const idempotencyKey = z.string().regex(/^[A-Za-z0-9-]{16,64}$/, "Llave de envío inválida");

// ── Auth ────────────────────────────────────────────────────────────────────
// P19: largo mínimo 4 (solo al crear/cambiar; el login no revalida).
const password = z.string().min(4, "Mínimo 4 caracteres");
/** `canSetup`: falta alguna cuenta cuyo código de activación está configurado. */
export const authStatus = z.object({ configured: z.boolean(), canSetup: z.boolean() });
export const me = z.object({ profile });
export const setupInput = z.object({ setupCode: z.string().min(1), user: z.string().trim().min(1), password });
export const loginInput = z.object({ user: z.string().min(1), password: z.string().min(1) });
export const accountUpdate = z
  .object({ currentPassword: z.string().min(1), user: z.string().trim().min(1).optional(), newPassword: password.optional() })
  .refine((o) => o.user !== undefined || o.newPassword !== undefined, "Sin campos a actualizar");
export const authToken = z.object({ token: z.string() }); // salida de setup, login y account

// ── Clientes ────────────────────────────────────────────────────────────────
// Salida permisiva: un teléfono viejo inválido no debe romper pantallas de lectura (la entrada sí exige 10 dígitos).
export const customer = z.object({ id, name: z.string(), phone: z.string(), createdAt: isoDate, updatedAt: isoDate });
export const customerCreate = z.object({ name: z.string().trim().min(1), phone });
const notEmpty = (o: object) => Object.keys(o).length > 0; // PATCH vacío → 400
export const customerUpdate = customerCreate.partial().refine(notEmpty, "Sin campos a actualizar");
export const customerListQuery = z.object({ q: z.string().optional() });
/** Listado de clientes: + saldo pendiente (suma de lo pendiente de sus órdenes ACTIVA). */
export const customerListItem = customer.extend({ pending: decimalString });

// ── Productos ───────────────────────────────────────────────────────────────
export const product = z.object({
  id, name: z.string(), category, price: decimalString, stockKg: decimalString,
  /** Por pieza: el stock vive en `stockPieces` (entero, puede ser negativo) y `stockKg` queda congelado. */
  countsPieces: z.boolean(), stockPieces: z.number().int(),
  createdAt: isoDate, updatedAt: isoDate,
});
export const productCreate = z.object({
  name: z.string().trim().min(1), category, price: positivePrice, countsPieces: z.boolean().optional(),
});
export const productUpdate = productCreate.partial().refine(notEmpty, "Sin campos a actualizar");
export const productListQuery = z.object({ category: category.optional() });
/** Exactamente uno: `deltaKg` (producto por kg) o `deltaPieces` (producto por pieza). */
export const stockAdjustInput = z
  .object({
    deltaKg: kgDecimal.refine((v) => Number(v) !== 0, "No puede ser 0").optional(),
    deltaPieces: z.number().int().refine((v) => v !== 0, "No puede ser 0").optional(),
    note: z.string().optional(),
  })
  .refine((o) => (o.deltaKg === undefined) !== (o.deltaPieces === undefined), "Indica deltaKg o deltaPieces, no ambos");
export const lastPrice = z.object({ unitPrice: decimalString, orderId: id, createdAt: isoDate }).nullable();

// ── Órdenes ─────────────────────────────────────────────────────────────────
/** `pieces`: obligatorio (validado en servidor) en productos por pieza; ausente en productos por kg. */
export const orderItemInput = z.object({ productId: id, kg: positiveKg, unitPrice: positivePrice, pieces: piecesCount.optional() });
export const orderInput = z.object({
  customerId: id,
  concept: z.string().trim().min(1),
  items: z.array(orderItemInput).min(1),
  confirmOverstock: z.boolean().optional(),
  /** Fecha de la orden (inicio del día CDMX; no futura, la valida el servidor). Ausente: al crear, ahora; al editar, se conserva. */
  date: isoDate.optional(),
});
/** Total de línea = kg × unitPrice truncado a 2 decimales (P8); calculado en servidor. */
export const orderItem = orderItemInput.extend({
  id, productName: z.string(), lineTotal: decimalString, pieces: piecesCount.nullable(),
});

// ── Abonos ──────────────────────────────────────────────────────────────────
/** `paidAt` = fecha del abono (editable, no futura; la valida el servidor). */
export const paymentInput = z.object({ amount: positivePrice, paidAt: isoDate, note: z.string().trim().optional() });
export const paymentVoidInput = z.object({ reason: z.string().trim().min(1, "Indica el motivo") });
export const payment = z.object({
  id, orderId: id, amount: decimalString, paidAt: isoDate, note: z.string().nullable(), createdAt: isoDate,
  voidedAt: isoDate.nullable(), voidReason: z.string().nullable(),
});
/** Abono general del cliente: la API lo reparte entre sus órdenes pendientes, de la más antigua a la más nueva. */
export const customerPaymentResult = z.object({ payments: z.array(payment) });

/** Nota de una orden: texto sin monto; solo se agrega. */
export const noteInput = z.object({ text: z.string().trim().min(1, "Escribe la nota").max(500, "Máximo 500 caracteres") });
export const orderNote = z.object({ id, text: z.string(), createdAt: isoDate });

export const order = z.object({
  id, customerId: id, customerName: z.string(), concept: z.string(), status: orderStatus,
  total: decimalString, items: z.array(orderItem), createdAt: isoDate, updatedAt: isoDate,
  /** Abonado = suma de abonos no anulados; pendiente = total − abonado. */
  paid: decimalString, pending: decimalString, payments: z.array(payment), notes: z.array(orderNote),
});
/** Listado: igual que `order` pero sin `items`, `payments` ni `notes` (conserva `paid`/`pending`). */
export const orderSummary = order.omit({ items: true, payments: true, notes: true });
/** `from`/`to` filtran por `createdAt`: from incluido, to excluido (P15). */
export const orderListQuery = z.object({
  customerId: z.coerce.number().int().positive().optional(),
  status: orderStatus.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});

// ── Estado de cuenta ────────────────────────────────────────────────────────
export const statementQuery = z.object({ period });
/** Abono del periodo + la orden a la que pertenece (puede ser de un periodo anterior). */
export const statementPayment = payment.extend({
  order: z.object({ concept: z.string(), createdAt: isoDate, pending: decimalString, openingBalance: z.boolean() }),
});
/** Saldo inicial: uno por cliente, compartido entre perfiles. `date` = día CDMX (no futuro). */
export const openingBalanceInput = z.object({
  amount: fitting(8, 2).refine((v) => !v.startsWith("-"), "No puede ser negativo"),
  date: isoDate,
});
/** `orderId`: fila que lo guarda; se necesita para anular sus abonos. */
export const openingBalance = z.object({
  orderId: id, amount: decimalString, date: isoDate, paid: decimalString, pending: decimalString, payments: z.array(payment),
});
export const statement = z.object({
  customer: customer,
  profile, // de quien lo pide: el PDF marca "Menudeo"
  openingBalance: openingBalance.nullable(),
  range: z.object({ from: isoDate, to: isoDate }), // from incluido, to excluido (inicio del día siguiente, CDMX→UTC)
  orders: z.array(order), // solo ACTIVA
  total: decimalString, // suma de las órdenes del periodo
  /** Lo que el cliente debía al iniciar el periodo: órdenes y abonos anteriores a `range.from`. */
  previousBalance: decimalString,
  /** Abonos vigentes (no anulados) con `paidAt` en el periodo. */
  paidInPeriod: decimalString,
  /** Abonos con `paidAt` en el periodo (cualquier orden, anulados incluidos). */
  payments: z.array(statementPayment),
  /** Saldo pendiente total del cliente: todas sus órdenes ACTIVA, no solo las del periodo. */
  balance: decimalString,
});

// ── Animales ────────────────────────────────────────────────────────────────
/** Receta de un animal: ≥1 pieza, cantidad entera ≥1, sin productos repetidos. Los productos deben ser por pieza. */
export const animalPieceInput = z.object({ productId: id, quantity: piecesCount });
export const animalInput = z.object({
  name: z.string().trim().min(1),
  pieces: z.array(animalPieceInput).min(1)
    .refine((p) => new Set(p.map((x) => x.productId)).size === p.length, "Producto repetido"),
});
export const animal = z.object({
  id, name: z.string(), createdAt: isoDate, updatedAt: isoDate,
  pieces: z.array(animalPieceInput.extend({ productName: z.string() })),
});
/** Llegada: `count` animales (entero 1–100) suma `quantity × count` piezas de cada producto. */
export const arrivalInput = z.object({ count: z.number().int().min(1).max(100), note: z.string().trim().optional() });

// ── Tipos inferidos ─────────────────────────────────────────────────────────
export type SetupInput = z.infer<typeof setupInput>;
export type LoginInput = z.infer<typeof loginInput>;
export type Period = z.infer<typeof period>;
export type Category = z.infer<typeof category>;
export type Profile = z.infer<typeof profile>;
export type OrderNote = z.infer<typeof orderNote>;
export type NoteInput = z.infer<typeof noteInput>;
export type OpeningBalance = z.infer<typeof openingBalance>;
export type OpeningBalanceInput = z.infer<typeof openingBalanceInput>;
export type Customer = z.infer<typeof customer>;
export type CustomerCreate = z.infer<typeof customerCreate>;
export type Product = z.infer<typeof product>;
export type ProductCreate = z.infer<typeof productCreate>;
export type StockAdjustInput = z.infer<typeof stockAdjustInput>;
export type LastPrice = z.infer<typeof lastPrice>;
export type Order = z.infer<typeof order>;
export type OrderSummary = z.infer<typeof orderSummary>;
export type OrderInput = z.infer<typeof orderInput>;
export type StockShortage = z.infer<typeof stockShortage>;
export type AccountUpdate = z.infer<typeof accountUpdate>;
export type Statement = z.infer<typeof statement>;
export type StatementPayment = z.infer<typeof statementPayment>;
export type CustomerListItem = z.infer<typeof customerListItem>;
export type Payment = z.infer<typeof payment>;
export type PaymentInput = z.infer<typeof paymentInput>;
export type PaymentVoidInput = z.infer<typeof paymentVoidInput>;
export type Animal = z.infer<typeof animal>;
export type AnimalInput = z.infer<typeof animalInput>;
export type ArrivalInput = z.infer<typeof arrivalInput>;
export type ApiError = z.infer<typeof apiError>;
