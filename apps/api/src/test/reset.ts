import type { PrismaClient } from "../generated/prisma/client.js";

/** Vacía las tablas de datos, en orden de las FK Restrict. Las notas caen en cascada con la orden. */
export async function resetData(prisma: PrismaClient) {
  await prisma.payment.deleteMany();
  await prisma.animalPiece.deleteMany();
  await prisma.animal.deleteMany();
  await prisma.stockMovement.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.product.deleteMany();
  await prisma.customer.deleteMany();
}
