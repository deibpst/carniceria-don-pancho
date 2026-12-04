import { createHash } from "node:crypto";
import type { Request, Response } from "express";
import { idempotencyKey } from "@don-pancho/contract";
import { profileOf } from "./auth/middleware.js";
import { HttpError, parse } from "./errors.js";
import type { Prisma, PrismaClient } from "./generated/prisma/client.js";

/**
 * Transacción que se aplica una sola vez por `Idempotency-Key`. La llave se reserva antes de escribir: un envío
 * simultáneo espera en la PK a que el primero termine, y si este falla se revierte la reserva (la llave queda libre).
 * Sin cabecera es una transacción normal. `work` devuelve la respuesta ya mapeada (JSON puro): es la que se repite.
 */
export function once<T extends object>(prisma: PrismaClient, req: Request, res: Response, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  const header = req.get("idempotency-key");
  const key = header === undefined ? undefined : parse(idempotencyKey, header);
  return prisma.$transaction(async (tx) => {
    if (key === undefined) return work(tx);
    const where = { profile_key: { profile: profileOf(res), key } };
    const requestHash = createHash("sha256").update(JSON.stringify([req.method, req.originalUrl, req.body])).digest("hex");
    const { count } = await tx.submission.createMany({ data: { ...where.profile_key, requestHash }, skipDuplicates: true });
    if (!count) {
      const prior = await tx.submission.findUniqueOrThrow({ where });
      if (prior.requestHash !== requestHash) {
        throw new HttpError(409, "ENVIO_REPETIDO", "El envío anterior sí se guardó. Revísalo antes de volver a guardar.");
      }
      return prior.response as T;
    }
    const response = await work(tx);
    await tx.submission.update({ where, data: { response: response as Prisma.InputJsonObject } });
    return response;
  });
}
