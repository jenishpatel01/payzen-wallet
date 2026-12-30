-- My Portfolio: manual holdings, their append-only ledger and hourly value points.
-- New, empty tables: no lock on existing data.

-- CreateEnum
CREATE TYPE "ManualHoldingKind" AS ENUM ('CRYPTO', 'FIAT');

-- CreateEnum
CREATE TYPE "PortfolioEntryType" AS ENUM ('BUY', 'SELL', 'DEPOSIT', 'WITHDRAWAL', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT');

-- CreateTable
CREATE TABLE "manual_holdings" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" "ManualHoldingKind" NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "market_id" TEXT,
    "network" TEXT,
    "cost_currency" TEXT NOT NULL,
    "notes" TEXT,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "manual_holdings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portfolio_entries" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "holding_id" UUID NOT NULL,
    "type" "PortfolioEntryType" NOT NULL,
    "quantity" DECIMAL(48,18) NOT NULL,
    "unit_price" DECIMAL(38,18),
    "fee" DECIMAL(38,18),
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "superseded_by_id" UUID,
    "voided_at" TIMESTAMP(3),
    "void_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portfolio_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portfolio_value_points" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "currency" TEXT NOT NULL,
    "total_value" DECIMAL(38,18) NOT NULL,
    "manual_value" DECIMAL(38,18) NOT NULL,
    "on_chain_value" DECIMAL(38,18) NOT NULL,
    "partial" BOOLEAN NOT NULL,
    "taken_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portfolio_value_points_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "manual_holdings_user_id_archived_at_idx" ON "manual_holdings"("user_id", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "portfolio_entries_superseded_by_id_key" ON "portfolio_entries"("superseded_by_id");

-- CreateIndex
CREATE INDEX "portfolio_entries_holding_id_occurred_at_idx" ON "portfolio_entries"("holding_id", "occurred_at");

-- CreateIndex
CREATE INDEX "portfolio_entries_user_id_occurred_at_idx" ON "portfolio_entries"("user_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "portfolio_value_points_user_id_currency_taken_at_key" ON "portfolio_value_points"("user_id", "currency", "taken_at");

-- AddForeignKey
ALTER TABLE "manual_holdings" ADD CONSTRAINT "manual_holdings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolio_entries" ADD CONSTRAINT "portfolio_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolio_entries" ADD CONSTRAINT "portfolio_entries_holding_id_fkey" FOREIGN KEY ("holding_id") REFERENCES "manual_holdings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolio_entries" ADD CONSTRAINT "portfolio_entries_superseded_by_id_fkey" FOREIGN KEY ("superseded_by_id") REFERENCES "portfolio_entries"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolio_value_points" ADD CONSTRAINT "portfolio_value_points_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Ledger entries are append-only. The only change allowed is marking an entry, once, as
-- superseded by a correction or as voided (with a reason). Deleting an entry is allowed only
-- when its holding is already gone, i.e. as part of deleting the holding or the account.
CREATE FUNCTION portfolio_entries_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM manual_holdings WHERE id = OLD.holding_id) THEN
      RAISE EXCEPTION 'portfolio_entries is append-only: entries cannot be deleted' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.holding_id IS DISTINCT FROM OLD.holding_id
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.quantity IS DISTINCT FROM OLD.quantity
     OR NEW.unit_price IS DISTINCT FROM OLD.unit_price
     OR NEW.fee IS DISTINCT FROM OLD.fee
     OR NEW.occurred_at IS DISTINCT FROM OLD.occurred_at
     OR NEW.note IS DISTINCT FROM OLD.note
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR (OLD.superseded_by_id IS NOT NULL AND NEW.superseded_by_id IS DISTINCT FROM OLD.superseded_by_id)
     OR (OLD.voided_at IS NOT NULL AND (NEW.voided_at IS DISTINCT FROM OLD.voided_at OR NEW.void_reason IS DISTINCT FROM OLD.void_reason))
     OR (OLD.voided_at IS NULL AND NEW.voided_at IS NULL AND NEW.void_reason IS DISTINCT FROM OLD.void_reason)
     OR (NEW.voided_at IS NOT NULL AND NEW.void_reason IS NULL) THEN
    RAISE EXCEPTION 'portfolio_entries is append-only: only superseded_by_id or a void can be set, once' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER portfolio_entries_append_only
  BEFORE UPDATE OR DELETE ON "portfolio_entries"
  FOR EACH ROW EXECUTE FUNCTION portfolio_entries_append_only();
