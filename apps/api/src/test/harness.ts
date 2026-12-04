import type { AddressInfo } from "node:net";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { createApp } from "../app.js";
import { TEST_DB_URL } from "./env.js";

export const JWT_SECRET = "test-jwt-secret";
export const SETUP_CODE = "codigo-de-prueba";
export const SETUP_CODE_MENUDEO = "codigo-de-menudeo";

/** Forma laxa de las respuestas de la API; cada test aserta los campos que le importan. */
export interface Body {
  token?: string;
  configured?: boolean;
  code?: string;
  message?: string;
  details?: unknown;
}
export interface Res {
  status: number;
  body: Body;
}

/** Levanta la API contra la BD de pruebas en un puerto libre. */
export async function startTestApi(opts: { setupCode?: string | undefined; setupCodeMenudeo?: string | undefined; now?: () => Date } = { setupCode: SETUP_CODE }) {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: TEST_DB_URL }) });
  const server = createApp({ prisma, jwtSecret: JWT_SECRET, setupCode: opts.setupCode, setupCodeMenudeo: opts.setupCodeMenudeo, ...(opts.now && { now: opts.now }) }).listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function call(method: string, path: string, body?: unknown, token?: string, key?: string): Promise<Res> {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body !== undefined && { "content-type": "application/json" }), ...(token && { authorization: `Bearer ${token}` }), ...(key !== undefined && { "idempotency-key": key }) },
      body: typeof body === "string" ? body : body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : {} };
  }

  /** Deja un único usuario dueño y devuelve su token (para rutas protegidas). */
  async function ownerToken(): Promise<string> {
    await prisma.user.deleteMany();
    const r = await call("POST", "/auth/setup", { setupCode: SETUP_CODE, user: "don", password: "clave1234" });
    return r.body.token!;
  }

  /** Agrega el usuario de menudeo (la app debe tener `setupCodeMenudeo`) y devuelve su token. */
  async function menudeoToken(): Promise<string> {
    const r = await call("POST", "/auth/setup", { setupCode: SETUP_CODE_MENUDEO, user: "menudeo", password: "clave1234" });
    return r.body.token!;
  }

  return {
    prisma,
    menudeoToken,
    call,
    ownerToken,
    async close() {
      await new Promise((r) => server.close(r));
      await prisma.$disconnect();
    },
  };
}
