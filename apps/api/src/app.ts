import express from "express";
import type { PrismaClient } from "./generated/prisma/client.js";
import { animalsRouter } from "./animals/routes.js";
import { requireAuth } from "./auth/middleware.js";
import { authRouter } from "./auth/routes.js";
import { customersRouter } from "./customers/routes.js";
import { errorHandler } from "./errors.js";
import { ordersRouter } from "./orders/routes.js";
import { productsRouter } from "./products/routes.js";
import { statementRouter } from "./statement/routes.js";

export interface AppDeps {
  prisma: PrismaClient;
  jwtSecret: string;
  setupCode: string | undefined;
  /** Código de activación de la cuenta de menudeo. */
  setupCodeMenudeo?: string | undefined;
  /** Reloj; solo se inyecta en tests (estado de cuenta, abonos). */
  now?: () => Date;
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.use(express.json());
  app.get("/health", (_req, res) => res.json({ ok: true }));
  app.use("/auth", authRouter(deps));
  // Todo lo que sigue exige Bearer (las rutas públicas están arriba).
  app.use(requireAuth(deps));
  const now = deps.now ?? (() => new Date());
  app.use("/customers", customersRouter(deps.prisma));
  app.use("/customers", statementRouter(deps.prisma, now));
  app.use("/products", productsRouter(deps.prisma));
  app.use("/orders", ordersRouter(deps.prisma, now));
  app.use("/animals", animalsRouter(deps.prisma));
  app.use(errorHandler);
  return app;
}
