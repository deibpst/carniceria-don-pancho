import express from "express";
import type { PrismaClient } from "./generated/prisma/client.js";
import { authRouter } from "./auth/routes.js";
import { errorHandler } from "./errors.js";

export interface AppDeps {
  prisma: PrismaClient;
  jwtSecret: string;
  setupCode: string | undefined;
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.use(express.json());
  app.get("/health", (_req, res) => res.json({ ok: true }));
  app.use("/auth", authRouter(deps));
  // Rutas siguientes: `app.use(requireAuth(deps))` antes de montarlas (todas exigen Bearer).
  app.use(errorHandler);
  return app;
}
