-- CreateEnum
CREATE TYPE "Profile" AS ENUM ('PRINCIPAL', 'MENUDEO');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "Category" ADD VALUE 'MENUDEO_RES';
ALTER TYPE "Category" ADD VALUE 'MENUDEO_PUERCO';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "openingAmount" DECIMAL(10,2),
ADD COLUMN     "profile" "Profile" NOT NULL DEFAULT 'PRINCIPAL';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "profile" "Profile" NOT NULL DEFAULT 'PRINCIPAL';

-- CreateTable
CREATE TABLE "OrderNote" (
    "id" SERIAL NOT NULL,
    "orderId" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderNote_orderId_idx" ON "OrderNote"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "User_profile_key" ON "User"("profile");

-- AddForeignKey
ALTER TABLE "OrderNote" ADD CONSTRAINT "OrderNote_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

