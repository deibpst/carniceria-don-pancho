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
const isoDate = z.iso.datetime();

export const category = z.enum(["RES_CARNE", "RES_VISCERAS", "PUERCO", "POLLO", "EMBUTIDOS", "CORTES_PREMIUM"]);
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
  "INTERNO", // 500 (error inesperado; sin detalles)
]);
export const apiError = z.object({ code: errorCode, message: z.string(), details: z.unknown().optional() });
export const stockShortage = z.object({ productId: id, requestedKg: decimalString, availableKg: decimalString });
export const stockError = apiError.extend({ code: z.literal("STOCK_INSUFICIENTE"), details: z.array(stockShortage) });

// ── Auth ────────────────────────────────────────────────────────────────────
// P19: largo mínimo 4 (solo al crear/cambiar; el login no revalida).
const password = z.string().min(4, "Mínimo 4 caracteres");
export const authStatus = z.object({ configured: z.boolean() });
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

// ── Productos ───────────────────────────────────────────────────────────────
export const product = z.object({
  id, name: z.string(), category, price: decimalString, stockKg: decimalString,
  createdAt: isoDate, updatedAt: isoDate,
});
export const productCreate = z.object({ name: z.string().trim().min(1), category, price: positivePrice });
export const productUpdate = productCreate.partial().refine(notEmpty, "Sin campos a actualizar");
export const productListQuery = z.object({ category: category.optional() });
export const stockAdjustInput = z.object({
  deltaKg: kgDecimal.refine((v) => Number(v) !== 0, "No puede ser 0"),
  note: z.string().optional(),
});
export const lastPrice = z.object({ unitPrice: decimalString, orderId: id, createdAt: isoDate }).nullable();

// ── Órdenes ─────────────────────────────────────────────────────────────────
export const orderItemInput = z.object({ productId: id, kg: positiveKg, unitPrice: positivePrice });
export const orderInput = z.object({
  customerId: id,
  concept: z.string().trim().min(1),
  items: z.array(orderItemInput).min(1),
  confirmOverstock: z.boolean().optional(),
});
/** Total de línea = kg × unitPrice truncado a 2 decimales (P8); calculado en servidor. */
export const orderItem = orderItemInput.extend({ id, productName: z.string(), lineTotal: decimalString });
export const order = z.object({
  id, customerId: id, customerName: z.string(), concept: z.string(), status: orderStatus,
  total: decimalString, items: z.array(orderItem), createdAt: isoDate, updatedAt: isoDate,
});
/** Listado: igual que `order` pero sin `items`. */
export const orderSummary = order.omit({ items: true });
/** `from`/`to` filtran por `createdAt`: from incluido, to excluido (P15). */
export const orderListQuery = z.object({
  customerId: z.coerce.number().int().positive().optional(),
  status: orderStatus.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});

// ── Estado de cuenta ────────────────────────────────────────────────────────
export const statementQuery = z.object({ period });
export const statement = z.object({
  customer: customer,
  range: z.object({ from: isoDate, to: isoDate }), // from incluido, to excluido (inicio del día siguiente, CDMX→UTC)
  orders: z.array(order), // solo ACTIVA
  total: decimalString,
});

// ── Tipos inferidos ─────────────────────────────────────────────────────────
export type SetupInput = z.infer<typeof setupInput>;
export type LoginInput = z.infer<typeof loginInput>;
export type Period = z.infer<typeof period>;
export type Category = z.infer<typeof category>;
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
export type ApiError = z.infer<typeof apiError>;
