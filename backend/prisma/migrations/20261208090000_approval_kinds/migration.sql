-- Approval Firewall: NFT operator approvals and Permit2 allowances next to ERC-20 allowances.
-- Existing rows are ERC-20 allowances (the column default). The table is small (one row per
-- discovered token/spender pair), so the unique index is rebuilt in the migration.

-- AlterEnum
ALTER TYPE "ApprovalStatus" ADD VALUE 'EXPIRED';

-- CreateEnum
CREATE TYPE "ApprovalKind" AS ENUM ('ERC20_ALLOWANCE', 'NFT_OPERATOR', 'PERMIT2_ALLOWANCE');

-- AlterTable
ALTER TABLE "token_approvals" ADD COLUMN     "expires_at" TIMESTAMP(3),
ADD COLUMN     "kind" "ApprovalKind" NOT NULL DEFAULT 'ERC20_ALLOWANCE';

-- DropIndex
DROP INDEX "token_approvals_account_id_network_id_token_address_spender_key";

-- CreateIndex
CREATE UNIQUE INDEX "token_approvals_account_id_network_id_kind_token_address_sp_key" ON "token_approvals"("account_id", "network_id", "kind", "token_address", "spender_address");
