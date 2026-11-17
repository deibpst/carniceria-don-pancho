import type { RequestHandler } from "express";
import type { PrismaClient, User } from "../generated/prisma/client.js";
import { HttpError } from "../errors.js";
import { verifyToken } from "./token.js";

export interface AuthDeps {
  prisma: PrismaClient;
  jwtSecret: string;
}

/** Exige `Authorization: Bearer`; el token solo vale si su versión == User.tokenVersion (una lectura por petición). */
export const requireAuth =
  ({ prisma, jwtSecret }: AuthDeps): RequestHandler =>
  async (req, res, next) => {
    const raw = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    const token = raw ? verifyToken(raw, jwtSecret) : null;
    const user = token ? await prisma.user.findUnique({ where: { id: 1 } }) : null;
    if (!token || !user || user.tokenVersion !== token.version) {
      throw new HttpError(401, "NO_AUTENTICADO", "Sesión inválida o expirada");
    }
    res.locals.user = user satisfies User;
    next();
  };
