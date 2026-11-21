import { Router } from "express";
import {
  orderInput,
  orderListQuery,
  paymentInput,
  paymentVoidInput,
  type Order,
  type OrderInput,
  type Payment,
  type StockShortage,
} from "@don-pancho/contract";
import { Prisma, type Payment as PaymentRow, type PrismaClient } from "../generated/prisma/client.js";
import { HttpError, parse, parseId } from "../errors.js";
import { lineTotal, orderTotal } from "./money.js";
import { paidOf, startOfTomorrow } from "./payments.js";
import { stockDelta } from "./stock.js";

type Tx = Prisma.TransactionClient;

export const orderInclude = {
  customer: { select: { name: true } },
  items: { include: { product: { select: { name: true } } }, orderBy: { id: "asc" } },
  payments: { orderBy: [{ paidAt: "asc" }, { id: "asc" }] },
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
  const total = orderTotal(lines);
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
  };
};
const toSummary = ({ items: _items, payments: _payments, ...rest }: Order) => rest;

const notFound = (what: string, details?: unknown) => new HttpError(404, "NO_ENCONTRADO", `${what} no encontrado`, details);

const assertCustomer = async (tx: Tx, id: number) => {
  if (!(await tx.customer.findFirst({ where: { id, deletedAt: null }, select: { id: true } }))) throw notFound("Cliente");
};

/** Los productos de las líneas deben existir. */
const assertProducts = async (tx: Tx, productIds: number[]) => {
  const wanted = [...new Set(productIds)];
  const found = await tx.product.findMany({
    where: { id: { in: wanted } },
    select: { id: true },
  });
  const ok = new Set(found.map((p) => p.id));
  const missing = wanted.filter((id) => !ok.has(id));
  if (missing.length) throw notFound("Producto", { productIds: missing });
};

/**
 * Bloquea la fila de una orden ACTIVA con un `updateMany` condicionado: editar, cancelar, abonar y anular
 * se serializan. Si no la encuentra: 409 ORDEN_CANCELADA si existe (cancelada), 404 si no.
 */
const lockActive = async (tx: Tx, id: number, data: Prisma.OrderUncheckedUpdateManyInput) => {
  const { count } = await tx.order.updateMany({ where: { id, status: "ACTIVA" }, data });
  if (count) return;
  if (await tx.order.findUnique({ where: { id }, select: { id: true } })) {
    throw new HttpError(409, "ORDEN_CANCELADA", "La orden está cancelada");
  }
  throw notFound("Orden");
};

/**
 * Aplica el cambio de stock. El UPDATE con `increment` bloquea la fila y devuelve el stock ya
 * resultante, así el chequeo de sobreventa no tiene carrera con otras transacciones. Si algún
 * producto queda bajo 0 por una salida y no hay `confirm`, lanza 409 y la transacción deshace todo.
 */
async function applyStock(tx: Tx, delta: Map<number, Prisma.Decimal>, confirm: boolean | undefined) {
  const shortages: StockShortage[] = [];
  for (const [productId, d] of delta) {
    const { stockKg } = await tx.product.update({
      where: { id: productId },
      data: { stockKg: { increment: d } },
      select: { stockKg: true },
    });
    if (d.isNegative() && stockKg.isNegative()) {
      shortages.push({ productId, unit: "kg", requested: d.neg().toFixed(3), available: stockKg.minus(d).toFixed(3) });
    }
  }
  if (shortages.length && !confirm) throw new HttpError(409, "STOCK_INSUFICIENTE", "Stock insuficiente", shortages);
}

const lineData = (items: OrderInput["items"]) => items.map(({ productId, kg, unitPrice }) => ({ productId, kg, unitPrice }));

