// Olvidó la contraseña: borra al usuario; el siguiente arranque vuelve al primer uso (plan §3.1).
// Uso: bun run auth:reset -- --perfil=principal|menudeo          → solo muestra qué haría
//      bun run auth:reset -- --perfil=principal|menudeo --yes    → borra
// Contra Render: DATABASE_URL=<url externa> bun run auth:reset -- --perfil=… --yes
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../apps/api/src/generated/prisma/client.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Falta DATABASE_URL");
const { host, pathname } = new URL(url); // sin usuario ni contraseña en pantalla
console.log(`BD destino: ${host}${pathname}`);

const perfil = process.argv.find((a) => a.startsWith("--perfil="))?.slice("--perfil=".length);
if (perfil !== "principal" && perfil !== "menudeo") {
  console.log("No se borró nada. Indica --perfil=principal o --perfil=menudeo.");
  process.exit(1);
}

if (!process.argv.includes("--yes")) {
  console.log(`No se borró nada. Repite con --yes para borrar al usuario de ${perfil} y sus tokens.`);
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const { count } = await prisma.user.deleteMany({ where: { profile: perfil === "menudeo" ? "MENUDEO" : "PRINCIPAL" } });
console.log(count ? `Usuario de ${perfil} borrado: se vuelve a crear con su código de activación.` : "No había usuario.");
await prisma.$disconnect();
