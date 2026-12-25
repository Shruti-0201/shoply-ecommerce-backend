-- CreateTable
CREATE TABLE "StoreSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "storeName" TEXT NOT NULL DEFAULT 'Shoply',
    "supportEmail" TEXT,
    "supportPhone" TEXT,
    "storeAddress" TEXT,
    "deliveryFee" INTEGER NOT NULL DEFAULT 99,
    "freeDeliveryThreshold" INTEGER NOT NULL DEFAULT 1000,
    "enabledPaymentMethods" "PaymentMethod"[] DEFAULT ARRAY['COD', 'UPI', 'CARD']::"PaymentMethod"[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreSettings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StoreSettings_singleton_id_check" CHECK ("id" = 1),
    CONSTRAINT "StoreSettings_deliveryFee_nonnegative_check" CHECK ("deliveryFee" >= 0),
    CONSTRAINT "StoreSettings_freeDeliveryThreshold_nonnegative_check" CHECK ("freeDeliveryThreshold" >= 0),
    CONSTRAINT "StoreSettings_enabledPaymentMethods_nonempty_check" CHECK (cardinality("enabledPaymentMethods") >= 1)
);

-- Initialize the singleton default settings record safely without overwriting existing values
INSERT INTO "StoreSettings" (
    "id",
    "storeName",
    "deliveryFee",
    "freeDeliveryThreshold",
    "enabledPaymentMethods",
    "updatedAt"
)
VALUES (
    1,
    'Shoply',
    99,
    1000,
    ARRAY['COD', 'UPI', 'CARD']::"PaymentMethod"[],
    CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;
