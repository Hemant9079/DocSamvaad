import { database } from './db';
import { embed, embeddingModel } from './gemini';
import { chunksFrom } from './study';
import type { ChatSection, Citation, SavedDocument, SavedTurn } from './study';
import { RequestError } from './private-route';

export async function workspaceFor(userId: string, workspace: ChatSection) {
  const [documents, turns] = await Promise.all([
    database().query<SavedDocument>(
      'SELECT id, name, page_count AS "pageCount", pdf IS NOT NULL AS "hasPdf", sample_id AS "sampleId" FROM study_document WHERE user_id = $1 AND workspace = $2 ORDER BY created_at, id',
      [userId, workspace],
    ),
    database().query<SavedTurn>(
      'SELECT id, question, answer FROM study_turn WHERE user_id = $1 AND workspace = $2 ORDER BY created_at, id',
      [userId, workspace],
    ),
  ]);
  return { documents: documents.rows, turns: turns.rows };
}

export async function documentSources(userId: string, workspace: ChatSection, question: string) {
  const model = embeddingModel();
  const existing = await database().query<{ indexed: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM study_document d JOIN study_chunk c ON d.id = c.document_id WHERE d.user_id = $1 AND d.workspace = $2 AND c.embedding_model = $3) AS indexed',
    [userId, workspace, model],
  );
  if (!existing.rows[0].indexed) {
    throw new RequestError('Add a document indexed with the current Gemini embedding model.', 409);
  }
  const [embedding] = await embeddings([question], 'query', model);
  const result = await database().query<Citation>(
    `WITH scoped_chunks AS MATERIALIZED (
      SELECT d.name AS document, d.id AS document_id, c.position, c.page, c.excerpt, c.embedding
      FROM study_chunk c JOIN study_document d ON d.id = c.document_id
      WHERE d.user_id = $1 AND d.workspace = $2 AND c.embedding_model = $3
    ), lexical_query AS (
      SELECT string_agg(quote_literal(lexeme), ' | ')::tsquery AS query
      FROM unnest(tsvector_to_array(to_tsvector('english', $5))) AS terms(lexeme)
    ), dense_candidates AS (
      SELECT document_id, position, embedding <=> $4::vector AS distance
      FROM scoped_chunks
      WHERE embedding <=> $4::vector < 1
      ORDER BY distance, document_id, position
      LIMIT 15
    ), lexical_candidates AS (
      SELECT document_id, position, ts_rank_cd(search_vector, query) AS score
      FROM scoped_chunks
      CROSS JOIN lexical_query
      CROSS JOIN LATERAL (SELECT to_tsvector('english', excerpt) AS search_vector) AS lexical
      WHERE search_vector @@ query
      ORDER BY score DESC, document_id, position
      LIMIT 15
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
    LIMIT 5`,
    [userId, workspace, model, embedding, question],
  );
  return result.rows;
}

async function embeddings(text: string[], kind: 'document' | 'query', model: string) {
  if (!process.env.GEMINI_API_KEY?.trim()) throw new RequestError('Set GEMINI_API_KEY to enable PDF indexing and chat.', 503);
  try {
    return await embed(text, kind, model);
  } catch {
    throw new RequestError('Gemini embeddings are unavailable. Check the API key, embedding model, and quota, then retry.', 502);
  }
}

export async function saveDocument({
  userId, workspace, name, pages, pdf, sampleId,
}: {
  userId: string; workspace: ChatSection; name: string; pages: string[];
  pdf: Buffer | null; sampleId: string | null;
}) {
  const chunks = chunksFrom(pages);
  if (!chunks.length) throw new RequestError('The document contains no searchable text.', 422);
  const model = embeddingModel();
  const vectors = await embeddings(chunks.map(({ excerpt }) => excerpt), 'document', model);
  const id = crypto.randomUUID();
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    const document = await client.query<SavedDocument>(
      `INSERT INTO study_document (id, user_id, workspace, name, page_count, pdf, sample_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (user_id, workspace, sample_id) DO NOTHING
       RETURNING id, name, page_count AS "pageCount", pdf IS NOT NULL AS "hasPdf", sample_id AS "sampleId"`,
      [id, userId, workspace, name, pages.length, pdf, sampleId],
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
