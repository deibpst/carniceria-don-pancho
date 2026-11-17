/*
  Warnings:

  - You are about to drop the column `deletedAt` on the `Product` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "Product_category_deletedAt_idx";

-- AlterTable
ALTER TABLE "Product" DROP COLUMN "deletedAt";

-- CreateIndex
CREATE INDEX "Product_category_idx" ON "Product"("category");
