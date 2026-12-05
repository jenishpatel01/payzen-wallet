-- CreateIndex
CREATE INDEX "connected_applications_account_id_idx" ON "connected_applications"("account_id");

-- CreateIndex
CREATE INDEX "push_tokens_device_id_idx" ON "push_tokens"("device_id");

-- CreateIndex
CREATE INDEX "recurring_payment_rules_user_id_idx" ON "recurring_payment_rules"("user_id");

-- CreateIndex
CREATE INDEX "swap_orders_user_id_idx" ON "swap_orders"("user_id");

-- CreateIndex
CREATE INDEX "transaction_intents_account_id_idx" ON "transaction_intents"("account_id");

-- CreateIndex
CREATE INDEX "transactions_account_id_idx" ON "transactions"("account_id");

-- CreateIndex
CREATE INDEX "transactions_payment_request_id_idx" ON "transactions"("payment_request_id");

-- CreateIndex
CREATE INDEX "user_sessions_device_id_idx" ON "user_sessions"("device_id");

-- CreateIndex
CREATE INDEX "wallet_ownership_challenges_account_id_idx" ON "wallet_ownership_challenges"("account_id");
