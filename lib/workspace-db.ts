import { database } from './db';
import { embed, embeddingModel } from './gemini';
import { readPdfBytes } from './pdf';
import { RequestError } from './private-route';
import { sampleFaq, sampleNotes } from './samples';
import { chunksFrom } from './study';
import type { ChatSection, Citation, Flashcard, QuizQuestion, SavedDocument, SavedTurn, StudyDeck, StudyDeckKind } from './study';

export type HistorySearchMatch = {
  id: string;
  kind: 'resume' | 'note';
  title: string;
  excerpt: string;
  createdAt: string;
};

/**
 * Cross-workspace hybrid RAG (pgvector HNSW + tsvector GIN with RRF) for the AI Resume Assistant.
 * Falls back cleanly to lexical tsvector search if Gemini embeddings are temporarily unavailable.
 */
export async function searchAllDocuments(userId: string, query: string, limit = 5): Promise<Citation[]> {
  const cleaned = query.trim().slice(0, 500);
  if (!cleaned) return [];
  const model = embeddingModel();
  let embedding: string | null = null;
  if (process.env.GEMINI_API_KEY?.trim()) {
    try {
      const vectors = await embed([cleaned], 'query', model);
      embedding = vectors[0] ?? null;
    } catch {
      embedding = null;
    }
  }

  if (embedding) {
    const result = await database().query<Citation>(
      `WITH scoped_chunks AS MATERIALIZED (
        SELECT d.name AS document, d.id AS document_id, c.position, c.page, c.excerpt, c.embedding, c.search_vector
        FROM study_chunk c JOIN study_document d ON d.id = c.document_id
        WHERE d.user_id = $1 AND c.embedding_model = $2
      ), lexical_query AS (
        SELECT string_agg(quote_literal(lexeme), ' | ')::tsquery AS query
        FROM unnest(tsvector_to_array(to_tsvector('english', $4))) AS terms(lexeme)
      ), dense_candidates AS (
        SELECT document_id, position, embedding <=> $3::vector AS distance
        FROM scoped_chunks
        WHERE embedding <=> $3::vector < 1
        ORDER BY distance, document_id, position
        LIMIT 16
      ), lexical_candidates AS (
        SELECT document_id, position, ts_rank_cd(search_vector, query) AS score
        FROM scoped_chunks
        CROSS JOIN lexical_query
        WHERE query IS NOT NULL AND search_vector @@ query
        ORDER BY score DESC, document_id, position
        LIMIT 16
      ), dense_ranked AS (
        SELECT document_id, position, row_number() OVER (ORDER BY distance, document_id, position) AS rank
        FROM dense_candidates
      ), lexical_ranked AS (
        SELECT document_id, position, row_number() OVER (ORDER BY score DESC, document_id, position) AS rank
        FROM lexical_candidates
      ), fused AS (
        SELECT document_id, position,
          COALESCE(1.0 / (60 + dense_ranked.rank), 0) +
          COALESCE(1.0 / (60 + lexical_ranked.rank), 0) AS score,
          lexical_ranked.rank AS lexical_rank, dense_ranked.rank AS dense_rank
        FROM dense_ranked FULL JOIN lexical_ranked USING (document_id, position)
      ), best_per_page AS (
        SELECT DISTINCT ON (c.document_id, c.page)
          c.document, c.document_id, c.page, c.excerpt, f.score, f.lexical_rank, f.dense_rank
        FROM fused f JOIN scoped_chunks c USING (document_id, position)
        ORDER BY c.document_id, c.page, f.score DESC, f.lexical_rank, f.dense_rank, c.position
      )
      SELECT document, document_id AS "documentId", page, excerpt
      FROM best_per_page
      ORDER BY score DESC, lexical_rank, dense_rank, document_id, page
      LIMIT $5`,
      [userId, model, embedding, cleaned, limit],
    );
    if (result.rows.length) return result.rows;
  }

  // Pure PostgreSQL lexical fallback (works even if embeddings API is unavailable or chunks use an older model).
  const lexical = await database().query<Citation>(
    `WITH lexical_query AS (
       SELECT string_agg(quote_literal(lexeme), ' | ')::tsquery AS query
       FROM unnest(tsvector_to_array(to_tsvector('english', $2))) AS terms(lexeme)
     ), ranked AS (
       SELECT d.name AS document, d.id AS document_id, c.page, c.excerpt,
         ts_rank_cd(c.search_vector, lexical_query.query) AS score
       FROM study_chunk c
       JOIN study_document d ON d.id = c.document_id
       CROSS JOIN lexical_query
       WHERE d.user_id = $1 AND lexical_query.query IS NOT NULL AND c.search_vector @@ lexical_query.query
       ORDER BY score DESC, d.id, c.position
       LIMIT $3
     )
     SELECT document, document_id AS "documentId", page, excerpt FROM ranked`,
    [userId, cleaned, limit],
  );
  return lexical.rows;
}

