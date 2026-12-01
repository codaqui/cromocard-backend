-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- CreateIndex
CREATE INDEX "idx_cards_name_trgm" ON "cards" USING GIN ("name" gin_trgm_ops) WHERE (deleted_at IS NULL);

-- CreateIndex
CREATE INDEX "idx_cards_number_trgm" ON "cards" USING GIN ("number" gin_trgm_ops) WHERE (deleted_at IS NULL);

-- CreateIndex
CREATE INDEX "idx_cards_code_trgm" ON "cards" USING GIN ("code" gin_trgm_ops) WHERE (deleted_at IS NULL);

-- CreateIndex
CREATE INDEX "idx_cards_category_id" ON "cards"("category_id") WHERE (deleted_at IS NULL);

-- CreateIndex
CREATE INDEX "idx_cards_rarity_id" ON "cards"("rarity_id") WHERE (deleted_at IS NULL);
