import { database } from './db';
import { RequestError } from './private-route';
import { parseDailyLimit } from './study';
import type { PoolClient } from 'pg';

const daySeconds = 86_400;

export function dailyLimits() {
  return {
    edits: { bucket: 'ai-assistant-daily', limit: parseDailyLimit(process.env.AI_ASSISTANT_DAILY_LIMIT, 35) },
    regenerations: { bucket: 'resume-latex-daily', limit: parseDailyLimit(process.env.RESUME_LATEX_DAILY_LIMIT, 10) },
    suggestions: { bucket: 'ai-assistant-suggest-daily', limit: parseDailyLimit(process.env.AI_SUGGEST_DAILY_LIMIT, 120) },
  };
}

export async function dailyUsage(userId: string) {
  const limits = dailyLimits();
  const dayMs = daySeconds * 1000;
  const start = Math.floor(Date.now() / dayMs) * dayMs;
  const { rows } = await database().query<{ bucket: string; count: number }>(
    `SELECT bucket, count FROM api_rate_limit
     WHERE user_id = $1 AND window_start = $2 AND bucket = ANY($3::text[])`,
    [userId, new Date(start).toISOString(), Object.values(limits).map(item => item.bucket)],
  );
  const counts = new Map(rows.map(row => [row.bucket, row.count]));
  return {
    resetsAt: new Date(start + dayMs).toISOString(),
    limits: Object.entries(limits).map(([key, { bucket, limit }]) => ({
      key,
      limit,
      remaining: Math.max(0, limit - (counts.get(bucket) ?? 0)),
    })),
  };
}

type RateLimitOptions = {
  bucket: string;
  limit: number;
  windowSeconds: number;
  message?: string;
};

/**
 * Atomic PostgreSQL-backed fixed-window rate limiter (no external Redis/SaaS required).
 */
export async function enforceRateLimit(
  userId: string,
  { bucket, limit, windowSeconds, message }: RateLimitOptions,
  client: Pick<PoolClient, 'query'> = database(),
) {
  const windowMs = windowSeconds * 1000;
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);

  const result = await client.query<{ count: number }>(
    `INSERT INTO api_rate_limit (user_id, bucket, window_start, count)
     VALUES ($1, $2, $3, 1)
     ON CONFLICT (user_id, bucket, window_start)
     DO UPDATE SET count = api_rate_limit.count + 1
     WHERE api_rate_limit.count < $4
     RETURNING count`,
    [userId, bucket, windowStart.toISOString(), limit],
  );

  // Best-effort opportunistic pruning (~2% of calls), keeping 2 days so daily UTC windows stay intact.
  if (Math.random() < 0.02) {
    void database().query(
      "DELETE FROM api_rate_limit WHERE window_start < now() - interval '2 days'",
    ).catch(() => {});
  }

  if (!result.rows.length || result.rows[0].count > limit) {
    throw new RequestError(
      message ?? 'Too many requests right now. Please wait a moment and try again.',
      429,
    );
  }
}

export function editLimitMessage(limit: number) {
  return `Daily AI editing limit reached (${limit}/day). Quick edits still work — your AI quota resets at midnight UTC.`;
}

// A separate bucket per proposal lets the existing counter cleanup expire unused IDs.
export async function createEditProposal(userId: string) {
  const id = crypto.randomUUID();
  await database().query(
    `INSERT INTO api_rate_limit (user_id, bucket, window_start, count)
     VALUES ($1, $2, now(), 0)`,
    [userId, 'ai-proposal:' + id],
  );
  return id;
}

export async function applyEditProposal(userId: string, proposalId: string) {
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    const key = [userId, 'ai-proposal:' + proposalId];
    const proposal = await client.query<{ count: number }>(
      `SELECT count FROM api_rate_limit
       WHERE user_id = $1 AND bucket = $2 AND window_start > now() - interval '24 hours'
       FOR UPDATE`,
      key,
    );
    if (!proposal.rows.length) throw new RequestError('This proposal has expired. Request a new edit.', 409);
    // A retry after a lost response must succeed without charging again.
    if (proposal.rows[0].count === 0) {
      const { bucket, limit } = dailyLimits().edits;
      await enforceRateLimit(userId, {
        bucket, limit, windowSeconds: daySeconds, message: editLimitMessage(limit),
      }, client);
      await client.query('UPDATE api_rate_limit SET count = 1 WHERE user_id = $1 AND bucket = $2', key);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function enforceDailyLimit(
  userId: string,
  bucket: string,
  limit: number,
  message?: string,
) {
  return enforceRateLimit(userId, {
    bucket,
    limit,
    windowSeconds: daySeconds,
    message: message ?? `Daily limit reached (${limit}/day). Please try again after midnight UTC.`,
  });
}
