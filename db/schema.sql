CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS study_document (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  workspace text NOT NULL CHECK (workspace IN ('notes', 'faq')),
  name text NOT NULL,
  page_count integer NOT NULL CHECK (page_count > 0),
  pdf bytea,
  sample_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, workspace, sample_id)
);

CREATE INDEX IF NOT EXISTS study_document_owner ON study_document (user_id, workspace, created_at);

CREATE TABLE IF NOT EXISTS study_chunk (
  document_id uuid NOT NULL REFERENCES study_document(id) ON DELETE CASCADE,
  position integer NOT NULL,
  page integer NOT NULL CHECK (page > 0),
  excerpt text NOT NULL,
  embedding_model text NOT NULL,
  embedding vector(768) NOT NULL,
  PRIMARY KEY (document_id, position)
);

CREATE TABLE IF NOT EXISTS study_turn (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  workspace text NOT NULL CHECK (workspace IN ('notes', 'faq')),
  question text NOT NULL,
  answer jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS study_turn_owner ON study_turn (user_id, workspace, created_at, id);

CREATE TABLE IF NOT EXISTS resume_upload (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  name text NOT NULL,
  text text NOT NULL,
  pdf bytea NOT NULL
);
