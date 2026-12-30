import { database } from './db';
import { RequestError } from './private-route';
import { parseDailyLimit } from './study';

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
) {
  const windowMs = windowSeconds * 1000;
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);

  const result = await database().query<{ count: number }>(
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
