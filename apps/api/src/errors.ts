import type { ErrorRequestHandler } from "express";
import type { ApiError } from "@don-pancho/contract";
import { Prisma } from "./generated/prisma/client.js";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiError["code"],
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/** Valida con un esquema del contrato (zod); falla → 400 VALIDACION. */
export function parse<T>(
  schema: { safeParse(d: unknown): { success: true; data: T } | { success: false; error: { issues: unknown[] } } },
  data: unknown,
): T {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpError(400, "VALIDACION", "Datos inválidos", r.error.issues);
  return r.data;
}

const MAX_INT4 = 2_147_483_647; // los id son Int de Postgres

/** `:id` de la ruta → entero positivo, o 400 VALIDACION. */
export function parseId(raw: string | undefined): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > MAX_INT4) throw new HttpError(400, "VALIDACION", "Id inválido");
  return n;
}

/** Prisma P2025 (registro a actualizar no existe, o ya está borrado) → 404 NO_ENCONTRADO. */
export async function orNotFound<T>(op: Promise<T>): Promise<T> {
  try {
    return await op;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") {
      throw new HttpError(404, "NO_ENCONTRADO", "No encontrado");
    }
    throw e;
  }
}

// Express 5 reenvía aquí los errores de handlers async. Forma única { code, message, details? }.
export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ code: err.code, message: err.message, details: err.details });
  } else if (typeof err === "object" && err !== null && (err as { type?: string }).type === "entity.parse.failed") {
    res.status(400).json({ code: "VALIDACION", message: "JSON inválido" });
  } else {
    console.error(err);
    res.status(500).json({ code: "INTERNO", message: "Error interno" });
  }
};
