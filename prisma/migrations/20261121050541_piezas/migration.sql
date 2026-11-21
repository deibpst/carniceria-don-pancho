-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "pieces" INTEGER;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "countsPieces" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "stockPieces" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "deltaPieces" INTEGER NOT NULL DEFAULT 0;
