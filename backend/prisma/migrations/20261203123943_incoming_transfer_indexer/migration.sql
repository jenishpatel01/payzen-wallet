-- CreateEnum
CREATE TYPE "TransferStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REORGED', 'FAILED');

-- CreateTable
CREATE TABLE "indexer_cursors" (
    "network_id" TEXT NOT NULL,
    "stream" TEXT NOT NULL,
    "next_block" BIGINT,
    "cursor_text" TEXT,
    "lease_until" TIMESTAMP(3),
    "failures" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "retry_after" TIMESTAMP(3),
    "last_run_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "indexer_cursors_pkey" PRIMARY KEY ("network_id","stream")
);

-- CreateTable
CREATE TABLE "chain_transfers" (
    "id" UUID NOT NULL,
    "network_id" TEXT NOT NULL,
    "tx_hash" TEXT NOT NULL,
    "event_index" INTEGER NOT NULL,
    "block_number" BIGINT NOT NULL,
    "block_hash" TEXT NOT NULL,
    "from_address" TEXT NOT NULL,
    "to_address" TEXT NOT NULL,
    "asset_id" UUID NOT NULL,
    "amount_base" DECIMAL(78,0) NOT NULL,
    "status" "TransferStatus" NOT NULL,
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "chain_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chain_transfers_status_network_id_idx" ON "chain_transfers"("status", "network_id");

-- CreateIndex
CREATE UNIQUE INDEX "chain_transfers_network_id_tx_hash_event_index_to_address_key" ON "chain_transfers"("network_id", "tx_hash", "event_index", "to_address");
