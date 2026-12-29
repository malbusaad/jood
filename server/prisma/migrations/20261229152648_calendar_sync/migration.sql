-- CreateTable
CREATE TABLE "calendar_feeds" (
    "id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "url" VARCHAR(1000) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "last_sync_at" TIMESTAMP(3),
    "last_try_at" TIMESTAMP(3),
    "last_error" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "calendar_feeds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "external_blocks" (
    "feed_id" UUID NOT NULL,
    "date" DATE NOT NULL,

    CONSTRAINT "external_blocks_pkey" PRIMARY KEY ("feed_id","date")
);

-- CreateIndex
CREATE INDEX "external_blocks_date_idx" ON "external_blocks"("date");

-- AddForeignKey
ALTER TABLE "external_blocks" ADD CONSTRAINT "external_blocks_feed_id_fkey" FOREIGN KEY ("feed_id") REFERENCES "calendar_feeds"("id") ON DELETE CASCADE ON UPDATE CASCADE;
