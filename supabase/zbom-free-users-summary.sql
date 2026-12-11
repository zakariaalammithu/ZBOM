-- ZBOM Free Users + User Summary — Supabase schema (1.0.68, Access
-- Management Batch B2).
--
-- Run AFTER supabase/zbom-company-foundation.sql (Batch B1), which
-- adds profiles.company_id / email / phone / country / company_name /
-- last_active_at and the 'free_user' role. This file is idempotent:
-- running it again changes nothing.
--
-- What it adds:
--   * guest_usage_daily — anonymous daily aggregate counter for guest
--     calculator use (date + count only; NO IP address, NO identity,
--     NO per-visitor row is ever stored).
--   * Free-user uniqueness: a free account is company_id NULL +
--     role 'free_user' + employee_id = email. The B1 unique index
--     (company_id, employee_id) does not constrain NULL company rows
--     in Postgres, so partial unique indexes close that gap.
--   * Indexes for the admin User Summary (last_active_at lookups).
--
-- Until this file (and the B1 file) is run, free registration and
-- the User Summary answer an honest 503 naming the file to run;
-- guest calculators keep working in the browser.

-- ---------------------------------------------------------------------
-- guest_usage_daily: one row per day, count of guest calculator
-- days (the browser pings at most once per day; the server stores
-- only the date and the running total).
-- ---------------------------------------------------------------------
create table if not exists public.guest_usage_daily (
  usage_date date primary key,
  guest_count bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- profiles: free-user fields (repeated from B1 so this file also
-- works if only part of B1 was applied; all idempotent).
-- ---------------------------------------------------------------------
alter table if exists public.profiles
  add column if not exists email text not null default '';
alter table if exists public.profiles
  add column if not exists phone text not null default '';
alter table if exists public.profiles
  add column if not exists country text not null default '';
alter table if exists public.profiles
  add column if not exists company_name text not null default '';
alter table if exists public.profiles
  add column if not exists last_active_at timestamptz;

-- Free-user email / ID uniqueness (company_id NULL rows).
do $$
begin
  if to_regclass('public.profiles') is not null then
    execute $idx$
    create unique index if not exists profiles_free_employee_unique
      on public.profiles (employee_id)
      where company_id is null and role = 'free_user'
    $idx$;
  end if;
end $$;

do $$
begin
  if to_regclass('public.profiles') is not null then
    execute $idx$
    create unique index if not exists profiles_free_email_unique
      on public.profiles (lower(email))
      where role = 'free_user' and email <> ''
    $idx$;
  end if;
end $$;

-- User Summary: active-today/week/month counts read last_active_at.
do $$
begin
  if to_regclass('public.profiles') is not null then
    execute $idx$
    create index if not exists profiles_last_active_idx
      on public.profiles (last_active_at desc)
    $idx$;
  end if;
end $$;

do $$
begin
  if to_regclass('public.profiles') is not null then
    execute $idx$
    create index if not exists profiles_role_idx
      on public.profiles (role)
    $idx$;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Grants: the server talks to Supabase with the service_role /
-- secret key only. No anon/authenticated access is granted.
-- ---------------------------------------------------------------------
grant select, insert, update, delete
  on public.guest_usage_daily to service_role;
grant select, insert, update, delete
  on public.profiles to service_role;

-- Row level security stays on with no public policies: only the
-- service_role key (server-side, never in the browser) can read or
-- write these tables.
alter table if exists public.guest_usage_daily enable row level security;
