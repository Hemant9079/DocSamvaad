CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS study_document (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  workspace text NOT NULL CHECK (workspace IN ('notes', 'faq')),
  name text NOT NULL,
  page_count integer NOT NULL CHECK (page_count > 0),
  pdf bytea,
  sample_id text,
  content_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, workspace, sample_id)
);

ALTER TABLE study_document
  ADD COLUMN IF NOT EXISTS content_hash text;

CREATE INDEX IF NOT EXISTS study_document_owner ON study_document (user_id, workspace, created_at);

CREATE INDEX IF NOT EXISTS study_document_owner_hash_idx
  ON study_document (user_id, workspace, content_hash)
  WHERE content_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS study_chunk (
  document_id uuid NOT NULL REFERENCES study_document(id) ON DELETE CASCADE,
  position integer NOT NULL,
  page integer NOT NULL CHECK (page > 0),
  excerpt text NOT NULL,
  embedding_model text NOT NULL,
  embedding vector(768) NOT NULL,
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('english', excerpt)) STORED,
  PRIMARY KEY (document_id, position)
);

ALTER TABLE study_chunk
  ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (to_tsvector('english', excerpt)) STORED;

CREATE INDEX IF NOT EXISTS study_chunk_doc_model_idx
  ON study_chunk (document_id, embedding_model);

CREATE INDEX IF NOT EXISTS study_chunk_search_idx
  ON study_chunk USING gin (search_vector);

CREATE INDEX IF NOT EXISTS study_chunk_embedding_hnsw_idx
  ON study_chunk USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS study_turn (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  workspace text NOT NULL CHECK (workspace IN ('notes', 'faq')),
  question text NOT NULL,
  answer jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS study_turn_owner ON study_turn (user_id, workspace, created_at, id);

CREATE TABLE IF NOT EXISTS study_deck (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  workspace text NOT NULL CHECK (workspace IN ('notes', 'faq')),
  kind text NOT NULL CHECK (kind IN ('flashcards', 'quiz')),
  title text NOT NULL,
  items jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS study_deck_owner ON study_deck (user_id, workspace, created_at DESC);

CREATE TABLE IF NOT EXISTS resume_versions (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  snapshots jsonb[] NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS resume_upload (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  name text NOT NULL,
  text text NOT NULL,
  pdf bytea NOT NULL
);

CREATE TABLE IF NOT EXISTS api_rate_limit (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  bucket text NOT NULL,
  window_start timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, bucket, window_start)
);

CREATE TABLE IF NOT EXISTS saved_item (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('resume', 'note')),
  title text NOT NULL,
  content text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS saved_item_owner_idx
  ON saved_item (user_id, created_at DESC);
