-- CreateEnum
CREATE TYPE "favorite_type" AS ENUM ('ALBUM', 'CARD', 'GROUP');

-- CreateTable
CREATE TABLE "favorites" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "type" "favorite_type" NOT NULL,
    "album_id" UUID,
    "card_id" UUID,
    "group_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "favorites_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "fk_favorites_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "fk_favorites_album_id" FOREIGN KEY ("album_id") REFERENCES "albums"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "fk_favorites_card_id" FOREIGN KEY ("card_id") REFERENCES "cards"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "favorites" ADD CONSTRAINT "fk_favorites_group_id" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddCheck
ALTER TABLE "favorites" ADD CONSTRAINT "ck_favorites_single_target" CHECK (
    num_nonnulls("album_id", "card_id", "group_id") = 1
    AND ("type" <> 'ALBUM' OR "album_id" IS NOT NULL)
    AND ("type" <> 'CARD' OR "card_id" IS NOT NULL)
    AND ("type" <> 'GROUP' OR "group_id" IS NOT NULL)
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_favorites_user_id_album_id_active" ON "favorites"("user_id", "album_id") WHERE "deleted_at" IS NULL;

-- CreateIndex
CREATE UNIQUE INDEX "uq_favorites_user_id_card_id_active" ON "favorites"("user_id", "card_id") WHERE "deleted_at" IS NULL;

-- CreateIndex
CREATE UNIQUE INDEX "uq_favorites_user_id_group_id_active" ON "favorites"("user_id", "group_id") WHERE "deleted_at" IS NULL;
