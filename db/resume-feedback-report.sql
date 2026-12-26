-- Run privately as the database operator. Each result contributes one current rating.
SELECT date_trunc('week', updated_at AT TIME ZONE 'UTC')::date AS week_start,
       revision, kind, context, rating, reason, count(*) AS responses
FROM public.resume_feedback
GROUP BY 1, 2, 3, 4, 5, 6
ORDER BY week_start DESC, responses DESC, kind, context;
