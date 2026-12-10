-- Standard GST slabs are vendor-maintained and locked for companies; HSN/SAC rates are dated (01_DECISIONS #37).

-- AlterTable
ALTER TABLE "mst_tax" ADD COLUMN     "is_standard" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "mst_hsn_rate" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "hsn_id" UUID NOT NULL,
    "tax_id" UUID NOT NULL,
    "effective_from" DATE NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "mst_hsn_rate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mst_hsn_rate_hsn_id_idx" ON "mst_hsn_rate"("hsn_id");

-- CreateIndex
CREATE INDEX "mst_hsn_rate_tax_id_idx" ON "mst_hsn_rate"("tax_id");

-- CreateIndex
CREATE UNIQUE INDEX "mst_hsn_rate_tenant_id_hsn_id_effective_from_key" ON "mst_hsn_rate"("tenant_id", "hsn_id", "effective_from");

-- AddForeignKey
ALTER TABLE "mst_hsn_rate" ADD CONSTRAINT "mst_hsn_rate_hsn_id_fkey" FOREIGN KEY ("hsn_id") REFERENCES "mst_hsn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mst_hsn_rate" ADD CONSTRAINT "mst_hsn_rate_tax_id_fkey" FOREIGN KEY ("tax_id") REFERENCES "mst_tax"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- The slabs seeded by phase1_masters are the standard ones.
UPDATE "mst_tax" SET "is_standard" = true
WHERE "code" IN ('GST0', 'GST0.25', 'GST3', 'GST5', 'GST18', 'GST40', 'GST12', 'GST28');

-- Every existing HSN/SAC code keeps its current rate from the start of GST (1 July 2017).
INSERT INTO "mst_hsn_rate" ("id", "tenant_id", "hsn_id", "tax_id", "effective_from", "created_by", "updated_by")
SELECT gen_random_uuid(), h."tenant_id", h."id", h."tax_id", DATE '2017-07-01', h."created_by", h."created_by"
FROM "mst_hsn" h;
