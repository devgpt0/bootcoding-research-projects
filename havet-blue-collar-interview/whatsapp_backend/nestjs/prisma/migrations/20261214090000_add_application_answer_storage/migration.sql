-- Add candidate profile fields used by the Blue Collar interview
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "gender" VARCHAR(30),
  ADD COLUMN IF NOT EXISTS "location_preference" VARCHAR(160);

-- Store complete submitted application records in PostgreSQL
CREATE TABLE IF NOT EXISTS "applications" (
  "id" UUID NOT NULL,
  "role" VARCHAR(160) NOT NULL,
  "location" VARCHAR(160),
  "language" VARCHAR(10) NOT NULL,
  "speech_locale" VARCHAR(20) NOT NULL,
  "consent_at" TIMESTAMPTZ(3) NOT NULL,
  "received_at" TIMESTAMPTZ(3) NOT NULL,
  "payload" JSONB NOT NULL,
  "score" JSONB,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "applications_pkey" PRIMARY KEY ("id")
);

-- Store normalized answer text, timing, and voice-file metadata
CREATE TABLE IF NOT EXISTS "application_answers" (
  "id" UUID NOT NULL,
  "application_id" UUID NOT NULL,
  "question_id" VARCHAR(80) NOT NULL,
  "answer_text" TEXT,
  "duration_seconds" INTEGER,
  "audio_url" TEXT,
  "answered_at" TIMESTAMPTZ(3) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "application_answers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "application_answers_application_id_question_id_key"
  ON "application_answers"("application_id", "question_id");

CREATE INDEX IF NOT EXISTS "application_answers_question_id_idx"
  ON "application_answers"("question_id");

ALTER TABLE "application_answers"
  ADD CONSTRAINT "application_answers_application_id_fkey"
  FOREIGN KEY ("application_id") REFERENCES "applications"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
