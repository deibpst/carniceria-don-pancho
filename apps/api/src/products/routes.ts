import { Router } from "express";
import {
  productCreate,
  productListQuery,
  productUpdate,
  stockAdjustInput,
  type Product,
  profileCategories,
  type Category,
  type Profile,
} from "@don-pancho/contract";
import { Prisma, type Product as Row, type PrismaClient } from "../generated/prisma/client.js";
import { profileOf } from "../auth/middleware.js";
import { HttpError, orNotFound, parse, parseId } from "../errors.js";
import { once } from "../idempotency.js";
import { lockProducts } from "../orders/stock.js";

type Tx = Prisma.TransactionClient;

// Mapeo explícito; Decimal sale como string con la escala de la columna (2 y 3).
export const toProduct = (p: Row): Product => ({
  id: p.id,
  name: p.name,
  category: p.category,
  price: p.price.toFixed(2),
  stockKg: p.stockKg.toFixed(3),
  countsPieces: p.countsPieces,
  stockPieces: p.stockPieces,
  createdAt: p.createdAt.toISOString(),
  updatedAt: p.updatedAt.toISOString(),
});

const INT4_MAX = 2_147_483_647;

const ownedBy = (profile: Profile) => ({ category: { in: profileCategories[profile] } });

/** Un producto del otro perfil no existe para este. Su categoría no cruza de perfil, así que basta revisarlo antes de escribir. */
async function assertOwn(prisma: PrismaClient, id: number, profile: Profile) {
  if (!(await prisma.product.findFirst({ where: { id, ...ownedBy(profile) }, select: { id: true } }))) {
    throw new HttpError(404, "NO_ENCONTRADO", "No encontrado");
  }
}

/** Lo que cada perfil puede guardar: solo sus categorías; en menudeo todo se vende por kg. */
function assertAllowed(profile: Profile, data: { category?: Category | undefined; countsPieces?: boolean | undefined }) {
  if (data.category && !profileCategories[profile].includes(data.category)) throw new HttpError(400, "VALIDACION", "Esa categoría no es de tu perfil");
  if (profile === "MENUDEO" && data.countsPieces) throw new HttpError(400, "VALIDACION", "En menudeo todo se vende por kg");
}

/**
 * Cambiar el modo (por kg ↔ por pieza) exige stock 0 en la unidad ACTUAL (nunca se reinicia nada en silencio);
 * apagarlo también se bloquea si el producto es pieza de un animal, y ese aviso va primero: ajustar el
 * stock a 0 no lo arregla. Pedir el modo que ya tiene no hace nada.
 * Bloquea la fila: pedidos, ajustes y este cambio del mismo producto se serializan.
 */
async function assertModeChange(tx: Tx, id: number, next: boolean) {
  await lockProducts(tx, [id]);
  const cur = await tx.product.findUnique({ where: { id } });
  if (!cur || cur.countsPieces === next) return; // inexistente: el update siguiente da 404
  if (!next && (await tx.animalPiece.count({ where: { productId: id } }))) {
    throw new HttpError(409, "PRODUCTO_EN_ANIMAL", "No se puede dejar de contar por pieza: el producto es pieza de un animal");
  }
  if (cur.countsPieces ? cur.stockPieces !== 0 : !cur.stockKg.isZero()) {
    throw new HttpError(409, "MODO_CON_STOCK", "Ajusta el stock a 0 antes de cambiar el modo");
  }
}

/** Producto por pieza: sus kg son un resto de órdenes anteriores y solo se pueden llevar hacia 0 (sin cruzarlo ni alejarse). */
function assertTowardZero(stockKg: Prisma.Decimal, deltaKg: Prisma.Decimal) {
  if (stockKg.isZero()) throw new HttpError(400, "VALIDACION", "El producto se cuenta por pieza: ajusta en piezas");
  if (deltaKg.isNegative() === stockKg.isNegative() || deltaKg.abs().gt(stockKg.abs())) {
    throw new HttpError(400, "VALIDACION", `Los kg de órdenes anteriores (${stockKg.toFixed(3)}) solo se pueden ajustar hacia 0`);
  }
}

