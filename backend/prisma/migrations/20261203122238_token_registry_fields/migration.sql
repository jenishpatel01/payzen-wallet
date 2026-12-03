-- DropIndex
DROP INDEX "supported_assets_network_id_symbol_key";

-- AlterTable
ALTER TABLE "supported_assets" ADD COLUMN     "added_by_user_id" UUID,
ADD COLUMN     "is_custom" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "onchain_checked_at" TIMESTAMP(3),
ADD COLUMN     "onchain_mismatch" TEXT,
ADD COLUMN     "verification_source" TEXT;

-- CreateIndex
CREATE INDEX "supported_assets_network_id_symbol_idx" ON "supported_assets"("network_id", "symbol");

-- CreateIndex
CREATE INDEX "supported_assets_is_custom_network_id_idx" ON "supported_assets"("is_custom", "network_id");
