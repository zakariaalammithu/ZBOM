-- ZBOM Access Requests — Supabase schema (1.0.88)
--
-- HOW TO RUN (Main Admin, one time):
--   1. Open https://supabase.com/dashboard -> your ZBOM project
--   2. Left sidebar -> SQL Editor -> New query
--   3. Paste this whole file -> Run
--   4. Success looks like: "Success. No rows returned"
-- Safe to run again: every statement is idempotent.
-- Existing accounts/data are NOT touched by this file.
--
-- What this enables: a signed-in company user who clicks a locked
-- module can press "Request Access" (optional note). The Main Admin
-- (Admin Panel -> Access Requests) or their Company Admin approves
-- (grants View) or rejects. Salary can never be requested.
--
-- Security: RLS ON, no policies; only the server-side secret key
-- reaches this table; the API enforces company scoping.

create extension if not exists pgcrypto;

create table if not exists public.access_requests (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  user_name text not null default '',
  company_id uuid,
  company_name text not null default '',
  department text not null default '',
  module_id text not null check (module_id !~* 'salar|sellary'),
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  reject_reason text not null default '',
  decided_by text not null default '',
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One pending request per user + module.
create unique index if not exists access_requests_pending_unique_idx
  on public.access_requests (user_id, module_id)
  where status = 'pending';

create index if not exists access_requests_company_idx
  on public.access_requests (company_id, status, created_at desc);

alter table public.access_requests enable row level security;

grant select, insert, update, delete on public.access_requests to service_role;