/** `now` es el reloj (inyectable en tests): fecha máxima de un abono y fecha de anulación. */
export function ordersRouter(prisma: PrismaClient, now: () => Date): Router {
  const r = Router();
  const load = async (db: Tx | PrismaClient, id: number) => {
    const row = await db.order.findUnique({ where: { id }, include: orderInclude });
    if (!row) throw notFound("Orden");
    return toOrder(row);
  };

  // Orden: más nueva primero (propuesta, P31). `from` incluido, `to` excluido (P15).
  r.get("/", async (req, res) => {
    const { customerId, status, from, to } = parse(orderListQuery, req.query);
    const rows = await prisma.order.findMany({
      where: {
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
    res.json(await load(prisma, parseId(req.params.id)));
  });

  r.post("/", async (req, res) => {
    const input = parse(orderInput, req.body);
    const created = await prisma.$transaction(async (tx) => {
      await assertCustomer(tx, input.customerId);
      await assertProducts(tx, input.items.map((i) => i.productId));
      await applyStock(tx, stockDelta([], input.items), input.confirmOverstock);
      const row = await tx.order.create({
        data: { customerId: input.customerId, concept: input.concept, items: { create: lineData(input.items) } },
        select: { id: true },
      });
      await tx.stockMovement.createMany({
        data: input.items.map((i) => ({
          productId: i.productId,
          orderId: row.id,
          deltaKg: new Prisma.Decimal(i.kg).neg(),
          reason: "ORDEN" as const,
        })),
      });
      return load(tx, row.id);
    });
    res.status(201).json(created);
  });

  r.put("/:id", async (req, res) => {
    const id = parseId(req.params.id);
    const input = parse(orderInput, req.body);
    res.json(
      await prisma.$transaction(async (tx) => {
        // Solo se valida el cliente si cambia: un cliente borrado después no debe impedir corregir sus órdenes.
        const current = await tx.order.findUnique({ where: { id }, select: { customerId: true } });
        if (current && current.customerId !== input.customerId) await assertCustomer(tx, input.customerId);
        await lockActive(tx, id, { customerId: input.customerId, concept: input.concept });
        const old = await tx.orderItem.findMany({ where: { orderId: id }, select: { productId: true, kg: true } });
        await assertProducts(tx, input.items.map((i) => i.productId));
        const delta = stockDelta(old, input.items);
        await applyStock(tx, delta, input.confirmOverstock);
        // Líneas se reemplazan (ids nuevos); el precio congelado de cada línea es el enviado.
        await tx.orderItem.deleteMany({ where: { orderId: id } });
        await tx.orderItem.createMany({ data: lineData(input.items).map((i) => ({ ...i, orderId: id })) });
        await tx.stockMovement.createMany({
          data: [...delta].map(([productId, deltaKg]) => ({ productId, orderId: id, deltaKg, reason: "ORDEN_EDITADA" as const })),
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
    res.json(
      await prisma.$transaction(async (tx) => {
        const { count } = await tx.order.updateMany({ where: { id, status: "ACTIVA" }, data: { status: "CANCELADA" } });
        if (count) {
          const items = await tx.orderItem.findMany({ where: { orderId: id }, orderBy: { id: "asc" } });
          await applyStock(tx, stockDelta(items, []), true); // solo entra stock: no hay sobreventa posible
          await tx.stockMovement.createMany({
            data: items.map((i) => ({ productId: i.productId, orderId: id, deltaKg: i.kg, reason: "ORDEN_CANCELADA" as const })),
          });
          // Los abonos vigentes se anulan junto con la orden (misma transacción).
          await tx.payment.updateMany({
            where: { orderId: id, voidedAt: null },
            data: { voidedAt: now(), voidReason: `Orden #${id} cancelada` },
          });
        }
        return load(tx, id); // ya cancelada → misma respuesta; inexistente → 404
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
    res.status(201).json(
      await prisma.$transaction(async (tx) => {
        await lockActive(tx, id, { updatedAt: now() });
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
    res.json(
      await prisma.$transaction(async (tx) => {
        await lockActive(tx, id, { updatedAt: now() });
        const where = { id: paymentId, orderId: id };
        const { count } = await tx.payment.updateMany({ where: { ...where, voidedAt: null }, data: { voidedAt: now(), voidReason: reason } });
        if (!count && !(await tx.payment.findFirst({ where, select: { id: true } }))) throw notFound("Abono");
        return load(tx, id);
      }),
    );
  });

  return r;
}
