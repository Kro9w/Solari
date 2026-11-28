-- Preserve the active LLE taxonomy reference used by each attempt.
-- These columns are additive and do not alter existing answers or scores.

alter table public.exam_sessions
  add column if not exists tos_version text,
  add column if not exists tos_snapshot jsonb;

alter table public.exam_results
  add column if not exists tos_version text,
  add column if not exists tos_snapshot jsonb;

