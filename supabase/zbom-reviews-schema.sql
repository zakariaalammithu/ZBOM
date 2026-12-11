-- ZBOM Reviews — Supabase schema (1.0.63, parity Batch C)
--
-- HOW TO RUN (Main Admin, one time):
--   1. Open https://supabase.com/dashboard -> your ZBOM project
--   2. Left sidebar -> SQL Editor -> New query
--   3. Paste this whole file -> Run
--   4. Success looks like: "Success. No rows returned"
--   5. Wait about 10 seconds, then reload the ZBOM website.
-- Safe to run again: every statement is idempotent.
--
-- What this enables: the floating ★ Review button on the website —
-- signed-in users leave ONE active review (4 or 5 stars only, same
-- rules as the desktop app), everyone can read the visible reviews,
-- and only the Main Admin can hide / unhide / remove a review.
--
-- Security: Row Level Security is ON and there are NO policies, so
-- the anon/authenticated roles can read and write nothing. Only the
-- server-side secret key (Vercel env var, never in the browser) can
-- reach this table; the API enforces the review rules on every
-- route (api/_parity.cjs).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- reviews: one row per submitted review. user_id is the Employee ID
-- (lowercase; "31001625" for the Main Admin). history keeps every
-- create / update / hide / unhide / remove action, like desktop.
-- ---------------------------------------------------------------------
create table if not exists public.reviews (
  id text primary key,
  user_id text not null,
  user_name text not null default '',
  stars int not null check (stars in (4, 5)),
  comment text not null default '' check (char_length(comment) <= 1000),
  hidden boolean not null default false,
  removed boolean not null default false,
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One ACTIVE review per user (desktop rule): a removed review no
-- longer counts, so the user can submit a fresh one afterwards.
create unique index if not exists reviews_one_active_per_user
  on public.reviews (user_id) where not removed;
create index if not exists reviews_created_idx
  on public.reviews (created_at desc);

-- Row Level Security: on, with no policies = deny-all for
-- anon/authenticated. The service-role/secret key bypasses RLS and
-- is used server-side only.
alter table public.reviews enable row level security;

-- Table GRANT (1.0.62 lesson): Supabase stopped auto-granting new
-- public tables to Data API roles, so without this grant PostgREST
-- returns 403 / code 42501 "permission denied for table reviews"
-- even for service_role. Grant to service_role ONLY -- never
-- anon/authenticated, which would defeat the RLS deny-all posture.
grant select, insert, update, delete on table public.reviews to service_role;
notify pgrst, 'reload schema';
