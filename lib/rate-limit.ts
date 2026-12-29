import { database } from './db';
import { RequestError } from './private-route';
export { parseDailyLimit } from './study';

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
     RETURNING count`,
    [userId, bucket, windowStart.toISOString()],
  );

  // Best-effort opportunistic pruning (~2% of calls), keeping 2 days so daily UTC windows stay intact.
  if (Math.random() < 0.02) {
    void database().query(
      "DELETE FROM api_rate_limit WHERE window_start < now() - interval '2 days'",
    ).catch(() => {});
  }

  if ((result.rows[0]?.count ?? 0) > limit) {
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
    windowSeconds: 86_400,
    message: message ?? `Daily limit reached (${limit}/day). Please try again after midnight UTC.`,
  });
}
