-- ZBOM Remote Admin — Supabase schema (Batch 1, 1.0.52)
-- Plan: ~/workspace/zbom/remote-admin-plan.md (§3)
--
-- HOW TO RUN (Main Admin, one time):
--   1. Open https://supabase.com/dashboard -> project "mithubom@gmail.com's Project"
--   2. Left sidebar -> SQL Editor -> New query
--   3. Paste this whole file -> Run
--   4. Success looks like: "Success. No rows returned"
-- Safe to run again: every statement is idempotent.
--
-- Security: Row Level Security is ON for every table and there are NO
-- policies, so the anon/authenticated roles can read and write nothing.
-- Only the server-side secret key (Vercel env var, never in the
-- browser) can reach these tables. Password columns hold PBKDF2 hashes
-- only — never plaintext.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- profiles: one row per account the panel knows about.
-- password_credential / temp_credential are server-side only and are
-- never returned by any API route.
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null unique,
  full_name text not null default '',
  mobile text not null default '',
  telephone text not null default '',
  designation text not null default '',
  department text not null default '',
  company text not null default '',
  role text not null default 'standard_user'
    check (role in ('standard_user', 'power_user', 'master_user', 'department_head', 'admin')),
  active boolean not null default true,
  valid_until timestamptz,
  request_status text not null default 'none'
    check (request_status in ('none', 'pending', 'approved', 'rejected')),
  sub_admin_requested boolean not null default false,
  requested_department text not null default '',
  password_set boolean not null default false,
  password_credential jsonb,
  temp_credential jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);

-- ---------------------------------------------------------------------
-- module_access / module_grants: single-row whole-set stores.
-- synced_* = the set as of the last reverse import from the office;
-- the export file carries it as the base for the whole-set
-- base-match rule (plan §7.5).
-- ---------------------------------------------------------------------
create table if not exists public.module_access (
  id int primary key check (id = 1),
  user_denies jsonb not null default '{}'::jsonb,
  department_denies jsonb not null default '{}'::jsonb,
  synced_user_denies jsonb not null default '{}'::jsonb,
  synced_department_denies jsonb not null default '{}'::jsonb,
  updated_at timestamptz,
  updated_by text
);

create table if not exists public.module_grants (
  id int primary key check (id = 1),
  grants jsonb not null default '{}'::jsonb,
  synced_grants jsonb not null default '{}'::jsonb,
  updated_at timestamptz,
  updated_by text
);

-- ---------------------------------------------------------------------
-- recovery_requests: mirrors desktop account-recovery-requests.json.
-- ---------------------------------------------------------------------
create table if not exists public.recovery_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null,
  requested_at timestamptz not null default now(),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  reviewed_at timestamptz,
  reviewed_by text,
  note text not null default ''
);

-- ---------------------------------------------------------------------
-- user_activity: append-only panel log (pruned to 2000 by the API).
-- ---------------------------------------------------------------------
create table if not exists public.user_activity (
  id uuid primary key default gen_random_uuid(),
  actor text not null,
  action text not null,
  target_employee_id text,
  detail jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- pending_ops: absolute-state ops waiting for the next signed export.
-- exported_file_id is null until the op ships in an update file.
-- ---------------------------------------------------------------------
create table if not exists public.pending_ops (
  id uuid primary key default gen_random_uuid(),
  op jsonb not null,
  created_at timestamptz not null default now(),
  created_by text not null default '',
  exported_file_id text
);

-- ---------------------------------------------------------------------
-- update_files: export log. status/applied_* are filled from the
-- reverse import once the office confirms the apply.
-- ---------------------------------------------------------------------
create table if not exists public.update_files (
  file_id text primary key,
  created_at timestamptz not null default now(),
  created_by text not null default '',
  base_fingerprint text not null default '',
  ops_summary jsonb not null default '{}'::jsonb,
  status text not null default 'exported'
    check (status in ('exported', 'applied', 'unknown')),
  applied_at timestamptz,
  applied_by_pc text
);

-- ---------------------------------------------------------------------
-- sync_state: single row. last_office_import_at stays NULL until the
-- first reverse import — export is disabled while it is null
-- (fail closed, plan §3).
-- ---------------------------------------------------------------------
create table if not exists public.sync_state (
  id int primary key check (id = 1),
  last_office_fingerprint text,
  last_office_import_at timestamptz,
  last_export_file_id text
);

-- Structural single rows (empty rule sets; no accounts are seeded).
insert into public.module_access (id) values (1) on conflict (id) do nothing;
insert into public.module_grants (id) values (1) on conflict (id) do nothing;
insert into public.sync_state (id) values (1) on conflict (id) do nothing;

-- Row Level Security: on, with no policies = deny-all for
-- anon/authenticated. The service-role/secret key bypasses RLS and is
-- used server-side only.
alter table public.profiles enable row level security;
alter table public.module_access enable row level security;
alter table public.module_grants enable row level security;
alter table public.recovery_requests enable row level security;
alter table public.user_activity enable row level security;
alter table public.pending_ops enable row level security;
alter table public.update_files enable row level security;
alter table public.sync_state enable row level security;

-- Table GRANTs (1.0.62): Supabase stopped auto-granting new public
-- tables to Data API roles (new projects from 2026-05-30, all
-- projects from 2026-10-30). Without these grants PostgREST returns
-- 403 / code 42501 "permission denied for table ..." even for
-- service_role (BYPASSRLS does not bypass table grants). Grant to
-- service_role ONLY -- never anon/authenticated, which would defeat
-- the RLS deny-all posture above. Idempotent: safe to run again.
grant select, insert, update, delete on table public.profiles, public.module_access, public.module_grants, public.recovery_requests, public.user_activity, public.pending_ops, public.update_files, public.sync_state to service_role;
notify pgrst, 'reload schema';
