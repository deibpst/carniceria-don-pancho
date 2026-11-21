import { Router } from "express";
import { orderInput, orderListQuery, type Order, type OrderInput, type StockShortage } from "@don-pancho/contract";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { HttpError, parse, parseId } from "../errors.js";
import { lineTotal, orderTotal } from "./money.js";
import { stockDelta } from "./stock.js";

type Tx = Prisma.TransactionClient;

export const orderInclude = {
  customer: { select: { name: true } },
  items: { include: { product: { select: { name: true } } }, orderBy: { id: "asc" } },
  payments: { orderBy: [{ paidAt: "asc" }, { id: "asc" }] },
} satisfies Prisma.OrderInclude;
type Row = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

// Mapeo explícito; los totales se calculan aquí, nunca se guardan (P8). Decimal sale con la escala de la columna.
export const toOrder = (o: Row): Order => {
  const lines = o.items.map((i) => lineTotal(i.kg, i.unitPrice));
  const total = orderTotal(lines);
  // Anulados no cuentan. Todo en Decimal: nunca floats al comparar contra el pendiente.
  const paid = o.payments.reduce((sum, p) => (p.voidedAt ? sum : sum.add(p.amount)), new Prisma.Decimal(0));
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
    pending: total.minus(paid).toFixed(2),
    payments: o.payments.map((p) => ({
      id: p.id,
      orderId: p.orderId,
      amount: p.amount.toFixed(2),
      paidAt: p.paidAt.toISOString(),
      note: p.note,
      createdAt: p.createdAt.toISOString(),
      voidedAt: p.voidedAt?.toISOString() ?? null,
      voidReason: p.voidReason,
    })),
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

export function ordersRouter(prisma: PrismaClient): Router {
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
        // `updateMany` condicionado a ACTIVA bloquea la fila: una edición y una cancelación simultáneas se serializan.
        const { count } = await tx.order.updateMany({
          where: { id, status: "ACTIVA" },
          data: { customerId: input.customerId, concept: input.concept },
        });
        if (!count) {
          if (await tx.order.findUnique({ where: { id }, select: { id: true } })) {
            throw new HttpError(409, "ORDEN_CANCELADA", "La orden está cancelada");
          }
          throw notFound("Orden");
        }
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
        return load(tx, id);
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
        }
        return load(tx, id); // ya cancelada → misma respuesta; inexistente → 404
      }),
    );
  });

  return r;
}
