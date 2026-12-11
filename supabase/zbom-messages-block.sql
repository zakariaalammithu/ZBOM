-- ZBOM Online Messages — block / unblock (1.0.69, Access Management
-- Batch C1).
--
-- HOW TO RUN (Main Admin, one time):
--   1. Open https://supabase.com/dashboard -> your ZBOM project
--   2. Left sidebar -> SQL Editor -> New query
--   3. Paste this whole file -> Run
--   4. Success looks like: "Success. No rows returned"
--   5. Wait about 10 seconds, then reload the ZBOM website.
-- Safe to run again: every statement is idempotent.
--
-- RUN ORDER: after zbom-messages-schema.sql and
-- zbom-company-foundation.sql (company_id references companies).
-- Until this file runs, online Messages keep working exactly as
-- before and only the Block / Blocked users actions answer an
-- honest "not available yet" (503) — nothing is silently faked.
--
-- Rules enforced by the API (api/_messages.cjs), not by this table:
--   * Same-company users message directly; cross-company direct
--     messages are blocked server-side. Anyone (company or free
--     account) can message the Main Admin directly, and the Main
--     Admin can message anyone. The Main Admin can never be blocked.
--   * A blocked person can no longer send direct messages to the
--     blocker (generic cannot-send answer, nothing leaked), and
--     their group messages are hidden for the blocker. The blocker
--     unblocks anytime; the Main Admin can remove any block.
--
-- Security: Row Level Security is ON and there are NO policies, so
-- the anon/authenticated roles can read and write nothing. Only the
-- server-side secret key (Vercel env var, never in the browser) can
-- reach this table. GRANTs go to service_role ONLY (1.0.62 lesson:
-- Supabase no longer auto-grants new tables). Salary is never stored
-- online — this migration adds no salary column anywhere.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- message_blocks: one row per (company, blocker, blocked) pair.
-- company_id is the blocker's company (for a Main Admin block, the
-- blocked person's company; NULL for a free account, which can only
-- reach the Main Admin and therefore has nobody to block in
-- practice). Employee IDs are only unique inside a company, so the
-- unique pair is scoped by company_id; a second partial unique
-- index covers the NULL-company rows, which a plain unique index
-- would treat as distinct.
-- ---------------------------------------------------------------------
create table if not exists public.message_blocks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies (id) on delete cascade,
  blocker_id text not null,
  blocked_id text not null,
  created_at timestamptz not null default now(),
  check (blocker_id <> blocked_id)
);
create unique index if not exists message_blocks_pair_idx
  on public.message_blocks (company_id, blocker_id, blocked_id);
create unique index if not exists message_blocks_pair_null_company_idx
  on public.message_blocks (blocker_id, blocked_id)
  where company_id is null;
create index if not exists message_blocks_blocker_idx
  on public.message_blocks (blocker_id);
create index if not exists message_blocks_blocked_idx
  on public.message_blocks (blocked_id);

-- Row Level Security: on, with no policies = deny-all for
-- anon/authenticated. The service-role/secret key bypasses RLS and
-- is used server-side only.
alter table public.message_blocks enable row level security;

grant select, insert, update, delete on table public.message_blocks to service_role;
notify pgrst, 'reload schema';
