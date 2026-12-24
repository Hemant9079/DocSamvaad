import { database } from './db';
import { RequestError } from './private-route';

type RateLimitOptions = {
  bucket: string;
  limit: number;
  windowSeconds: number;
};

/**
 * Atomic PostgreSQL-backed fixed-window rate limiter (no external Redis/SaaS required).
 */
export async function enforceRateLimit(userId: string, { bucket, limit, windowSeconds }: RateLimitOptions) {
  const windowMs = windowSeconds * 1000;
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);

  const result = await database().query<{ count: number }>(
    `INSERT INTO api_rate_limit (user_id, bucket, window_start, count)
     VALUES ($1, $2, $3, 1)
     ON CONFLICT (user_id, bucket, window_start)
     DO UPDATE SET count = api_rate_limit.count + 1
     RETURNING count`,
    [userId, bucket, windowStart.toISOString()],
  );

  // Best-effort opportunistic pruning (~2% of calls) so the table stays tiny.
  if (Math.random() < 0.02) {
    void database().query(
      "DELETE FROM api_rate_limit WHERE window_start < now() - interval '1 day'",
    ).catch(() => {});
  }

  if ((result.rows[0]?.count ?? 0) > limit) {
    throw new RequestError('Too many requests right now. Please wait a moment and try again.', 429);
  }
}
