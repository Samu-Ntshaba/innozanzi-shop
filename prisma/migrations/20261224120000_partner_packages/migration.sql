-- Partner packages: bundles partners buy from Innozanzi and resell at a fixed price.
CREATE TYPE "PartnerPackageTier" AS ENUM ('SMALL', 'MEDIUM', 'BIG');
CREATE TYPE "PartnerPackageStatus" AS ENUM ('ACTIVE', 'DRAFT', 'ARCHIVED');

ALTER TABLE "Partnership" ADD COLUMN "packageTier" "PartnerPackageTier";
ALTER TABLE "PartnershipAgreementSignature" ADD COLUMN "signatureImage" TEXT;

CREATE TABLE "PartnerPackage" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "tier" "PartnerPackageTier" NOT NULL,
    "status" "PartnerPackageStatus" NOT NULL DEFAULT 'ACTIVE',
    "extraMarginPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "partnerMarginPercent" DECIMAL(5,2) NOT NULL,
    "sellingPriceOverride" DECIMAL(12,2),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PartnerPackage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PartnerPackageItem" (
    "id" UUID NOT NULL,
    "packageId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    CONSTRAINT "PartnerPackageItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PartnerPackageOrder" (
    "id" UUID NOT NULL,
    "packageId" UUID NOT NULL,
    "partnershipId" UUID NOT NULL,
    "quotationId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "partnerTotal" DECIMAL(12,2) NOT NULL,
    "sellingTotal" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PartnerPackageOrder_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PartnerPackage_tier_status_sortOrder_idx" ON "PartnerPackage"("tier", "status", "sortOrder");
CREATE UNIQUE INDEX "PartnerPackageItem_packageId_productId_key" ON "PartnerPackageItem"("packageId", "productId");
CREATE UNIQUE INDEX "PartnerPackageOrder_quotationId_key" ON "PartnerPackageOrder"("quotationId");
CREATE INDEX "PartnerPackageOrder_partnershipId_createdAt_idx" ON "PartnerPackageOrder"("partnershipId", "createdAt");
CREATE INDEX "PartnerPackageOrder_packageId_idx" ON "PartnerPackageOrder"("packageId");

ALTER TABLE "PartnerPackageItem" ADD CONSTRAINT "PartnerPackageItem_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "PartnerPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PartnerPackageItem" ADD CONSTRAINT "PartnerPackageItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerPackageOrder" ADD CONSTRAINT "PartnerPackageOrder_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "PartnerPackage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerPackageOrder" ADD CONSTRAINT "PartnerPackageOrder_partnershipId_fkey" FOREIGN KEY ("partnershipId") REFERENCES "Partnership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerPackageOrder" ADD CONSTRAINT "PartnerPackageOrder_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "Quotation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
