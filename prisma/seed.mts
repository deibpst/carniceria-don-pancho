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

// shortcut: solo siembra si la tabla está vacía; no sincroniza cambios, no hay clave única de nombre.
if ((await prisma.product.count()) === 0) {
  await prisma.product.createMany({ data: products.map(([name, category, price]) => ({ name, category, price })) });
  console.log(`seed: ${products.length} productos`);
} else console.log("seed: ya hay productos, omitido");
await prisma.$disconnect();
