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

/** `:id` de la ruta → entero positivo en forma canónica ("7", no "1e1", "0x2", " 7" ni "007"), o 400 VALIDACION. */
export function parseId(raw: string | undefined): number {
  const n = Number(raw);
  if (!/^[1-9]\d*$/.test(raw ?? "") || n > MAX_INT4) throw new HttpError(400, "VALIDACION", "Id inválido");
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

/** Error 4xx de un middleware (http-errors): trae `status` entre 400 y 499. */
const isClientError = (err: unknown): boolean => {
  const status = typeof err === "object" && err !== null ? (err as { status?: unknown }).status : undefined;
  return typeof status === "number" && status >= 400 && status < 500;
};

// Express 5 reenvía aquí los errores de handlers async. Forma única { code, message, details? }.
export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ code: err.code, message: err.message, details: err.details });
  } else if (isClientError(err)) {
    // Errores del parser de body (JSON mal formado, cuerpo demasiado grande, charset no soportado…): el cliente se equivocó, no es 500.
    const message = (err as { type?: string }).type === "entity.parse.failed" ? "JSON inválido" : "Cuerpo inválido";
    res.status(400).json({ code: "VALIDACION", message });
  } else {
    console.error(err);
    res.status(500).json({ code: "INTERNO", message: "Error interno" });
  }
};
