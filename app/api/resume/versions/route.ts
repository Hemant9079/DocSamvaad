import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceRateLimit } from '@/lib/rate-limit';
import { normalizeResumeStyle, renderResumeLatex, validateStructuredResume } from '@/lib/resume-document';

export function GET(request: NextRequest) {
  return privateRoute(request, async userId => {
    const { rows } = await database().query(
      'SELECT to_json(snapshots) AS versions FROM resume_versions WHERE user_id = $1', [userId]);
    return Response.json(rows[0]?.versions ?? []);
  });
}

export function POST(request: NextRequest) {
  return privateRoute(request, async userId => {
    await enforceRateLimit(userId, {bucket:'cv-versions',limit:100,windowSeconds:600});
    const max = 240000;
    if (Number(request.headers.get('content-length')) > max) throw new RequestError('Version too large.',413);
    const body = await request.text();
    if (Buffer.byteLength(body) > max) throw new RequestError('Version too large.',413);
    let input;
    try { input = JSON.parse(body); }
    catch { throw new RequestError('Invalid version body.',400); }
    if (!input || typeof input.name !== 'string' || typeof input.latex !== 'string' ||
        !input.latex.trim() || !input.style || typeof input.style !== 'object' ||
        Object.values(input.style).some(v => !['number','string'].includes(typeof v)))
      throw new RequestError('Invalid CV version.',400);
    const parsed = input.data ? validateStructuredResume(input.data) : null;
    const style = normalizeResumeStyle(input.style);
    // Extraction limits can trim long fields. Preserve the exact source in that case.
    const data = parsed && renderResumeLatex(parsed,style) === input.latex ? parsed : null;
    const cv = {name:input.name.slice(0,160), style, latex:input.latex, data};
    // Serialize concurrent writes per account and cap history in the same statement.
    await database().query(`
      INSERT INTO resume_versions AS v (user_id,snapshots)
      VALUES ($1,ARRAY[jsonb_build_object('id',$2::text,'created',clock_timestamp(),'cv',$3::jsonb)])
      ON CONFLICT (user_id) DO UPDATE SET snapshots =
        EXCLUDED.snapshots || v.snapshots[1:19]
      WHERE v.snapshots[1]->'cv' IS DISTINCT FROM $3::jsonb`,
      [userId,crypto.randomUUID(),JSON.stringify(cv)]);
    return Response.json({saved:true});
  });
}
