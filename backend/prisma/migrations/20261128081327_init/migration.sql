-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('USER', 'SUPPORT', 'ADMIN');

-- CreateEnum
CREATE TYPE "ChallengePurpose" AS ENUM ('EMAIL_VERIFICATION', 'PASSWORD_RESET', 'LOGIN_OTP');

-- CreateEnum
CREATE TYPE "DevicePlatform" AS ENUM ('IOS', 'ANDROID', 'MACOS', 'WINDOWS', 'LINUX', 'WEB', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "WalletKind" AS ENUM ('SELF_CUSTODY_CREATED', 'SELF_CUSTODY_IMPORTED', 'EXTERNAL', 'HARDWARE', 'WATCH_ONLY');

-- CreateEnum
CREATE TYPE "WalletStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ChainFamily" AS ENUM ('EVM', 'SOLANA', 'BITCOIN');

-- CreateEnum
CREATE TYPE "IntegrationStatus" AS ENUM ('IMPLEMENTED', 'PLANNED');

-- CreateEnum
CREATE TYPE "AssetKind" AS ENUM ('NATIVE', 'ERC20', 'SPL');

-- CreateEnum
CREATE TYPE "TxDirection" AS ENUM ('OUT', 'IN', 'SELF', 'SWAP', 'APPROVAL', 'CONTRACT');

-- CreateEnum
CREATE TYPE "TxStatus" AS ENUM ('SUBMITTED', 'PENDING', 'CONFIRMED', 'FAILED', 'DROPPED');

-- CreateEnum
CREATE TYPE "IntentKind" AS ENUM ('TRANSFER', 'APPROVAL_REVOKE', 'SWAP');

-- CreateEnum
CREATE TYPE "PaymentRequestStatus" AS ENUM ('OPEN', 'PAID', 'EXPIRED', 'DECLINED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RecurringFrequency" AS ENUM ('WEEKLY', 'BIWEEKLY', 'MONTHLY', 'QUARTERLY');

-- CreateEnum
CREATE TYPE "RecurringExecutionStatus" AS ENUM ('AWAITING_APPROVAL', 'SUBMITTED', 'COMPLETED', 'SKIPPED', 'FAILED');

-- CreateEnum
CREATE TYPE "SwapOrderStatus" AS ENUM ('AWAITING_SIGNATURE', 'SOURCE_PENDING', 'BRIDGE_PENDING', 'DONE', 'FAILED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "NotificationKind" AS ENUM ('TRANSACTION', 'SECURITY', 'PAYMENT', 'MARKET', 'SYSTEM');

-- CreateEnum
CREATE TYPE "Severity" AS ENUM ('INFO', 'LOW', 'MEDIUM', 'HIGH');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "email_verified_at" TIMESTAMP(3),
    "password_hash" TEXT NOT NULL,
    "password_changed_at" TIMESTAMP(3),
    "status" "UserStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "role" "UserRole" NOT NULL DEFAULT 'USER',
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMP(3),
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_profiles" (
    "user_id" UUID NOT NULL,
    "username" TEXT,
    "display_name" TEXT NOT NULL,
    "bio" TEXT,
    "location" TEXT,
    "avatar_url" TEXT,
    "country" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_profiles_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "user_settings" (
    "user_id" UUID NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "privacy_mode" BOOLEAN NOT NULL DEFAULT false,
    "hide_dust" BOOLEAN NOT NULL DEFAULT false,
    "safe_mode" BOOLEAN NOT NULL DEFAULT false,
    "copilot_auto_explain" BOOLEAN NOT NULL DEFAULT true,
    "default_network_id" TEXT,
    "show_testnets" BOOLEAN NOT NULL DEFAULT true,
    "discoverable" BOOLEAN NOT NULL DEFAULT true,
    "notify_transactions" BOOLEAN NOT NULL DEFAULT true,
    "notify_security" BOOLEAN NOT NULL DEFAULT true,
    "notify_payments" BOOLEAN NOT NULL DEFAULT true,
    "notify_market" BOOLEAN NOT NULL DEFAULT false,
    "notify_product_news" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_settings_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "connected_devices" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_key_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "platform" "DevicePlatform" NOT NULL DEFAULT 'UNKNOWN',
    "user_agent" TEXT,
    "last_ip_prefix" TEXT,
    "trusted_at" TIMESTAMP(3),
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMP(3),

    CONSTRAINT "connected_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" UUID,
    "token_hash" TEXT NOT NULL,
    "ip_prefix" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "idle_expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "revoke_reason" TEXT,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_challenges" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "ChallengePurpose" NOT NULL,
    "secret_hash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "device_key_hash" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blockchain_networks" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "family" "ChainFamily" NOT NULL,
    "chain_id" INTEGER,
    "is_testnet" BOOLEAN NOT NULL,
    "native_symbol" TEXT NOT NULL,
    "native_decimals" INTEGER NOT NULL,
    "required_confirmations" INTEGER NOT NULL,
    "avg_block_seconds" INTEGER NOT NULL,
    "explorer_tx_url" TEXT,
    "integration_status" "IntegrationStatus" NOT NULL DEFAULT 'PLANNED',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "blockchain_networks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supported_assets" (
    "id" UUID NOT NULL,
    "network_id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "decimals" INTEGER NOT NULL,
    "kind" "AssetKind" NOT NULL,
    "contract_address" TEXT,
    "price_source_id" TEXT,
    "logo_path" TEXT,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supported_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_prices" (
    "id" UUID NOT NULL,
    "price_source_id" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "price" DECIMAL(38,18) NOT NULL,
    "change_24h_pct" DECIMAL(20,8),
    "source" TEXT NOT NULL,
    "as_of" TIMESTAMP(3) NOT NULL,
    "fetched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallets" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "WalletKind" NOT NULL,
    "connector" TEXT,
    "tone" TEXT NOT NULL DEFAULT 'emerald',
    "status" "WalletStatus" NOT NULL DEFAULT 'ACTIVE',
    "backup_confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_accounts" (
    "id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "family" "ChainFamily" NOT NULL,
    "address" TEXT NOT NULL,
    "label" TEXT,
    "ownership_verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_ownership_challenges" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "message" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_ownership_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_assets" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "balance_base" DECIMAL(78,0),
    "balance_block" BIGINT,
    "balance_fetched_at" TIMESTAMP(3),
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction_intents" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "network_id" TEXT NOT NULL,
    "asset_id" UUID,
    "kind" "IntentKind" NOT NULL,
    "to_address" TEXT NOT NULL,
    "amount_base" DECIMAL(78,0) NOT NULL,
    "unsigned_tx" JSONB NOT NULL,
    "fee_estimate" JSONB NOT NULL,
    "analysis" JSONB,
    "payment_request_id" UUID,
    "recurring_execution_id" UUID,
    "swap_order_id" UUID,
    "approval_id" UUID,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transaction_intents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transactions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "network_id" TEXT NOT NULL,
    "asset_id" UUID,
    "intent_id" UUID,
    "direction" "TxDirection" NOT NULL,
    "status" "TxStatus" NOT NULL,
    "hash" TEXT NOT NULL,
    "from_address" TEXT NOT NULL,
    "to_address" TEXT NOT NULL,
    "amount_base" DECIMAL(78,0) NOT NULL,
    "fee_base" DECIMAL(78,0),
    "nonce" BIGINT,
    "block_number" BIGINT,
    "confirmations" INTEGER NOT NULL DEFAULT 0,
    "signed_payload" TEXT,
    "failure_code" TEXT,
    "failure_reason" TEXT,
    "note" TEXT,
    "category" TEXT,
    "payment_request_id" UUID,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_checked_at" TIMESTAMP(3),
    "confirmed_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction_events" (
    "id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "data" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transaction_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_recipients" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "username" TEXT,
    "family" "ChainFamily" NOT NULL,
    "address" TEXT NOT NULL,
    "favorite" BOOLEAN NOT NULL DEFAULT false,
    "last_paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_requests" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "requester_id" UUID NOT NULL,
    "payer_id" UUID,
    "network_id" TEXT NOT NULL,
    "asset_id" UUID NOT NULL,
    "amount_base" DECIMAL(78,0) NOT NULL,
    "receive_address" TEXT NOT NULL,
    "note" TEXT,
    "status" "PaymentRequestStatus" NOT NULL DEFAULT 'OPEN',
    "idempotency_key" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_links" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "network_id" TEXT NOT NULL,
    "asset_id" UUID NOT NULL,
    "amount_base" DECIMAL(78,0),
    "receive_address" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "views" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recurring_payment_rules" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "account_id" UUID NOT NULL,
    "network_id" TEXT NOT NULL,
    "asset_id" UUID NOT NULL,
    "recipient_address" TEXT NOT NULL,
    "recipient_name" TEXT,
    "amount_base" DECIMAL(78,0) NOT NULL,
    "frequency" "RecurringFrequency" NOT NULL,
    "next_run_at" TIMESTAMP(3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recurring_payment_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recurring_payment_executions" (
    "id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "scheduled_for" TIMESTAMP(3) NOT NULL,
    "status" "RecurringExecutionStatus" NOT NULL DEFAULT 'AWAITING_APPROVAL',
    "transaction_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recurring_payment_executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "swap_quotes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_quote_id" TEXT,
    "account_id" UUID NOT NULL,
    "from_network_id" TEXT NOT NULL,
    "to_network_id" TEXT NOT NULL,
    "from_asset_id" UUID NOT NULL,
    "to_asset_id" UUID NOT NULL,
    "from_amount_base" DECIMAL(78,0) NOT NULL,
    "to_amount_base" DECIMAL(78,0) NOT NULL,
    "to_amount_min_base" DECIMAL(78,0) NOT NULL,
    "slippage_bps" INTEGER NOT NULL,
    "approval_address" TEXT,
    "estimated_seconds" INTEGER,
    "tool" TEXT,
    "fees" JSONB NOT NULL,
    "route" JSONB NOT NULL,
    "transaction_request" JSONB,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "swap_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "swap_orders" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "quote_id" UUID NOT NULL,
    "cross_chain" BOOLEAN NOT NULL,
    "status" "SwapOrderStatus" NOT NULL DEFAULT 'AWAITING_SIGNATURE',
    "source_tx_id" UUID,
    "destination_tx_hash" TEXT,
    "provider_status" TEXT,
    "provider_substatus" TEXT,
    "received_amount_base" DECIMAL(78,0),
    "last_checked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "swap_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "token_approvals" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "network_id" TEXT NOT NULL,
    "token_address" TEXT NOT NULL,
    "spender_address" TEXT NOT NULL,
    "spender_label" TEXT,
    "allowance_base" DECIMAL(78,0),
    "is_unlimited" BOOLEAN NOT NULL DEFAULT false,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'ACTIVE',
    "source" TEXT NOT NULL,
    "last_checked_at" TIMESTAMP(3),
    "last_checked_block" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "token_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connected_applications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "account_id" UUID,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "network_id" TEXT,
    "permissions" JSONB NOT NULL,
    "connector" TEXT NOT NULL DEFAULT 'walletconnect',
    "connected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_active_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnected_at" TIMESTAMP(3),

    CONSTRAINT "connected_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_events" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "severity" "Severity" NOT NULL DEFAULT 'INFO',
    "ip_prefix" TEXT,
    "user_agent" TEXT,
    "metadata" JSONB,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" "NotificationKind" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "data" JSONB,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID,
    "actor_type" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target_type" TEXT,
    "target_id" TEXT,
    "metadata" JSONB,
    "ip_prefix" TEXT,
    "request_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "response_code" INTEGER,
    "response_body" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portfolio_snapshots" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "currency" TEXT NOT NULL,
    "total_value" DECIMAL(38,18) NOT NULL,
    "partial" BOOLEAN NOT NULL,
    "breakdown" JSONB NOT NULL,
    "taken_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portfolio_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_status_idx" ON "users"("status");

-- CreateIndex
CREATE UNIQUE INDEX "user_profiles_username_key" ON "user_profiles"("username");

-- CreateIndex
CREATE UNIQUE INDEX "connected_devices_user_id_device_key_hash_key" ON "connected_devices"("user_id", "device_key_hash");

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_token_hash_key" ON "user_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_revoked_at_idx" ON "user_sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "user_sessions_expires_at_idx" ON "user_sessions"("expires_at");

-- CreateIndex
CREATE INDEX "auth_challenges_user_id_purpose_consumed_at_idx" ON "auth_challenges"("user_id", "purpose", "consumed_at");

-- CreateIndex
CREATE INDEX "auth_challenges_expires_at_idx" ON "auth_challenges"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "blockchain_networks_chain_id_key" ON "blockchain_networks"("chain_id");

-- CreateIndex
CREATE INDEX "blockchain_networks_key_idx" ON "blockchain_networks"("key");

-- CreateIndex
CREATE UNIQUE INDEX "supported_assets_network_id_symbol_key" ON "supported_assets"("network_id", "symbol");

-- CreateIndex
CREATE UNIQUE INDEX "supported_assets_network_id_contract_address_key" ON "supported_assets"("network_id", "contract_address");

-- CreateIndex
CREATE UNIQUE INDEX "asset_prices_price_source_id_currency_key" ON "asset_prices"("price_source_id", "currency");

-- CreateIndex
CREATE INDEX "wallets_user_id_deleted_at_idx" ON "wallets"("user_id", "deleted_at");

-- CreateIndex
CREATE INDEX "wallet_accounts_address_idx" ON "wallet_accounts"("address");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_accounts_wallet_id_family_address_key" ON "wallet_accounts"("wallet_id", "family", "address");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_assets_account_id_asset_id_key" ON "wallet_assets"("account_id", "asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_intents_recurring_execution_id_key" ON "transaction_intents"("recurring_execution_id");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_intents_swap_order_id_key" ON "transaction_intents"("swap_order_id");

-- CreateIndex
CREATE INDEX "transaction_intents_user_id_created_at_idx" ON "transaction_intents"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_intent_id_key" ON "transactions"("intent_id");

-- CreateIndex
CREATE INDEX "transactions_user_id_submitted_at_idx" ON "transactions"("user_id", "submitted_at" DESC);

-- CreateIndex
CREATE INDEX "transactions_status_last_checked_at_idx" ON "transactions"("status", "last_checked_at");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_network_id_hash_user_id_key" ON "transactions"("network_id", "hash", "user_id");

-- CreateIndex
CREATE INDEX "transaction_events_transaction_id_created_at_idx" ON "transaction_events"("transaction_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "payment_recipients_user_id_family_address_key" ON "payment_recipients"("user_id", "family", "address");

-- CreateIndex
CREATE UNIQUE INDEX "payment_requests_reference_key" ON "payment_requests"("reference");

-- CreateIndex
CREATE INDEX "payment_requests_payer_id_status_idx" ON "payment_requests"("payer_id", "status");

-- CreateIndex
CREATE INDEX "payment_requests_status_expires_at_idx" ON "payment_requests"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "payment_requests_requester_id_idempotency_key_key" ON "payment_requests"("requester_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "payment_links_slug_key" ON "payment_links"("slug");

-- CreateIndex
CREATE INDEX "payment_links_user_id_idx" ON "payment_links"("user_id");

-- CreateIndex
CREATE INDEX "recurring_payment_rules_active_next_run_at_idx" ON "recurring_payment_rules"("active", "next_run_at");

-- CreateIndex
CREATE UNIQUE INDEX "recurring_payment_executions_rule_id_scheduled_for_key" ON "recurring_payment_executions"("rule_id", "scheduled_for");

-- CreateIndex
CREATE INDEX "swap_quotes_user_id_created_at_idx" ON "swap_quotes"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "swap_orders_source_tx_id_key" ON "swap_orders"("source_tx_id");

-- CreateIndex
CREATE INDEX "swap_orders_status_last_checked_at_idx" ON "swap_orders"("status", "last_checked_at");

-- CreateIndex
CREATE UNIQUE INDEX "token_approvals_account_id_network_id_token_address_spender_key" ON "token_approvals"("account_id", "network_id", "token_address", "spender_address");

-- CreateIndex
CREATE INDEX "connected_applications_user_id_disconnected_at_idx" ON "connected_applications"("user_id", "disconnected_at");

-- CreateIndex
CREATE INDEX "security_events_user_id_created_at_idx" ON "security_events"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_created_at_idx" ON "notifications"("user_id", "read_at", "created_at" DESC);

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_created_at_idx" ON "audit_logs"("actor_user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at" DESC);

-- CreateIndex
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_keys_user_id_route_key_key" ON "idempotency_keys"("user_id", "route", "key");

-- CreateIndex
CREATE UNIQUE INDEX "portfolio_snapshots_user_id_currency_taken_at_key" ON "portfolio_snapshots"("user_id", "currency", "taken_at");

-- AddForeignKey
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_default_network_id_fkey" FOREIGN KEY ("default_network_id") REFERENCES "blockchain_networks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connected_devices" ADD CONSTRAINT "connected_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "connected_devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_challenges" ADD CONSTRAINT "auth_challenges_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supported_assets" ADD CONSTRAINT "supported_assets_network_id_fkey" FOREIGN KEY ("network_id") REFERENCES "blockchain_networks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_accounts" ADD CONSTRAINT "wallet_accounts_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_ownership_challenges" ADD CONSTRAINT "wallet_ownership_challenges_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "wallet_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_assets" ADD CONSTRAINT "wallet_assets_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "wallet_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_assets" ADD CONSTRAINT "wallet_assets_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "supported_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_intents" ADD CONSTRAINT "transaction_intents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_intents" ADD CONSTRAINT "transaction_intents_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "wallet_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "wallet_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_network_id_fkey" FOREIGN KEY ("network_id") REFERENCES "blockchain_networks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_intent_id_fkey" FOREIGN KEY ("intent_id") REFERENCES "transaction_intents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_payment_request_id_fkey" FOREIGN KEY ("payment_request_id") REFERENCES "payment_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_events" ADD CONSTRAINT "transaction_events_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_recipients" ADD CONSTRAINT "payment_recipients_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_payer_id_fkey" FOREIGN KEY ("payer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_links" ADD CONSTRAINT "payment_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_payment_rules" ADD CONSTRAINT "recurring_payment_rules_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_payment_executions" ADD CONSTRAINT "recurring_payment_executions_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "recurring_payment_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "swap_quotes" ADD CONSTRAINT "swap_quotes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "swap_orders" ADD CONSTRAINT "swap_orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "swap_orders" ADD CONSTRAINT "swap_orders_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "swap_quotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "token_approvals" ADD CONSTRAINT "token_approvals_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "wallet_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connected_applications" ADD CONSTRAINT "connected_applications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connected_applications" ADD CONSTRAINT "connected_applications_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "wallet_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portfolio_snapshots" ADD CONSTRAINT "portfolio_snapshots_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
