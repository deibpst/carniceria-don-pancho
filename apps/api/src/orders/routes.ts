import { Router } from "express";
import {
  noteInput,
  orderInput,
  orderListQuery,
  paymentInput,
  paymentVoidInput,
  type Order,
  type OrderInput,
  type Payment,
  type Profile,
  profileCategories,
  type StockShortage,
} from "@don-pancho/contract";
import { Prisma, type Payment as PaymentRow, type PrismaClient } from "../generated/prisma/client.js";
import { HttpError, parse, parseId } from "../errors.js";
import { profileOf } from "../auth/middleware.js";
import { once } from "../idempotency.js";
import { lockCustomer } from "../customers/routes.js";
import { lineTotal, totalOf, type Dec } from "./money.js";
import { countsFor, ordersOf, paidOf, startOfTomorrow } from "./payments.js";
import { lockProducts, stockDelta, type StockChange } from "./stock.js";

type Tx = Prisma.TransactionClient;

export const orderInclude = {
  customer: { select: { name: true } },
  items: { include: { product: { select: { name: true } } }, orderBy: { id: "asc" } },
  payments: { orderBy: [{ paidAt: "asc" }, { id: "asc" }] },
  notes: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
} satisfies Prisma.OrderInclude;
type Row = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

export const toPayment = (p: PaymentRow): Payment => ({
  id: p.id,
  orderId: p.orderId,
  amount: p.amount.toFixed(2),
  paidAt: p.paidAt.toISOString(),
  note: p.note,
  createdAt: p.createdAt.toISOString(),
  voidedAt: p.voidedAt?.toISOString() ?? null,
  voidReason: p.voidReason,
});

// Mapeo explícito; los totales se calculan aquí, nunca se guardan (P8). Decimal sale con la escala de la columna.
export const toOrder = (o: Row): Order => {
  const lines = o.items.map((i) => lineTotal(i.kg, i.unitPrice));
  const total = totalOf(o);
  const paid = paidOf(o.payments);
  return {
    id: o.id,
    customerId: o.customerId,
    customerName: o.customer.name,
    concept: o.concept,
    status: o.status,
    total: total.toFixed(2),
    items: o.items.map((i, n) => ({
      id: i.id,
      productId: i.productId,
      productName: i.product.name,
      kg: i.kg.toFixed(3),
      unitPrice: i.unitPrice.toFixed(2),
      lineTotal: lines[n]!.toFixed(2),
      pieces: i.pieces,
    })),
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
    paid: paid.toFixed(2),
    // Una orden CANCELADA no debe nada.
    pending: (o.status === "ACTIVA" ? total.minus(paid) : new Prisma.Decimal(0)).toFixed(2),
    payments: o.payments.map(toPayment),
    notes: o.notes.map((n) => ({ id: n.id, text: n.text, createdAt: n.createdAt.toISOString() })),
  };
};
const toSummary = ({ items: _items, payments: _payments, notes: _notes, ...rest }: Order) => rest;

const notFound = (what: string, details?: unknown) => new HttpError(404, "NO_ENCONTRADO", `${what} no encontrado`, details);

const assertCustomer = async (tx: Tx, id: number) => {
  // Candado compartido: un borrado simultáneo del cliente espera a esta orden, o ya terminó.
  if (!(await lockCustomer(tx, id, "SHARE"))) throw notFound("Cliente");
};

/**
 * Los productos de las líneas deben existir y cada línea debe seguir el modo del producto: por pieza →
 * `pieces` obligatorio; por kg → sin `pieces`. Excepción (órdenes viejas, `old` = líneas actuales de la
 * orden al editar): las líneas no tienen identidad en el PUT, así que se cuenta por producto y tipo: se
 * aceptan tantas líneas en kg de un producto por pieza (o por pieza de un producto por kg) como tenía la
 * orden original; las demás son nuevas y siguen el modo actual. Las filas se bloquean antes de leer el
 * modo: un cambio de modo concurrente (PATCH /products) espera a esta transacción o ya terminó.
 */
