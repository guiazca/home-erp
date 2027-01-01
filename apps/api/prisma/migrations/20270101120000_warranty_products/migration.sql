-- Warranties of products the household owns (ADR-0065). Additive: new tables only.

-- CreateEnum
CREATE TYPE "finance"."WarrantyKind" AS ENUM ('LEGAL', 'MANUFACTURER', 'EXTENDED');

-- CreateTable
CREATE TABLE "finance"."warranty_products" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "brand" TEXT,
    "model" TEXT,
    "storeName" TEXT,
    "purchaseDate" DATE,
    "deliveryDate" DATE,
    "notes" TEXT,
    "transactionId" UUID,
    "invoiceFileId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "warranty_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance"."warranties" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "kind" "finance"."WarrantyKind" NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "warranties_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "warranty_products_householdId_name_idx" ON "finance"."warranty_products"("householdId", "name");

-- CreateIndex
CREATE INDEX "warranty_products_transactionId_idx" ON "finance"."warranty_products"("transactionId");

-- CreateIndex
CREATE INDEX "warranty_products_invoiceFileId_idx" ON "finance"."warranty_products"("invoiceFileId");

-- CreateIndex
CREATE INDEX "warranties_householdId_endDate_idx" ON "finance"."warranties"("householdId", "endDate");

-- CreateIndex
CREATE INDEX "warranties_productId_idx" ON "finance"."warranties"("productId");

-- AddForeignKey
ALTER TABLE "finance"."warranty_products" ADD CONSTRAINT "warranty_products_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."warranty_products" ADD CONSTRAINT "warranty_products_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "finance"."transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."warranty_products" ADD CONSTRAINT "warranty_products_invoiceFileId_fkey" FOREIGN KEY ("invoiceFileId") REFERENCES "core"."file_objects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."warranties" ADD CONSTRAINT "warranties_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance"."warranties" ADD CONSTRAINT "warranties_productId_fkey" FOREIGN KEY ("productId") REFERENCES "finance"."warranty_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

