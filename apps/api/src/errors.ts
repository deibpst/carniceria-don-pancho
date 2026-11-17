import type { ErrorRequestHandler } from "express";
import type { ApiError } from "@don-pancho/contract";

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

// Express 5 reenvía aquí los errores de handlers async. Forma única { code, message, details? }.
export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ code: err.code, message: err.message, details: err.details });
  } else if (typeof err === "object" && err !== null && (err as { type?: string }).type === "entity.parse.failed") {
    res.status(400).json({ code: "VALIDACION", message: "JSON inválido" });
  } else {
    console.error(err);
    // El contrato (errorCode) no define código para 500: queda sin `code` hasta que el usuario decida.
    res.status(500).json({ message: "Error interno" });
  }
};
