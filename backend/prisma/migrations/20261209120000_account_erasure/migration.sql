-- Account erasure (DP-2): marks when a deactivated account's personal data was scrubbed.
-- Nullable column, no default, no rewrite: safe on a live table.

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "erased_at" TIMESTAMP(3);
