import { existsSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { createApp } from "./app.js";
import { PrismaClient } from "./generated/prisma/client.js";

// En desarrollo las variables vienen de ../../.env; en Render ya están definidas y no hay archivo.
const envFile = new URL("../../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { DATABASE_URL, JWT_SECRET, SETUP_CODE } = process.env;
if (!DATABASE_URL || !JWT_SECRET) throw new Error("Faltan DATABASE_URL o JWT_SECRET");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: DATABASE_URL }) });
const port = Number(process.env.PORT ?? 3000);
createApp({ prisma, jwtSecret: JWT_SECRET, setupCode: SETUP_CODE || undefined }).listen(port, () =>
  console.log(`api on :${port}`),
);
