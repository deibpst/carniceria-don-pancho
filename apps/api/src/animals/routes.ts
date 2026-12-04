import { Router } from "express";
import { animalInput, arrivalInput, type Animal } from "@don-pancho/contract";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { profileOf } from "../auth/middleware.js";
import { HttpError, orNotFound, parse, parseId } from "../errors.js";
import { once } from "../idempotency.js";
import { lockProducts } from "../orders/stock.js";
import { toProduct } from "../products/routes.js";

type Tx = Prisma.TransactionClient;

// Piezas por productId: mismo orden en listados y en la llegada (todas las transacciones bloquean productos en el mismo orden, sin deadlock).
const include = {
  pieces: { include: { product: { select: { name: true } } }, orderBy: { productId: "asc" } },
} satisfies Prisma.AnimalInclude;
type Row = Prisma.AnimalGetPayload<{ include: typeof include }>;

const toAnimal = (a: Row): Animal => ({
  id: a.id,
  name: a.name,
  createdAt: a.createdAt.toISOString(),
  updatedAt: a.updatedAt.toISOString(),
  pieces: a.pieces.map((p) => ({ productId: p.productId, quantity: p.quantity, productName: p.product.name })),
});

/**
 * Candado de fila de los productos (ids ascendentes) ANTES de leer `countsPieces`: PATCH /products/:id (apagar el modo),
 * ajustes y pedidos toman el mismo, así nadie lo cambia entre el chequeo y la escritura. Nunca tomar el de una orden
 * después de este (las órdenes bloquean su fila primero y luego los productos). `lockProducts` falla con la lista vacía.
 */
const lockPieceProducts = (tx: Tx, productIds: number[]) => (productIds.length ? lockProducts(tx, productIds) : undefined);

/** Los productos deben existir (404) y contarse por pieza (400); se lee en la misma transacción que la escritura, tras `lockPieceProducts`. */
async function assertPieceProducts(tx: Tx, productIds: number[]) {
  const found = await tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true, countsPieces: true } });
  const missing = productIds.filter((id) => !found.some((p) => p.id === id));
  if (missing.length) throw new HttpError(404, "NO_ENCONTRADO", "Producto no encontrado", { productIds: missing });
  const bad = found.find((p) => !p.countsPieces);
  if (bad) throw new HttpError(400, "VALIDACION", `El producto "${bad.name}" no se cuenta por pieza`);
}

/** Prisma P2002 (nombre ya usado) → 400 VALIDACION; sin check-then-insert, la restricción única de la BD es la fuente de verdad. */
async function orDuplicateName<T>(op: Promise<T>): Promise<T> {
  try {
    return await op;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new HttpError(400, "VALIDACION", "Ya existe un animal con ese nombre");
    }
    throw e;
  }
}

export function animalsRouter(prisma: PrismaClient): Router {
  const r = Router();

  // Menudeo vende todo por kg: los animales no existen para ese perfil.
  r.use((_req, res, next) => {
    if (profileOf(res) === "MENUDEO") throw new HttpError(404, "NO_ENCONTRADO", "No encontrado");
    next();
  });

  r.get("/", async (_req, res) => {
    res.json((await prisma.animal.findMany({ orderBy: { name: "asc" }, include })).map(toAnimal));
  });

  r.post("/", async (req, res) => {
    const { name, pieces } = parse(animalInput, req.body);
    const created = await orDuplicateName(
      prisma.$transaction(async (tx) => {
        const productIds = pieces.map((p) => p.productId);
        await lockPieceProducts(tx, productIds);
        await assertPieceProducts(tx, productIds);
        return tx.animal.create({ data: { name, pieces: { create: pieces } }, include });
      }),
    );
    res.status(201).json(toAnimal(created));
  });

  // Reemplaza nombre y piezas en una transacción: o queda todo nuevo o todo como estaba.
  r.put("/:id", async (req, res) => {
    const id = parseId(req.params.id);
    const { name, pieces } = parse(animalInput, req.body);
    const updated = await orDuplicateName(
      prisma.$transaction(async (tx) => {
        await orNotFound(tx.animal.update({ where: { id }, data: { name } })); // bloquea la fila; id inexistente → 404
        const productIds = pieces.map((p) => p.productId);
        await lockPieceProducts(tx, productIds); // fila del animal primero, productos después
        await assertPieceProducts(tx, productIds);
        await tx.animalPiece.deleteMany({ where: { animalId: id } });
        await tx.animalPiece.createMany({ data: pieces.map((p) => ({ ...p, animalId: id })) });
        return tx.animal.findUniqueOrThrow({ where: { id }, include });
      }),
    );
    res.json(toAnimal(updated));
  });

  // Llegada: suma quantity × count piezas a cada producto del animal y deja una línea de bitácora por producto.
  r.post("/:id/arrivals", async (req, res) => {
    const id = parseId(req.params.id);
    const { count, note } = parse(arrivalInput, req.body);
    const products = await once(prisma, req, res, async (tx) => {
      const animal = await tx.animal.findUnique({ where: { id }, include });
      if (!animal) throw new HttpError(404, "NO_ENCONTRADO", "Animal no encontrado");
      // Se revalida aquí: el producto pudo dejar de ser por pieza después de armar el animal. Primero el candado, luego se relee.
      const productIds = animal.pieces.map((p) => p.productId);
      await lockPieceProducts(tx, productIds);
      await assertPieceProducts(tx, productIds);
      const text = `Llegada: ${count} × ${animal.name}${note ? ` · ${note}` : ""}`;
      const updated = [];
      for (const p of animal.pieces) {
        const deltaPieces = p.quantity * count;
        updated.push(
          await tx.product.update({
            where: { id: p.productId },
            data: {
              stockPieces: { increment: deltaPieces },
              stockMovements: { create: { deltaPieces, deltaKg: 0, reason: "LLEGADA_ANIMAL", note: text } },
            },
          }),
        );
      }
      return updated.map(toProduct);
    });
    res.json(products);
  });

  return r;
}
