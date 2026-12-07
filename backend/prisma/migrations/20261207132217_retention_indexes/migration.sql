-- CreateIndex
CREATE INDEX "notifications_created_at_idx" ON "notifications"("created_at");

-- CreateIndex
CREATE INDEX "push_tokens_disabled_at_idx" ON "push_tokens"("disabled_at");

-- CreateIndex
CREATE INDEX "swap_quotes_expires_at_idx" ON "swap_quotes"("expires_at");

-- CreateIndex
CREATE INDEX "transaction_intents_expires_at_idx" ON "transaction_intents"("expires_at");

-- CreateIndex
CREATE INDEX "wallet_ownership_challenges_expires_at_idx" ON "wallet_ownership_challenges"("expires_at");
