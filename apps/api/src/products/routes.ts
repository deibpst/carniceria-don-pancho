import { Router } from "express";
import {
  productCreate,
  productListQuery,
  productUpdate,
  stockAdjustInput,
  type Product,
} from "@don-pancho/contract";
import type { Product as Row, PrismaClient } from "../generated/prisma/client.js";
import { HttpError, orNotFound, parse, parseId } from "../errors.js";

// Mapeo explícito: no se filtra deletedAt; Decimal sale como string con la escala de la columna (2 y 3).
const toProduct = (p: Row): Product => ({
  id: p.id,
  name: p.name,
  category: p.category,
  price: p.price.toFixed(2),
  stockKg: p.stockKg.toFixed(3),
  createdAt: p.createdAt.toISOString(),
  updatedAt: p.updatedAt.toISOString(),
});

export function productsRouter(prisma: PrismaClient): Router {
  const r = Router();

  // Orden (propuesta, no está en los requisitos): categoría en el orden del enum (Res, Puerco, Pollo, Embutidos) y luego nombre.
  r.get("/", async (req, res) => {
    const { category } = parse(productListQuery, req.query);
    const rows = await prisma.product.findMany({
      where: { deletedAt: null, ...(category && { category }) },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    });
    res.json(rows.map(toProduct));
  });

  r.post("/", async (req, res) => {
    const row = await prisma.product.create({ data: parse(productCreate, req.body) });
    res.status(201).json(toProduct(row));
  });

  // `deletedAt: null` en el where: un producto borrado responde 404 (P2025).
  r.patch("/:id", async (req, res) => {
    const where = { id: parseId(req.params.id), deletedAt: null };
    const data = parse(productUpdate, req.body);
    res.json(toProduct(await orNotFound(prisma.product.update({ where, data }))));
  });

  r.delete("/:id", async (req, res) => {
    const where = { id: parseId(req.params.id), deletedAt: null };
    await orNotFound(prisma.product.update({ where, data: { deletedAt: new Date() } }));
    res.status(204).end();
  });

  // Un solo UPDATE con escritura anidada: stock (incremento atómico en BD) y bitácora van juntos o no van.
  r.post("/:id/stock-adjust", async (req, res) => {
    const where = { id: parseId(req.params.id), deletedAt: null };
    const { deltaKg, note } = parse(stockAdjustInput, req.body);
    const data = {
      stockKg: { increment: deltaKg },
      stockMovements: { create: { deltaKg, reason: "AJUSTE_MANUAL" as const, note } },
    };
    res.json(toProduct(await orNotFound(prisma.product.update({ where, data }))));
  });

  // Último precio en cualquier orden ACTIVA (P12). Una consulta: existencia del producto + línea más reciente.
  r.get("/:id/last-price", async (req, res) => {
    const row = await prisma.product.findFirst({
      where: { id: parseId(req.params.id), deletedAt: null },
      select: {
        orderItems: {
          where: { order: { status: "ACTIVA" } },
          orderBy: [{ orderId: "desc" }, { id: "desc" }],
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
