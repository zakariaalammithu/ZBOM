-- ZBOM website shared masters — Supabase schema (1.0.58)
--
-- HOW TO RUN (Main Admin, one time):
--   1. Open https://supabase.com/dashboard -> project "mithubom@gmail.com's Project"
--   2. Left sidebar -> SQL Editor -> New query
--   3. Paste this whole file -> Run
--   4. Success looks like: "Success. No rows returned"
-- Safe to run again: every statement is idempotent.
--
-- Security: Row Level Security is ON and there are NO policies, so the
-- anon/authenticated roles can read and write nothing. Only the
-- server-side secret key (Vercel env var, never in the browser) can
-- reach this table. Manpower payloads are stripped of salary fields
-- server-side before storage — salary never leaves the office.

create table if not exists public.masters (
  key text primary key
    check (key in ('manpower', 'machineProfile', 'sapAssistant', 'diaWiseSummary')),
  payload jsonb not null,
  row_count int not null default 0,
  source_filename text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);

alter table public.masters enable row level security;

-- Table GRANTs (1.0.62): Supabase stopped auto-granting new public
-- tables to Data API roles (new projects from 2026-05-30, all
-- projects from 2026-10-30). Without these grants PostgREST returns
-- 403 / code 42501 "permission denied for table ..." even for
-- service_role (BYPASSRLS does not bypass table grants). Grant to
-- service_role ONLY -- never anon/authenticated, which would defeat
-- the RLS deny-all posture above. Idempotent: safe to run again.
grant select, insert, update, delete on table public.masters to service_role;
notify pgrst, 'reload schema';
