import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceRateLimit } from '@/lib/rate-limit';
import { parseFeedback } from '@/lib/resume-feedback';

export function POST(request:NextRequest) {
  return privateRoute(request, async userId => {
    await enforceRateLimit(userId,{bucket:'resume-feedback',limit:60,windowSeconds:600});
    if (Number(request.headers.get('content-length')) > 1024) throw new RequestError('Feedback too large.',413);
    const input = parseFeedback(await request.json().catch(()=>null));
    if (!input) throw new RequestError('Choose a rating and a valid reason.',400);
    const {id,kind,context,rating,reason} = input;
    await database().query(`
      INSERT INTO public.resume_feedback (user_id,result_id,kind,context,rating,reason)
      VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (user_id,result_id) DO UPDATE SET
        rating=excluded.rating, reason=excluded.reason, updated_at=now()`,
      [userId,id,kind,context,rating,reason]);
    return Response.json({saved:true});
  });
}
