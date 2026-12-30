-- Instant Photo face-matching columns and embeddings table

-- Add face indexing tracking columns to instant_photos
ALTER TABLE "instant_photos"
  ADD COLUMN IF NOT EXISTS "face_index_status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS "face_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "face_index_error" TEXT;

CREATE INDEX IF NOT EXISTS "instant_photos_event_id_face_index_status_idx"
  ON "instant_photos"("event_id", "face_index_status");

-- Align FK delete rule with schema.prisma (RESTRICT -> CASCADE)
ALTER TABLE "instant_photos" DROP CONSTRAINT IF EXISTS "instant_photos_event_id_fkey";
ALTER TABLE "instant_photos"
  ADD CONSTRAINT "instant_photos_event_id_fkey"
  FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: instant_photo_faces
CREATE TABLE IF NOT EXISTS "instant_photo_faces" (
    "id" SERIAL NOT NULL,
    "photo_id" INTEGER NOT NULL,
    "event_id" INTEGER NOT NULL,
    "embedding" JSONB NOT NULL,
    "bbox" JSONB,
    "det_score" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "instant_photo_faces_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "instant_photo_faces_event_id_idx" ON "instant_photo_faces"("event_id");
CREATE INDEX IF NOT EXISTS "instant_photo_faces_photo_id_idx" ON "instant_photo_faces"("photo_id");

ALTER TABLE "instant_photo_faces"
  ADD CONSTRAINT "instant_photo_faces_photo_id_fkey"
  FOREIGN KEY ("photo_id") REFERENCES "instant_photos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "instant_photo_faces"
  ADD CONSTRAINT "instant_photo_faces_event_id_fkey"
  FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