/**
 * Searches saved History CVs and notes so the AI Assistant can reuse prior projects, bullets, and notes.
 */
export async function searchSavedHistory(
  userId: string,
  query: string,
  limit = 4,
  kindFilter?: 'resume' | 'note',
): Promise<HistorySearchMatch[]> {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .filter((token) => token.length >= 3 && !['the', 'and', 'for', 'with', 'from', 'add', 'my', 'this', 'that', 'into', 'project', 'resume', 'history', 'saved', 'search', 'find', 'use', 'copy'].includes(token))
    .slice(0, 6);

  try {
    if (!tokens.length) {
      const recent = kindFilter
        ? await database().query<HistorySearchMatch>(
          `SELECT id, kind, title, left(content, 500) AS excerpt, created_at AS "createdAt"
           FROM saved_item
           WHERE user_id = $1 AND kind = $2
           ORDER BY created_at DESC
           LIMIT $3`,
          [userId, kindFilter, limit],
        )
        : await database().query<HistorySearchMatch>(
          `SELECT id, kind, title, left(content, 500) AS excerpt, created_at AS "createdAt"
           FROM saved_item
           WHERE user_id = $1
           ORDER BY created_at DESC
           LIMIT $2`,
          [userId, limit],
        );
      return recent.rows;
    }

    const patterns = tokens.map((t) => `%${t}%`);
    const result = kindFilter
      ? await database().query<HistorySearchMatch>(
        `SELECT id, kind, title, left(content, 650) AS excerpt, created_at AS "createdAt"
         FROM saved_item
         WHERE user_id = $1
           AND kind = $4
           AND (
             lower(title) LIKE ANY($2::text[])
             OR lower(content) LIKE ANY($2::text[])
           )
         ORDER BY created_at DESC
         LIMIT $3`,
        [userId, patterns, limit, kindFilter],
      )
      : await database().query<HistorySearchMatch>(
        `SELECT id, kind, title, left(content, 650) AS excerpt, created_at AS "createdAt"
         FROM saved_item
         WHERE user_id = $1
           AND (
             lower(title) LIKE ANY($2::text[])
             OR lower(content) LIKE ANY($2::text[])
           )
         ORDER BY created_at DESC
         LIMIT $3`,
        [userId, patterns, limit],
      );
    return result.rows;
  } catch {
    // Gracefully skip if saved_item table hasn't been initialized yet.
    return [];
  }
}

export async function workspaceFor(userId: string, workspace: ChatSection) {
  const model = embeddingModel();
  const [documents, turns, decks] = await Promise.all([
    database().query<SavedDocument>(
      `SELECT d.id, d.name, d.page_count AS "pageCount", d.pdf IS NOT NULL AS "hasPdf", d.sample_id AS "sampleId",
        NOT EXISTS (
          SELECT 1 FROM study_chunk c
          WHERE c.document_id = d.id AND c.embedding_model = $3
        ) AS "needsReindex"
       FROM study_document d
       WHERE d.user_id = $1 AND d.workspace = $2
       ORDER BY d.created_at, d.id`,
      [userId, workspace, model],
    ),
    database().query<SavedTurn>(
      'SELECT id, question, answer FROM study_turn WHERE user_id = $1 AND workspace = $2 ORDER BY created_at, id',
      [userId, workspace],
    ),
    database().query<StudyDeck>(
      'SELECT id, kind, title, items, created_at AS "createdAt" FROM study_deck WHERE user_id = $1 AND workspace = $2 ORDER BY created_at DESC LIMIT 20',
      [userId, workspace],
    ),
  ]);
  return { documents: documents.rows, turns: turns.rows, decks: decks.rows };
}

export async function recentTurnsFor(userId: string, workspace: ChatSection, limit = 3): Promise<SavedTurn[]> {
  const result = await database().query<SavedTurn>(
    `SELECT id, question, answer FROM (
       SELECT id, question, answer, created_at
       FROM study_turn
       WHERE user_id = $1 AND workspace = $2
       ORDER BY created_at DESC, id DESC
       LIMIT $3
     ) recent
     ORDER BY created_at ASC, id ASC`,
    [userId, workspace, limit],
  );
  return result.rows;
}

