import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Category } from "../apps/api/src/generated/prisma/client.js";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

// REQUIREMENTS.MD §4. Precio = $ por kg.
const products: [string, Category, number][] = [
  ["Cuarto trasero de becerro", "RES_CARNE", 140],
  ["Cuarto trasero de vaquilla", "RES_CARNE", 130],
  ["Cuarto trasero de vaca", "RES_CARNE", 120],
  ["Cuarto delantero de becerro", "RES_CARNE", 120],
  ["Cuarto delantero de vaquilla", "RES_CARNE", 110],
  ["Cuarto delantero de vaca", "RES_CARNE", 100],
  ["Cabeza de res", "RES_VISCERAS", 60],
  ["Tripas de res", "RES_VISCERAS", 60],
  ["Menudo", "RES_VISCERAS", 60],
  ["Canal de puerco", "PUERCO", 65],
  ["Pollo", "POLLO", 62],
  ["Chorizo", "EMBUTIDOS", 110],
];

// update.md (2026-12-02): perfil de menudeo, $ por kg.
const menudeo: [string, Category, number][] = [
  ["Bistec", "MENUDEO_RES", 200],
  ["Molida", "MENUDEO_RES", 200],
  ["Cocido", "MENUDEO_RES", 130],
  ["Hueso", "MENUDEO_RES", 20],
  ["Menudo", "MENUDEO_RES", 80],
  ["Tripas", "MENUDEO_RES", 90],
  ["Bistec de puerco", "MENUDEO_PUERCO", 100],
  ["Maciza", "MENUDEO_PUERCO", 100],
  ["Freír", "MENUDEO_PUERCO", 80],
  ["Espinazo", "MENUDEO_PUERCO", 60],
];

// shortcut: cada grupo solo se siembra si no tiene ningún producto; no sincroniza cambios, no hay clave única de nombre.
async function seed(label: string, list: typeof products) {
  const categories = [...new Set(list.map(([, category]) => category))];
  if (await prisma.product.count({ where: { category: { in: categories } } })) return console.log(`seed ${label}: ya hay productos, omitido`);
  await prisma.product.createMany({ data: list.map(([name, category, price]) => ({ name, category, price })) });
  console.log(`seed ${label}: ${list.length} productos`);
}
await seed("principal", products);
await seed("menudeo", menudeo);
await prisma.$disconnect();
