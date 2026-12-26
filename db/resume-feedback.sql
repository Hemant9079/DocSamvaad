CREATE TABLE IF NOT EXISTS public.resume_feedback (
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  result_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('edit','match')),
  context text NOT NULL,
  rating text NOT NULL CHECK (rating IN ('accurate','partial','incorrect')),
  reason text,
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, result_id)
);
