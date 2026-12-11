-- ZBOM Online Messages — message options (1.0.70, Access Management
-- Batch C2): reply/quote, emoji reactions, forward, star, pin,
-- edit, delete for everyone / for me, message info, group mentions.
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
-- before and only the message-option actions (react / star / pin /
-- edit / delete / forward / starred list, and sends carrying a
-- reply or a mention) answer an honest "not available yet" (503)
-- — nothing is silently dropped or faked. Old conversations and
-- old messages need no backfill: every new column is optional.
--
-- Rules enforced by the API (api/_messages.cjs), not by these
-- tables:
--   * Only the author can edit a message or delete it for
--     everyone. Delete for me changes only that user's view.
--   * A reply must reference a message in the same conversation.
--   * Reactions and forward respect the company + block rules:
--     a forward target is same-company or the Main Admin, and a
--     blocked pair cannot forward to each other.
--   * Pin is in-conversation (every participant sees the pinned
--     banner, up to 3 per chat); star is personal.
--   * Mentions only name members of the same group.
--
-- Security: Row Level Security is ON and there are NO policies, so
-- the anon/authenticated roles can read and write nothing. Only
-- the server-side secret key (Vercel env var, never in the
-- browser) can reach these tables. GRANTs go to service_role ONLY
-- (1.0.62 lesson: Supabase no longer auto-grants new tables).
-- Salary is never stored online — this migration adds no salary
-- column anywhere.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- msg_messages option columns (all optional; old rows stay valid):
--   reply_to_id         the quoted message (same conversation)
--   edited_at           set when the author edits the message
--   deleted_for_everyone  body is cleared by the API on delete
--   deleted_for         jsonb array of employee ids who deleted
--                       the message for themselves only
--   pinned / pinned_by / pinned_at   in-conversation pin
--   forwarded           the message arrived via Forward
--   mentions            jsonb array of mentioned employee ids
--                       (group messages only)
-- ---------------------------------------------------------------------
alter table public.msg_messages
  add column if not exists reply_to_id text;
alter table public.msg_messages
  add column if not exists edited_at timestamptz;
alter table public.msg_messages
  add column if not exists deleted_for_everyone boolean not null default false;
alter table public.msg_messages
  add column if not exists deleted_for jsonb not null default '[]'::jsonb;
alter table public.msg_messages
  add column if not exists pinned boolean not null default false;
alter table public.msg_messages
  add column if not exists pinned_by text;
alter table public.msg_messages
  add column if not exists pinned_at timestamptz;
alter table public.msg_messages
  add column if not exists forwarded boolean not null default false;
alter table public.msg_messages
  add column if not exists mentions jsonb not null default '[]'::jsonb;
create index if not exists msg_messages_reply_idx
  on public.msg_messages (reply_to_id);
create index if not exists msg_messages_pinned_idx
  on public.msg_messages (conversation_id, pinned);

-- ---------------------------------------------------------------------
-- msg_reactions: one reaction per (message, employee). Reacting
-- again replaces it; reacting with no emoji removes the row.
-- company_id scopes the row to the conversation's company
-- (Employee IDs are only unique inside a company).
-- ---------------------------------------------------------------------
create table if not exists public.msg_reactions (
  message_id text not null references public.msg_messages (id) on delete cascade,
  employee_id text not null,
  emoji text not null,
  company_id uuid references public.companies (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, employee_id)
);
create index if not exists msg_reactions_employee_idx
  on public.msg_reactions (employee_id);

-- ---------------------------------------------------------------------
-- msg_stars: personal starred messages, one row per
-- (message, employee). Only the owner ever sees their stars.
-- ---------------------------------------------------------------------
create table if not exists public.msg_stars (
  message_id text not null references public.msg_messages (id) on delete cascade,
  employee_id text not null,
  company_id uuid references public.companies (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, employee_id)
);
create index if not exists msg_stars_employee_idx
  on public.msg_stars (employee_id);

-- Row Level Security: on, with no policies = deny-all for
-- anon/authenticated. The service-role/secret key bypasses RLS and
-- is used server-side only.
alter table public.msg_reactions enable row level security;
alter table public.msg_stars enable row level security;

grant select, insert, update, delete on table public.msg_reactions, public.msg_stars to service_role;
notify pgrst, 'reload schema';
