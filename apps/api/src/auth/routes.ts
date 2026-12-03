import { randomInt } from "node:crypto";
import { Router } from "express";
import { accountUpdate, loginInput, setupInput, type Profile } from "@don-pancho/contract";
import { Prisma, type User } from "../generated/prisma/client.js";
import { HttpError, parse } from "../errors.js";
import { profileOf, requireAuth, type AuthDeps } from "./middleware.js";
import { hashPassword, verifyPassword } from "./password.js";
import { checkSetupCode } from "./setupCode.js";
import { signToken } from "./token.js";

const badLogin = () => new HttpError(401, "NO_AUTENTICADO", "Usuario o contraseña incorrectos");
// Hash de relleno: login con usuario inexistente igual paga el costo de scrypt (no filtra si el usuario existe por tiempo).
const dummyHash = hashPassword("relleno");

/** Id fijo por perfil: la PK impide dos usuarios del mismo perfil. */
const userId: Record<Profile, number> = { PRINCIPAL: 1, MENUDEO: 2 };

export function authRouter(deps: AuthDeps & { setupCode: string | undefined; setupCodeMenudeo?: string | undefined }): Router {
  const { prisma, jwtSecret } = deps;
  const codes: [Profile, string | undefined][] = [["PRINCIPAL", deps.setupCode], ["MENUDEO", deps.setupCodeMenudeo]];
  const r = Router();

  /** `available`: perfiles sin usuario cuyo código está configurado. */
  const accounts = async () => {
    const taken = (await prisma.user.findMany({ select: { profile: true } })).map((u) => u.profile);
    return { configured: taken.length > 0, available: codes.filter(([p, code]) => code && !taken.includes(p)) };
  };

  const token = (u: User) => ({ token: signToken(u.tokenVersion, jwtSecret, u.id) });

  r.get("/status", async (_req, res) => {
    const { configured, available } = await accounts();
    res.json({ configured, canSetup: available.length > 0 });
  });

  r.post("/setup", async (req, res) => {
    const input = parse(setupInput, req.body);
    const { configured, available } = await accounts();
    // Sin cuentas por crear, 409 antes de mirar el código: no revela si era bueno.
    if (configured && !available.length) throw alreadyConfigured();
    const profile = available.find(([, code]) => checkSetupCode(input.setupCode, code))?.[0];
    if (!profile) throw new HttpError(403, "CODIGO_INVALIDO", "Código inválido");
    const passwordHash = await hashPassword(input.password);
    try {
      // Dos setups del mismo perfil a la vez: la PK hace fallar al segundo (P2002).
      // tokenVersion inicial aleatorio: tras `auth:reset` (se borra la fila) los tokens de la cuenta anterior no vuelven a valer.
      // Tope 2^30 deja margen para los incrementos (Int4).
      const data = { id: userId[profile], profile, username: input.user, passwordHash, tokenVersion: randomInt(2 ** 30) };
      res.json(token(await prisma.user.create({ data })));
    } catch (e) {
      if (!isDuplicate(e)) throw e;
      throw (await prisma.user.count({ where: { profile } })) ? alreadyConfigured() : duplicateUser();
    }
  });

  r.get("/me", requireAuth(deps), (_req, res) => {
    res.json({ profile: profileOf(res) });
  });

  r.post("/login", async (req, res) => {
    const input = parse(loginInput, req.body);
    const user = await prisma.user.findUnique({ where: { username: input.user } });
    const ok = await verifyPassword(input.password, user?.passwordHash ?? (await dummyHash));
    if (!user || !ok) throw badLogin();
    res.json(token(user));
  });

  r.patch("/account", requireAuth(deps), async (req, res) => {
    const input = parse(accountUpdate, req.body);
    const current = res.locals.user as User;
    if (!(await verifyPassword(input.currentPassword, current.passwordHash))) {
      throw new HttpError(403, "CONTRASENA_INCORRECTA", "Contraseña actual incorrecta");
    }
    const data = {
      ...(input.user !== undefined && { username: input.user }),
      ...(input.newPassword !== undefined && { passwordHash: await hashPassword(input.newPassword) }),
      tokenVersion: { increment: 1 }, // invalida los tokens anteriores (P20)
    };
    try {
      res.json(token(await prisma.user.update({ where: { id: current.id }, data })));
    } catch (e) {
      throw isDuplicate(e) ? duplicateUser() : e;
    }
  });

  return r;
}

const isDuplicate = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
const duplicateUser = () => new HttpError(400, "VALIDACION", "Ese usuario ya existe");
const alreadyConfigured = () => new HttpError(409, "YA_CONFIGURADO", "La cuenta ya está configurada");
