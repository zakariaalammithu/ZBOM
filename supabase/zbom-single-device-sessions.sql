-- ZBOM 1.0.96 — single-device account enforcement.
-- One account, one computer at a time: every sign-in registers a
-- session row; signing in elsewhere revokes the older session and
-- that device is signed out at its next check with
-- "Your account was signed in on another computer."
-- profiles.device_limit lets the Main Admin allow a specific user
-- 2 devices (default 1).
-- Idempotent; touches no existing account data. Until this is run,
-- sign-in works exactly as before (enforcement simply inactive).

create extension if not exists pgcrypto;

create table if not exists public.user_sessions (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null,
  full_name text not null default '',
  company_id uuid,
  device_id text not null default '',
  device_name text not null default '',
  device_type text not null default '',
  surface text not null default '',
  remember_me boolean not null default false,
  created_at timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoke_reason text not null default ''
);

create index if not exists user_sessions_employee_idx
  on public.user_sessions (employee_id, created_at desc);

create index if not exists user_sessions_active_idx
  on public.user_sessions (last_active_at desc)
  where revoked_at is null;

alter table public.user_sessions enable row level security;

grant select, insert, update, delete
  on public.user_sessions to service_role;

alter table public.profiles
  add column if not exists device_limit integer not null default 1;
