import { randomInt } from "node:crypto";
import { Router } from "express";
import { accountUpdate, loginInput, setupInput } from "@don-pancho/contract";
import { Prisma, type User } from "../generated/prisma/client.js";
import { HttpError, parse } from "../errors.js";
import { requireAuth, type AuthDeps } from "./middleware.js";
import { hashPassword, verifyPassword } from "./password.js";
import { checkSetupCode } from "./setupCode.js";
import { signToken } from "./token.js";

const badLogin = () => new HttpError(401, "NO_AUTENTICADO", "Usuario o contraseña incorrectos");
// Hash de relleno: login con usuario inexistente igual paga el costo de scrypt (no filtra si el usuario existe por tiempo).
const dummyHash = hashPassword("relleno");

export function authRouter(deps: AuthDeps & { setupCode: string | undefined }): Router {
  const { prisma, jwtSecret, setupCode } = deps;
  const r = Router();

  r.get("/status", async (_req, res) => {
    res.json({ configured: (await prisma.user.count()) > 0 });
  });

  r.post("/setup", async (req, res) => {
    const input = parse(setupInput, req.body);
    // Con usuario creado siempre 409, antes de mirar el código: no revela si era bueno.
    if ((await prisma.user.count()) > 0) throw alreadyConfigured();
    if (!checkSetupCode(input.setupCode, setupCode)) throw new HttpError(403, "CODIGO_INVALIDO", "Código inválido");
    const passwordHash = await hashPassword(input.password);
    try {
      // id por defecto = 1: si dos setups llegan a la vez, la PK hace fallar al segundo (P2002).
      // tokenVersion inicial aleatorio: tras `auth:reset` (se borra la fila) los tokens de la cuenta anterior no vuelven a valer.
      // Tope 2^30 deja margen para los incrementos (Int4).
      const tokenVersion = randomInt(2 ** 30);
      const user = await prisma.user.create({ data: { username: input.user, passwordHash, tokenVersion } });
      res.json({ token: signToken(user.tokenVersion, jwtSecret) });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw alreadyConfigured();
      throw e;
    }
  });

  r.post("/login", async (req, res) => {
    const input = parse(loginInput, req.body);
    const user = await prisma.user.findUnique({ where: { username: input.user } });
    const ok = await verifyPassword(input.password, user?.passwordHash ?? (await dummyHash));
    if (!user || !ok) throw badLogin();
    res.json({ token: signToken(user.tokenVersion, jwtSecret) });
  });

  r.patch("/account", requireAuth(deps), async (req, res) => {
    const input = parse(accountUpdate, req.body);
    const current = res.locals.user as User;
    if (!(await verifyPassword(input.currentPassword, current.passwordHash))) {
      throw new HttpError(403, "CONTRASENA_INCORRECTA", "Contraseña actual incorrecta");
    }
    const updated = await prisma.user.update({
      where: { id: 1 },
      data: {
        ...(input.user !== undefined && { username: input.user }),
        ...(input.newPassword !== undefined && { passwordHash: await hashPassword(input.newPassword) }),
        tokenVersion: { increment: 1 }, // invalida los tokens anteriores (P20)
      },
    });
    res.json({ token: signToken(updated.tokenVersion, jwtSecret) });
  });

  return r;
}

const alreadyConfigured = () => new HttpError(409, "YA_CONFIGURADO", "La cuenta ya está configurada");