const assertLines = async (tx: Tx, profile: Profile, items: OrderInput["items"], old: { productId: number; pieces: number | null }[] = []) => {
  const wanted = [...new Set(items.map((i) => i.productId))];
  // También los productos de las líneas viejas: applyStock toca la unión en orden de id, y bloquear solo
  // los nuevos invertiría el orden entre transacciones (deadlock con otra orden que toque ambos).
  await lockProducts(tx, [...new Set([...wanted, ...old.map((o) => o.productId)])]);
  const found = await tx.product.findMany({
    where: { id: { in: wanted }, category: { in: profileCategories[profile] } },
    select: { id: true, name: true, countsPieces: true },
  });
  const byId = new Map(found.map((p) => [p.id, p]));
  const missing = wanted.filter((id) => !byId.has(id));
  if (missing.length) throw notFound("Producto", { productIds: missing });
  const key = (productId: number, withPieces: boolean) => `${productId}:${withPieces}`;
  const legacyLeft = new Map<string, number>();
  for (const o of old) {
    const k = key(o.productId, o.pieces !== null);
    legacyLeft.set(k, (legacyLeft.get(k) ?? 0) + 1);
  }
  for (const { productId, pieces } of items) {
    const p = byId.get(productId)!;
    const withPieces = pieces !== undefined;
    if (p.countsPieces === withPieces) continue; // sigue el modo actual
    const left = legacyLeft.get(key(productId, withPieces)) ?? 0;
    if (!left) {
      throw new HttpError(400, "VALIDACION", withPieces ? `El producto ${p.name} no se cuenta por pieza` : `La cantidad de piezas es obligatoria para ${p.name}`);
    }
    legacyLeft.set(key(productId, withPieces), left - 1);
  }
};

/**
 * Bloquea la fila de una orden ACTIVA con un `updateMany` condicionado: editar, cancelar, abonar y anular
 * se serializan. `scope` limita a lo que el perfil alcanza. Si no la encuentra: 409 ORDEN_CANCELADA si existe (cancelada), 404 si no.
 */
const lockActive = async (tx: Tx, id: number, scope: Prisma.OrderWhereInput, data: Prisma.OrderUncheckedUpdateManyInput) => {
  const { count } = await tx.order.updateMany({ where: { ...scope, id, status: "ACTIVA" }, data });
  if (count) return;
  if (await tx.order.findFirst({ where: { ...scope, id }, select: { id: true } })) {
    throw new HttpError(409, "ORDEN_CANCELADA", "La orden está cancelada");
  }
  throw notFound("Orden");
};

/**
 * Aplica el cambio de stock. El UPDATE con `increment` bloquea la fila y devuelve el stock ya
 * resultante, así el chequeo de sobreventa no tiene carrera con otras transacciones. Si algún
 * producto queda bajo 0 por una salida y no hay `confirm`, lanza 409 y la transacción deshace todo.
 */
async function applyStock(tx: Tx, delta: Map<number, StockChange>, confirm: boolean | undefined) {
  const shortages: StockShortage[] = [];
  for (const [productId, d] of delta) {
    const { stockKg, stockPieces } = await tx.product.update({
      where: { id: productId },
      data: { stockKg: { increment: d.kg }, stockPieces: { increment: d.pieces } },
      select: { stockKg: true, stockPieces: true },
    });
    if (d.kg.isNegative() && stockKg.isNegative()) {
      shortages.push({ productId, unit: "kg", requested: d.kg.neg().toFixed(3), available: stockKg.minus(d.kg).toFixed(3) });
    }
    if (d.pieces < 0 && stockPieces < 0) {
      shortages.push({ productId, unit: "pieza", requested: String(-d.pieces), available: String(stockPieces - d.pieces) });
    }
  }
  if (shortages.length && !confirm) throw new HttpError(409, "STOCK_INSUFICIENTE", "Stock insuficiente", shortages);
}

const lineData = (items: OrderInput["items"]) =>
  items.map(({ productId, kg, unitPrice, pieces }) => ({ productId, kg, unitPrice, pieces: pieces ?? null }));

/** Bitácora de una línea: con `pieces` mueve deltaPieces (deltaKg 0); sin él, deltaKg. `sign` 1 devuelve stock, −1 lo saca. */
const lineMovement = (
  orderId: number,
  reason: "ORDEN" | "ORDEN_CANCELADA",
  l: { productId: number; kg: Dec; pieces?: number | null | undefined },
  sign: 1 | -1,
) => ({
  productId: l.productId,
  orderId,
  reason,
  deltaKg: l.pieces != null ? new Prisma.Decimal(0) : new Prisma.Decimal(l.kg).mul(sign),
  deltaPieces: l.pieces != null ? l.pieces * sign : 0,
});

