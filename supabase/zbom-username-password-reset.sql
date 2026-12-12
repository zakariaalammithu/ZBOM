-- ZBOM 1.0.92 — text usernames + forgot-password requests.
-- Run once in Supabase -> SQL Editor -> New query -> Run.
-- Idempotent: safe to run again. Existing accounts/data untouched.
--
-- 1) profiles.username: optional text sign-in name (e.g.
--    "zakariaalammithu"). One username = one user, case-insensitive,
--    enforced by the partial unique index below plus API checks
--    (a username also may not collide with another account's
--    Employee ID or email, so sign-in is never ambiguous).
-- 2) password_reset_requests: "Forgot password?" requests from the
--    sign-in screen. The Admin sees them in the Admin Panel and
--    resets with a one-time temporary password (forced change at
--    next sign-in). No email is sent (no mail service configured).

alter table public.profiles
  add column if not exists username text not null default '';

-- Remembered (7-day) sessions issued before this timestamp are
-- invalidated when the password changes / is reset by the Admin.
alter table public.profiles
  add column if not exists password_changed_at timestamptz;

create unique index if not exists profiles_username_unique_idx
  on public.profiles (lower(username))
  where username <> '';

create table if not exists public.password_reset_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null default '',
  username text not null default '',
  identifier text not null default '',
  full_name text not null default '',
  company_id uuid,
  status text not null default 'pending'
    check (status in ('pending', 'done', 'rejected')),
  note text not null default '',
  requested_at timestamptz not null default now(),
  handled_by text not null default '',
  handled_at timestamptz
);

create index if not exists password_reset_requests_pending_idx
  on public.password_reset_requests (status, requested_at desc);

alter table public.password_reset_requests enable row level security;

grant select, insert, update, delete
  on public.password_reset_requests to service_role;
