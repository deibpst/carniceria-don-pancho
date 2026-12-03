import { Router } from "express";
import { customerCreate, customerListQuery, customerUpdate, type Customer } from "@don-pancho/contract";
import { Prisma, type Customer as Row, type PrismaClient } from "../generated/prisma/client.js";
import { profileOf } from "../auth/middleware.js";
import { HttpError, orNotFound, parse, parseId } from "../errors.js";
import { countsFor, pendingByCustomer } from "../orders/payments.js";

// Mapeo explícito: no se filtra deletedAt y las fechas salen en ISO.
export const toCustomer = (c: Row): Customer => ({
  id: c.id,
  name: c.name,
  phone: c.phone,
  createdAt: c.createdAt.toISOString(),
  updatedAt: c.updatedAt.toISOString(),
});

/**
 * Bloquea la fila de un cliente vigente hasta el fin de la transacción; `false` si no existe o está borrado.
 * SHARE: crear órdenes. UPDATE: borrar el cliente o guardar su saldo inicial (uno solo).
 */
export const lockCustomer = async (tx: Prisma.TransactionClient, id: number, mode: "SHARE" | "UPDATE") =>
  (await tx.$queryRaw<unknown[]>`SELECT id FROM "Customer" WHERE id = ${id} AND "deletedAt" IS NULL FOR ${Prisma.raw(mode)}`).length > 0;

export function customersRouter(prisma: PrismaClient): Router {
  const r = Router();

  // q (propuesta, no está en los requisitos): nombre sin importar mayúsculas, o teléfono. Orden por nombre.
  r.get("/", async (req, res) => {
    const q = parse(customerListQuery, req.query).q?.trim();
    const rows = await prisma.customer.findMany({
      where: {
        deletedAt: null,
        ...(q && { OR: [{ name: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }] }),
      },
      orderBy: { name: "asc" },
    });
    const pending = await pendingByCustomer(prisma, countsFor(profileOf(res)));
    res.json(rows.map((c) => ({ ...toCustomer(c), pending: pending.get(c.id)?.toFixed(2) ?? "0.00" })));
  });

  r.post("/", async (req, res) => {
    const row = await prisma.customer.create({ data: parse(customerCreate, req.body) });
    res.status(201).json(toCustomer(row));
  });

  // `deletedAt: null` en el where: un cliente borrado responde 404 (P2025).
  r.patch("/:id", async (req, res) => {
    const where = { id: parseId(req.params.id), deletedAt: null };
    const data = parse(customerUpdate, req.body);
    res.json(toCustomer(await orNotFound(prisma.customer.update({ where, data }))));
  });

  // Un perfil no puede borrar a quien le debe al otro; el aviso no revela montos.
  r.delete("/:id", async (req, res) => {
    const id = parseId(req.params.id);
    const profile = profileOf(res);
    await prisma.$transaction(async (tx) => {
      if (!(await lockCustomer(tx, id, "UPDATE"))) throw new HttpError(404, "NO_ENCONTRADO", "No encontrado");
      const owed = await pendingByCustomer(tx, { customerId: id, openingAmount: null, profile: { not: profile } });
      if (owed.get(id)?.gt(0)) {
        throw new HttpError(409, "SALDO_EN_OTRO_PERFIL", "No se puede borrar: el cliente tiene saldo pendiente en órdenes del otro perfil");
      }
      await tx.customer.update({ where: { id }, data: { deletedAt: new Date() } });
    });
    res.status(204).end();
  });

  return r;
}