/** `now` es el reloj (inyectable en tests): fecha máxima de un abono y fecha de anulación. */
export function ordersRouter(prisma: PrismaClient, now: () => Date): Router {
  const r = Router();
  const load = async (db: Tx | PrismaClient, id: number, scope: Prisma.OrderWhereInput = {}) => {
    const row = await db.order.findFirst({ where: { ...scope, id }, include: orderInclude });
    if (!row) throw notFound("Orden");
    return toOrder(row);
  };

  /** Fecha elegida de la orden: no puede ser futura (antes del inicio de mañana en CDMX, como los abonos). */
  const orderDate = (date: string | undefined) => {
    if (!date) return undefined;
    if (new Date(date) >= startOfTomorrow(now())) throw new HttpError(400, "VALIDACION", "La fecha de la orden no puede ser futura");
    return new Date(date);
  };

  // Orden: más nueva primero (propuesta, P31). `from` incluido, `to` excluido (P15).
  r.get("/", async (req, res) => {
    const { customerId, status, from, to } = parse(orderListQuery, req.query);
    const rows = await prisma.order.findMany({
      where: {
        ...ordersOf(profileOf(res)),
        ...(customerId && { customerId }),
        ...(status && { status }),
        ...((from || to) && { createdAt: { ...(from && { gte: new Date(from) }), ...(to && { lt: new Date(to) }) } }),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: orderInclude,
    });
    res.json(rows.map((o) => toSummary(toOrder(o))));
  });

  r.get("/:id", async (req, res) => {
    res.json(await load(prisma, parseId(req.params.id), ordersOf(profileOf(res))));
  });

  r.post("/", async (req, res) => {
    const input = parse(orderInput, req.body);
    const date = orderDate(input.date);
    const profile = profileOf(res);
    const created = await once(prisma, req, res, async (tx) => {
      await assertCustomer(tx, input.customerId);
      await assertLines(tx, profile, input.items);
      await applyStock(tx, stockDelta([], input.items), input.confirmOverstock);
      const row = await tx.order.create({
        data: {
          customerId: input.customerId,
          concept: input.concept,
          profile,
          items: { create: lineData(input.items) },
          ...(date && { createdAt: date }),
        },
        select: { id: true },
      });
      await tx.stockMovement.createMany({ data: input.items.map((i) => lineMovement(row.id, "ORDEN", i, -1)) });
      return load(tx, row.id);
    });
    res.status(201).json(created);
  });

  r.put("/:id", async (req, res) => {
    const id = parseId(req.params.id);
    const input = parse(orderInput, req.body);
    const date = orderDate(input.date); // sin `date` la orden conserva su fecha
    const profile = profileOf(res);
    const scope = ordersOf(profile);
    res.json(
      await prisma.$transaction(async (tx) => {
        // Solo se valida el cliente si cambia: un cliente borrado después no debe impedir corregir sus órdenes.
        const current = await tx.order.findFirst({ where: { ...scope, id }, select: { customerId: true } });
        if (current && current.customerId !== input.customerId) await assertCustomer(tx, input.customerId);
        await lockActive(tx, id, scope, { customerId: input.customerId, concept: input.concept, ...(date && { createdAt: date }) });
        const old = await tx.orderItem.findMany({ where: { orderId: id }, select: { productId: true, kg: true, pieces: true } });
        await assertLines(tx, profile, input.items, old);
        const delta = stockDelta(old, input.items);
        await applyStock(tx, delta, input.confirmOverstock);
        // Líneas se reemplazan (ids nuevos); el precio congelado de cada línea es el enviado.
        await tx.orderItem.deleteMany({ where: { orderId: id } });
        await tx.orderItem.createMany({ data: lineData(input.items).map((i) => ({ ...i, orderId: id })) });
        // Por producto y por columna: un movimiento de kg y/o uno de piezas, solo si cambió.
        await tx.stockMovement.createMany({
          data: [...delta].flatMap(([productId, d]) => [
            ...(d.kg.isZero() ? [] : [{ productId, orderId: id, deltaKg: d.kg, reason: "ORDEN_EDITADA" as const }]),
            ...(d.pieces === 0 ? [] : [{ productId, orderId: id, deltaKg: new Prisma.Decimal(0), deltaPieces: d.pieces, reason: "ORDEN_EDITADA" as const }]),
          ]),
        });
        const updated = await load(tx, id);
        // Lanzar deshace la transacción completa: líneas, stock y movimientos quedan como estaban.
        if (new Prisma.Decimal(updated.paid).gt(updated.total)) {
          throw new HttpError(
            409,
            "TOTAL_MENOR_A_ABONADO",
            `El nuevo total ($${updated.total}) es menor a lo ya abonado ($${updated.paid})`,
            { paid: updated.paid },
          );
        }
        return updated;
      }),
    );
  });

  // Cancelar es final e idempotente (P7): solo la transición ACTIVA→CANCELADA devuelve stock.
  r.post("/:id/cancel", async (req, res) => {
    const id = parseId(req.params.id);
    const scope = ordersOf(profileOf(res));
    res.json(
      await prisma.$transaction(async (tx) => {
        const { count } = await tx.order.updateMany({ where: { ...scope, id, status: "ACTIVA" }, data: { status: "CANCELADA" } });
        if (count) {
          const items = await tx.orderItem.findMany({ where: { orderId: id }, orderBy: { id: "asc" } });
          await applyStock(tx, stockDelta(items, []), true); // solo entra stock: no hay sobreventa posible
          await tx.stockMovement.createMany({
            data: items.map((i) => lineMovement(id, "ORDEN_CANCELADA", i, 1)),
          });
          // Los abonos vigentes se anulan junto con la orden (misma transacción).
          await tx.payment.updateMany({
            where: { orderId: id, voidedAt: null },
            data: { voidedAt: now(), voidReason: `Orden #${id} cancelada` },
          });
        }
        return load(tx, id, scope); // ya cancelada → misma respuesta; inexistente o ajena → 404
      }),
    );
  });

  // El abono no puede dejar el pendiente bajo 0: se compara contra el pendiente leído con la fila ya bloqueada (sin carrera).
  r.post("/:id/payments", async (req, res) => {
    const id = parseId(req.params.id);
    const input = parse(paymentInput, req.body);
    // "No futura" = antes del inicio de mañana en CDMX: cualquier hora de hoy vale.
    if (new Date(input.paidAt) >= startOfTomorrow(now())) throw new HttpError(400, "VALIDACION", "La fecha del abono no puede ser futura");
    const amount = new Prisma.Decimal(input.amount);
    const scope = countsFor(profileOf(res));
    res.status(201).json(
      await once(prisma, req, res, async (tx) => {
        await lockActive(tx, id, scope, { updatedAt: now() });
        const { pending } = await load(tx, id);
        if (amount.gt(pending)) {
          throw new HttpError(
            409,
            "ABONO_EXCEDE_PENDIENTE",
            `El abono ($${amount.toFixed(2)}) es mayor al pendiente de la orden ($${pending})`,
            { pending },
          );
        }
        await tx.payment.create({ data: { orderId: id, amount, paidAt: new Date(input.paidAt), note: input.note || null } });
        return load(tx, id);
      }),
    );
  });

  // Corregir = anular con motivo (nunca editar ni borrar). Idempotente: anular de nuevo conserva el motivo original.
  r.post("/:id/payments/:paymentId/void", async (req, res) => {
    const id = parseId(req.params.id);
    const paymentId = parseId(req.params.paymentId);
    const { reason } = parse(paymentVoidInput, req.body);
    const scope = countsFor(profileOf(res));
    res.json(
      await prisma.$transaction(async (tx) => {
        await lockActive(tx, id, scope, { updatedAt: now() });
        const where = { id: paymentId, orderId: id };
        const { count } = await tx.payment.updateMany({ where: { ...where, voidedAt: null }, data: { voidedAt: now(), voidReason: reason } });
        if (!count && !(await tx.payment.findFirst({ where, select: { id: true } }))) throw notFound("Abono");
        return load(tx, id);
      }),
    );
  });

  // Notas: solo se agregan, y solo a órdenes activas. No mueven dinero ni stock.
  r.post("/:id/notes", async (req, res) => {
    const id = parseId(req.params.id);
    const { text } = parse(noteInput, req.body);
    const scope = ordersOf(profileOf(res));
    res.status(201).json(
      await prisma.$transaction(async (tx) => {
        await lockActive(tx, id, scope, { updatedAt: now() });
        await tx.orderNote.create({ data: { orderId: id, text, createdAt: now() } });
        return load(tx, id);
      }),
    );
  });

  return r;
}
