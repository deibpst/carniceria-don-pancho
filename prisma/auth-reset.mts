// Olvidó la contraseña: borra al usuario; el siguiente arranque vuelve al primer uso (plan §3.1).
// Uso: bun run auth:reset            → solo muestra qué BD tocaría
//      bun run auth:reset -- --yes   → borra
// Contra Render: DATABASE_URL=<url externa> bun run auth:reset -- --yes
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../apps/api/src/generated/prisma/client.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Falta DATABASE_URL");
const { host, pathname } = new URL(url); // sin usuario ni contraseña en pantalla
console.log(`BD destino: ${host}${pathname}`);

if (!process.argv.includes("--yes")) {
  console.log("No se borró nada. Repite con --yes para borrar al usuario y sus tokens.");
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const { count } = await prisma.user.deleteMany();
console.log(count ? "Usuario borrado: el siguiente acceso pide primer uso." : "No había usuario.");
await prisma.$disconnect();