export function productsRouter(prisma: PrismaClient): Router {
  const r = Router();

  // Orden (propuesta, no está en los requisitos): categoría en el orden del enum (Res, Puerco, Pollo, Embutidos) y luego nombre.
  r.get("/", async (req, res) => {
    const { category } = parse(productListQuery, req.query);
    const rows = await prisma.product.findMany({
      where: { AND: [ownedBy(profileOf(res)), category ? { category } : {}] },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    });
    res.json(rows.map(toProduct));
  });

  r.post("/", async (req, res) => {
    const data = parse(productCreate, req.body);
    assertAllowed(profileOf(res), data);
    const row = await prisma.product.create({ data });
    res.status(201).json(toProduct(row));
  });

  // Id inexistente → P2025 → 404. Cambiar `countsPieces` revisa y actualiza bajo el bloqueo de la fila: ningún pedido ni ajuste se cuela en medio.
  r.patch("/:id", async (req, res) => {
    const id = parseId(req.params.id);
    const data = parse(productUpdate, req.body);
    await assertOwn(prisma, id, profileOf(res));
    assertAllowed(profileOf(res), data);
    res.json(
      toProduct(
        await orNotFound(
          prisma.$transaction(async (tx) => {
            if (data.countsPieces !== undefined) await assertModeChange(tx, id, data.countsPieces);
            return tx.product.update({ where: { id }, data });
          }),
        ),
      ),
    );
  });

  // Bajo bloqueo de fila: el modo no cambia a mitad del ajuste y el chequeo "hacia 0" y el incremento no tienen carrera. Bitácora en la misma transacción.
  r.post("/:id/stock-adjust", async (req, res) => {
    const id = parseId(req.params.id);
    const { deltaKg, deltaPieces, note } = parse(stockAdjustInput, req.body);
    // stockPieces y deltaPieces son Int32 en la BD: un valor fuera de rango sería un 500.
    if (deltaPieces !== undefined && Math.abs(deltaPieces) > INT4_MAX) throw new HttpError(400, "VALIDACION", "El cambio en piezas es demasiado grande");
    await assertOwn(prisma, id, profileOf(res));
    res.json(
      await once(prisma, req, res, async (tx) => {
        await lockProducts(tx, [id]);
        const cur = await tx.product.findUnique({ where: { id } });
        if (!cur) throw new HttpError(404, "NO_ENCONTRADO", "No encontrado");
        if (deltaPieces !== undefined) {
          if (!cur.countsPieces) throw new HttpError(400, "VALIDACION", "El producto se cuenta por kg: ajusta en kg");
          const next = cur.stockPieces + deltaPieces;
          if (next > INT4_MAX || next < -INT4_MAX - 1) throw new HttpError(400, "VALIDACION", "El ajuste deja las piezas fuera del rango permitido");
          return toProduct(
            await tx.product.update({
              where: { id },
              data: {
                stockPieces: { increment: deltaPieces },
                stockMovements: { create: { deltaKg: 0, deltaPieces, reason: "AJUSTE_MANUAL", note } },
              },
            }),
          );
        }
        if (cur.countsPieces) assertTowardZero(cur.stockKg, new Prisma.Decimal(deltaKg!));
        return toProduct(
          await tx.product.update({
            where: { id },
            data: {
              stockKg: { increment: deltaKg! },
              stockMovements: { create: { deltaKg: deltaKg!, reason: "AJUSTE_MANUAL", note } },
            },
          }),
        );
      }),
    );
  });

  // Último precio en cualquier orden ACTIVA (P12). Una consulta: existencia del producto + línea más reciente.
  r.get("/:id/last-price", async (req, res) => {
    const row = await prisma.product.findFirst({
      where: { id: parseId(req.params.id), ...ownedBy(profileOf(res)) },
      select: {
        orderItems: {
          where: { order: { status: "ACTIVA" } },
          // Por fecha de la orden (se pueden capturar notas viejas); el id solo desempata.
          orderBy: [{ order: { createdAt: "desc" } }, { orderId: "desc" }, { id: "desc" }],
          take: 1,
          select: { unitPrice: true, orderId: true, order: { select: { createdAt: true } } },
        },
      },
    });
    if (!row) throw new HttpError(404, "NO_ENCONTRADO", "No encontrado");
    const last = row.orderItems[0];
    res.json(
      last
        ? { unitPrice: last.unitPrice.toFixed(2), orderId: last.orderId, createdAt: last.order.createdAt.toISOString() }
        : null, // el contrato exige JSON `null`, no cuerpo vacío
    );
  });

  return r;
}
