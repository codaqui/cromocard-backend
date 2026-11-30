-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "code" SERIAL NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "orders_code_key" ON "orders"("code");

