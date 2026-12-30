import type { NextRequest } from 'next/server';
import { privateRoute } from '@/lib/private-route';
import { dailyUsage } from '@/lib/rate-limit';

export function GET(request: NextRequest) {
  return privateRoute(request, async userId => Response.json(await dailyUsage(userId)));
}
