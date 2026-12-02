-- AlterTable
ALTER TABLE "group_messages" ADD COLUMN "pinned_by_id" UUID,
ADD COLUMN "pinned_at" TIMESTAMPTZ(6);

-- AddForeignKey
ALTER TABLE "group_messages" ADD CONSTRAINT "fk_group_messages_pinned_by_id" FOREIGN KEY ("pinned_by_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
