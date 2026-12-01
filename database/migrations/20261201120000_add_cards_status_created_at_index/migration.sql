-- CreateIndex
CREATE INDEX "idx_cards_status_created_at" ON "cards"("status", "created_at") WHERE (deleted_at IS NULL);
