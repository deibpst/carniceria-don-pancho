import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import { PrismaPg } from "@prisma/adapter-pg";
import { createApp } from "./app.js";
import { PrismaClient } from "./generated/prisma/client.js";
import { serveWeb } from "./web.js";

// En desarrollo las variables vienen de ../../.env; en Render ya están definidas y no hay archivo.
const envFile = new URL("../../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { DATABASE_URL, JWT_SECRET, SETUP_CODE, SETUP_CODE_MENUDEO } = process.env;
if (!DATABASE_URL || !JWT_SECRET) throw new Error("Faltan DATABASE_URL o JWT_SECRET");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: DATABASE_URL }) });
const port = Number(process.env.PORT ?? 3000);

// Mismo origen que la web (P49): la API cuelga de /api y, si la web está compilada, se sirve desde aquí.
const root = express();
root.use("/api", createApp({ prisma, jwtSecret: JWT_SECRET, setupCode: SETUP_CODE || undefined, setupCodeMenudeo: SETUP_CODE_MENUDEO || undefined }));
const webDir = fileURLToPath(new URL("../../web/dist", import.meta.url));
if (existsSync(webDir)) serveWeb(root, webDir);
root.listen(port, () => console.log(`api on :${port}`));
