-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "appliedDeliveryFee" DECIMAL(10,2),
ADD COLUMN     "appliedFreeDeliveryThreshold" DECIMAL(10,2);

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "cancelledQuantity" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "OrderItemCancellationHistory" (
    "id" SERIAL NOT NULL,
    "orderId" INTEGER NOT NULL,
    "orderItemId" INTEGER NOT NULL,
    "productId" INTEGER NOT NULL,
    "productNameSnapshot" TEXT NOT NULL,
    "unitPrice" DECIMAL(10,2) NOT NULL,
    "cancelledQuantity" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "changedByUserId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderItemCancellationHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderItemCancellationHistory_orderId_idx" ON "OrderItemCancellationHistory"("orderId");

-- CreateIndex
CREATE INDEX "OrderItemCancellationHistory_orderItemId_idx" ON "OrderItemCancellationHistory"("orderItemId");

-- CreateIndex
CREATE INDEX "OrderItemCancellationHistory_productId_idx" ON "OrderItemCancellationHistory"("productId");

-- CreateIndex
CREATE INDEX "OrderItemCancellationHistory_changedByUserId_idx" ON "OrderItemCancellationHistory"("changedByUserId");

-- AddForeignKey
ALTER TABLE "OrderItemCancellationHistory" ADD CONSTRAINT "OrderItemCancellationHistory_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItemCancellationHistory" ADD CONSTRAINT "OrderItemCancellationHistory_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItemCancellationHistory" ADD CONSTRAINT "OrderItemCancellationHistory_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItemCancellationHistory" ADD CONSTRAINT "OrderItemCancellationHistory_changedByUserId_fkey" FOREIGN KEY ("changedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
