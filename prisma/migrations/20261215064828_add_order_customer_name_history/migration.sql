-- CreateTable
CREATE TABLE "OrderCustomerNameHistory" (
    "id" SERIAL NOT NULL,
    "orderId" INTEGER NOT NULL,
    "previousName" TEXT NOT NULL,
    "newName" TEXT NOT NULL,
    "changedByUserId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderCustomerNameHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderCustomerNameHistory_orderId_idx" ON "OrderCustomerNameHistory"("orderId");

-- CreateIndex
CREATE INDEX "OrderCustomerNameHistory_changedByUserId_idx" ON "OrderCustomerNameHistory"("changedByUserId");

-- AddForeignKey
ALTER TABLE "OrderCustomerNameHistory" ADD CONSTRAINT "OrderCustomerNameHistory_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderCustomerNameHistory" ADD CONSTRAINT "OrderCustomerNameHistory_changedByUserId_fkey" FOREIGN KEY ("changedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