export type DocumentRetrievalResult = {
  citations: Citation[];
  hasVector: boolean;
  bestDistance: number | null;
  hasLexicalMatch: boolean;
};

export async function documentSourcesWithMeta(
  userId: string,
  workspace: ChatSection,
  question: string,
  documentIds?: string[],
): Promise<DocumentRetrievalResult> {
  const model = embeddingModel();
  const hasFilter = Boolean(documentIds?.length);
  const filterIds = hasFilter ? documentIds! : null;

  const existing = await database().query<{ indexed: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM study_document d
       JOIN study_chunk c ON d.id = c.document_id
       WHERE d.user_id = $1 AND d.workspace = $2 AND c.embedding_model = $3
         AND ($4::uuid[] IS NULL OR d.id = ANY($4::uuid[]))
     ) AS indexed`,
    [userId, workspace, model, filterIds],
  );
  if (!existing.rows[0].indexed) {
    throw new RequestError(
      hasFilter
        ? 'The selected document(s) need to be re-indexed with the current Gemini embedding model.'
        : 'Add or re-index a document with the current Gemini embedding model.',
      409,
    );
  }
  let embedding: string | null = null;
  if (process.env.GEMINI_API_KEY?.trim()) {
    try {
      [embedding] = await embed([question], 'query', model);
    } catch {
      console.warn('Notes embedding unavailable; falling back to PostgreSQL lexical search.');
      embedding = null;
    }
  }

  if (embedding) {
    const result = await database().query<Citation & { distance: number | null; lexicalRank: number | null }>(
      `WITH scoped_chunks AS MATERIALIZED (
        SELECT d.name AS document, d.id AS document_id, c.position, c.page, c.excerpt, c.embedding, c.search_vector
        FROM study_chunk c JOIN study_document d ON d.id = c.document_id
        WHERE d.user_id = $1 AND d.workspace = $2 AND c.embedding_model = $3
          AND ($6::uuid[] IS NULL OR d.id = ANY($6::uuid[]))
      ), lexical_query AS (
        SELECT string_agg(quote_literal(lexeme), ' | ')::tsquery AS query
        FROM unnest(tsvector_to_array(to_tsvector('english', $5))) AS terms(lexeme)
      ), dense_candidates AS (
        SELECT document_id, position, embedding <=> $4::vector AS distance
        FROM scoped_chunks
        WHERE embedding <=> $4::vector < 1
        ORDER BY distance, document_id, position
        LIMIT 24
      ), lexical_candidates AS (
        SELECT document_id, position, ts_rank_cd(search_vector, query) AS score
        FROM scoped_chunks
        CROSS JOIN lexical_query
        WHERE query IS NOT NULL AND search_vector @@ query
        ORDER BY score DESC, document_id, position
        LIMIT 24
      ), dense_ranked AS (
        SELECT document_id, position, distance, row_number() OVER (ORDER BY distance, document_id, position) AS rank
        FROM dense_candidates
      ), lexical_ranked AS (
        SELECT document_id, position, row_number() OVER (ORDER BY score DESC, document_id, position) AS rank
        FROM lexical_candidates
      ), fused AS (
        SELECT document_id, position,
          COALESCE(1.0 / (60 + dense_ranked.rank), 0) +
          COALESCE(1.0 / (60 + lexical_ranked.rank), 0) AS score,
          lexical_ranked.rank AS lexical_rank, dense_ranked.rank AS dense_rank,
          dense_ranked.distance AS distance
        FROM dense_ranked FULL JOIN lexical_ranked USING (document_id, position)
      ), ranked_per_page AS (
        SELECT c.document, c.document_id, c.page, c.excerpt, f.score, f.lexical_rank, f.dense_rank, f.distance,
          row_number() OVER (
            PARTITION BY c.document_id, c.page
            ORDER BY f.score DESC, f.lexical_rank, f.dense_rank, c.position
          ) AS page_rank
        FROM fused f JOIN scoped_chunks c USING (document_id, position)
      )
      SELECT document, document_id AS "documentId", page, excerpt, distance, lexical_rank AS "lexicalRank"
      FROM ranked_per_page
      WHERE page_rank <= 2
      ORDER BY score DESC, lexical_rank, dense_rank, document_id, page, page_rank
      LIMIT 8`,
      [userId, workspace, model, embedding, question, filterIds],
    );
    if (result.rows.length) {
      const distances = result.rows.map((r) => r.distance).filter((d): d is number => typeof d === 'number');
      return {
        citations: result.rows.map(({ document, documentId, page, excerpt }) => ({ document, documentId, page, excerpt })),
        hasVector: true,
        bestDistance: distances.length ? Math.min(...distances) : null,
        hasLexicalMatch: result.rows.some((r) => r.lexicalRank !== null),
      };
    }
  }

  // Pure PostgreSQL lexical fallback (keeps Notes Chat answering even when embeddings API is down/rate-limited).
  const lexical = await database().query<Citation>(
    `WITH lexical_query AS (
       SELECT string_agg(quote_literal(lexeme), ' | ')::tsquery AS query
       FROM unnest(tsvector_to_array(to_tsvector('english', $4))) AS terms(lexeme)
     ), ranked AS (
       SELECT d.name AS document, d.id AS document_id, c.page, c.excerpt, c.position,
         ts_rank_cd(c.search_vector, lexical_query.query) AS score
       FROM study_chunk c
       JOIN study_document d ON d.id = c.document_id
       CROSS JOIN lexical_query
       WHERE d.user_id = $1 AND d.workspace = $2 AND c.embedding_model = $3
         AND ($5::uuid[] IS NULL OR d.id = ANY($5::uuid[]))
         AND lexical_query.query IS NOT NULL AND c.search_vector @@ lexical_query.query
     ), ranked_per_page AS (
       SELECT document, document_id, page, excerpt, score, position,
         row_number() OVER (PARTITION BY document_id, page ORDER BY score DESC, position) AS page_rank
       FROM ranked
     )
     SELECT document, document_id AS "documentId", page, excerpt
     FROM ranked_per_page
     WHERE page_rank <= 2
     ORDER BY score DESC, document_id, page, page_rank
     LIMIT 8`,
    [userId, workspace, model, question, filterIds],
  );
  return {
    citations: lexical.rows,
    hasVector: Boolean(embedding),
    bestDistance: null,
    hasLexicalMatch: lexical.rows.length > 0,
  };
}

export async function documentSources(
  userId: string,
  workspace: ChatSection,
  question: string,
  documentIds?: string[],
): Promise<Citation[]> {
  return (await documentSourcesWithMeta(userId, workspace, question, documentIds)).citations;
}

/**
 * Selects a balanced sample of chunks across selected documents for flashcard/quiz generation.
 */
export async function sampleChunksForDeck(
  userId: string,
  workspace: ChatSection,
  documentIds?: string[],
  maxChunks = 12,
): Promise<Citation[]> {
  const filterIds = documentIds?.length ? documentIds : null;
  const model = embeddingModel();
  const result = await database().query<Citation>(
    `WITH ranked AS (
       SELECT d.name AS document, d.id AS document_id, c.page, c.excerpt,
         row_number() OVER (PARTITION BY d.id ORDER BY c.position) AS doc_row,
         count(*) OVER (PARTITION BY d.id) AS doc_total
       FROM study_chunk c
       JOIN study_document d ON d.id = c.document_id
       WHERE d.user_id = $1 AND d.workspace = $2
         AND ($3::uuid[] IS NULL OR d.id = ANY($3::uuid[]))
         AND (
           c.embedding_model = $5
           OR NOT EXISTS (
             SELECT 1 FROM study_chunk c2 WHERE c2.document_id = d.id AND c2.embedding_model = $5
           )
         )
     ),
     spread AS (
       SELECT document, document_id, page, excerpt,
         row_number() OVER (
           ORDER BY
             CASE WHEN doc_total <= 1 THEN 0.0 ELSE (doc_row - 1)::float / (doc_total - 1)::float END,
             document_id, doc_row
         ) AS pick_order
       FROM ranked
     )
     SELECT document, document_id AS "documentId", page, excerpt
     FROM spread
     ORDER BY pick_order
     LIMIT $4`,
    [userId, workspace, filterIds, maxChunks, model],
  );
  return result.rows;
}

export async function saveStudyDeck({
  userId, workspace, kind, title, items,
}: {
  userId: string;
  workspace: ChatSection;
  kind: StudyDeckKind;
  title: string;
  items: Flashcard[] | QuizQuestion[];
}): Promise<StudyDeck> {
  const stored = await database().query<StudyDeck>(
    `INSERT INTO study_deck (id, user_id, workspace, kind, title, items)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, kind, title, items, created_at AS "createdAt"`,
    [crypto.randomUUID(), userId, workspace, kind, title, JSON.stringify(items)],
  );
  return stored.rows[0];
}

async function embeddings(text: string[], kind: 'document' | 'query', model: string, title?: string) {
  if (!process.env.GEMINI_API_KEY?.trim()) throw new RequestError('Set GEMINI_API_KEY to enable PDF indexing and chat.', 503);
  try {
    return await embed(text, kind, model, title);
  } catch {
    throw new RequestError('Gemini embeddings are unavailable. Check the API key, embedding model, and quota, then retry.', 502);
  }
}

export async function saveDocument({
  userId, workspace, name, pages, pdf, sampleId, contentHash = null,
}: {
  userId: string;
  workspace: ChatSection;
  name: string;
  pages: string[];
  pdf: Buffer | null;
  sampleId: string | null;
  contentHash?: string | null;
}) {
  if (contentHash) {
    const duplicate = await database().query<{ name: string }>(
      'SELECT name FROM study_document WHERE user_id = $1 AND workspace = $2 AND content_hash = $3 LIMIT 1',
      [userId, workspace, contentHash],
    );
    if (duplicate.rows[0]) {
      throw new RequestError(`This PDF is already in your workspace as "${duplicate.rows[0].name}".`, 409);
    }
  }

  const chunks = chunksFrom(pages);
  if (!chunks.length) throw new RequestError('The document contains no searchable text.', 422);
  const model = embeddingModel();
  const vectors = await embeddings(chunks.map(({ excerpt }) => excerpt), 'document', model, name);
  const id = crypto.randomUUID();
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    const document = await client.query<SavedDocument>(
      `INSERT INTO study_document (id, user_id, workspace, name, page_count, pdf, sample_id, content_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (user_id, workspace, sample_id) DO NOTHING
       RETURNING id, name, page_count AS "pageCount", pdf IS NOT NULL AS "hasPdf", sample_id AS "sampleId", false AS "needsReindex"`,
      [id, userId, workspace, name, pages.length, pdf, sampleId, contentHash],
    );
    if (!document.rows.length) throw new RequestError('This sample is already in your workspace.', 409);

    await client.query(
      `INSERT INTO study_chunk (document_id, position, page, excerpt, embedding_model, embedding)
       SELECT $1, chunk.position::integer, chunk.page, chunk.excerpt, $2, chunk.embedding::vector
       FROM unnest($3::integer[], $4::text[], $5::text[]) WITH ORDINALITY
       AS chunk(page, excerpt, embedding, position)`,
      [id, model, chunks.map(({ page }) => page), chunks.map(({ excerpt }) => excerpt), vectors],
    );

    await client.query('COMMIT');
    return document.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function reindexDocument(userId: string, docId: string) {
  const existing = await database().query<{
    id: string;
    name: string;
    pageCount: number;
    hasPdf: boolean;
    sampleId: string | null;
    pdf: Buffer | null;
  }>(
    `SELECT id, name, page_count AS "pageCount", pdf IS NOT NULL AS "hasPdf", sample_id AS "sampleId", pdf
     FROM study_document WHERE id = $1 AND user_id = $2`,
    [docId, userId],
  );
  const doc = existing.rows[0];
  if (!doc) throw new RequestError('Document not found.', 404);

  let pages: string[];
  let ocr = { ocrPages: [] as number[], skippedPages: [] as number[], ocrUnavailable: false };
  if (doc.pdf) {
    ({ pages, ocr } = await readPdfBytes(doc.pdf));
  } else if (doc.sampleId === sampleNotes.id) {
    pages = sampleNotes.pages;
  } else if (doc.sampleId === sampleFaq.id) {
    pages = sampleFaq.pages;
  } else {
    throw new RequestError('Original PDF bytes are unavailable for re-indexing.', 422);
  }

  const chunks = chunksFrom(pages);
  if (!chunks.length) throw new RequestError('The document contains no searchable text.', 422);
  const model = embeddingModel();
  const vectors = await embeddings(chunks.map(({ excerpt }) => excerpt), 'document', model, doc.name);

  const client = await database().connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM study_chunk WHERE document_id = $1', [docId]);
    await client.query(
      `INSERT INTO study_chunk (document_id, position, page, excerpt, embedding_model, embedding)
       SELECT $1, chunk.position::integer, chunk.page, chunk.excerpt, $2, chunk.embedding::vector
       FROM unnest($3::integer[], $4::text[], $5::text[]) WITH ORDINALITY
       AS chunk(page, excerpt, embedding, position)`,
      [docId, model, chunks.map(({ page }) => page), chunks.map(({ excerpt }) => excerpt), vectors],
    );
    await client.query('UPDATE study_document SET page_count = $2 WHERE id = $1', [docId, pages.length]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  const saved: SavedDocument = {
    id: doc.id,
    name: doc.name,
    pageCount: pages.length,
    hasPdf: doc.hasPdf,
    sampleId: doc.sampleId,
    needsReindex: false,
  };
  return { document: saved, ocr };
}
