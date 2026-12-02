-- CreateTable
CREATE TABLE "achievements" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "name" VARCHAR(90) NOT NULL,
    "description" VARCHAR(255) NOT NULL,
    "icon_url" VARCHAR(255),
    "criteria" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "achievements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "achievements_name_key" ON "achievements"("name");
