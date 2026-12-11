-- ZBOM Company Foundation — Supabase schema (1.0.67, Access
-- Management Batch B1)
--
-- HOW TO RUN (Main Admin, one time):
--   1. Open https://supabase.com/dashboard -> your ZBOM project
--   2. Left sidebar -> SQL Editor -> New query
--   3. Paste this whole file -> Run
--   4. Success looks like: "Success. No rows returned"
--   5. Wait about 10 seconds, then reload the ZBOM website.
-- Safe to run again: every statement is idempotent.
--
-- RUN ORDER: after the earlier schema files (remote-admin, masters,
-- messages, reviews, persist, roles-widening, grants-fix). Tables
-- that do not exist yet are skipped by the "if exists" guards, so a
-- missing optional table never aborts the whole migration — run that
-- table's schema file, then run this file again.
--
-- What this enables (Batch B1):
--   * Square Fashions becomes Company #1 (slug 'square-fashions');
--     every existing private row is backfilled to it. Nothing is
--     deleted and no existing value is changed.
--   * companies / company_applications / support_access_grants /
--     audit_log for the application + Super Admin approval flow and
--     consent-based, time-boxed support access.
--   * company_id on every private table; the API filters every
--     private query by the signed-in user's company and answers a
--     cross-company ID with the same 404 as a missing one.
--   * profiles gains email / phone / country / company_name /
--     last_active_at and the roles 'company_admin' + 'free_user'
--     (free registration UI is Batch B2; the schema allows it now).
--     Free users have company_id NULL and calculators only.
--   * Reviews stay platform-public without a company name; their
--     company_id is recorded for moderation context only.
--
-- Unique-key changes (needed so two companies can each have their
-- own Employee ID "1001", their own masters, rules and chats):
--   profiles      employee_id unique        -> (company_id, employee_id)
--   masters       key primary key           -> (company_id, key)
--   module_access / module_grants / sync_state
--                 single row id=1           -> one row per company
--   msg_conversations pair_key unique       -> (company_id, pair_key)
--   reviews       one active per user       -> one active per
--                                              (company, user)
-- The (company_id, ...) indexes are NOT partial: PostgREST upserts
-- (on_conflict=company_id,key etc.) cannot infer a partial index.
-- Rows with company_id NULL (free users) are therefore distinct in
-- the profiles index; the API enforces free-account uniqueness
-- server-side (Batch B2 registration checks before insert).
--
-- Security: Row Level Security is ON for every table and there are
-- NO policies, so the anon/authenticated roles can read and write
-- nothing. Only the server-side secret key (Vercel env var, never in
-- the browser) can reach these tables. GRANTs go to service_role
-- ONLY (1.0.62 lesson: Supabase no longer auto-grants new tables).
-- Salary is never stored online — this migration adds no salary
-- column anywhere.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- companies: one row per tenant. Square Fashions is Company #1.
-- plan is a label only for now ('free' default) — no pricing.
-- status 'closed' blocks that company's private access server-side.
-- ---------------------------------------------------------------------
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  country text not null default '',
  status text not null default 'active'
    check (status in ('active', 'closed')),
  plan text not null default 'free',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text not null default ''
);

insert into public.companies (name, slug, country, status, plan, created_by)
values ('Square Fashions', 'square-fashions', 'Bangladesh', 'active', 'free', 'system')
on conflict (slug) do nothing;

-- ---------------------------------------------------------------------
-- company_applications: public "apply for a company workspace" form.
-- Super Admin approves (creates the company + its Company Admin with
-- a one-time temporary password) or rejects. reviewed_* / company_id
-- record the decision.
-- ---------------------------------------------------------------------
create table if not exists public.company_applications (
  id uuid primary key default gen_random_uuid(),
  applicant_name text not null default '',
  email text not null default '',
  phone text not null default '',
  company_name text not null default '',
  country text not null default '',
  message text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  reviewed_by text,
  reviewed_at timestamptz,
  company_id uuid references public.companies (id),
  created_at timestamptz not null default now()
);
create index if not exists company_applications_status_idx
  on public.company_applications (status, created_at desc);

-- ---------------------------------------------------------------------
-- support_access_grants: the Super Admin does NOT see another
-- company's private data by default. Support access needs the
-- Company Admin's consent, is time-boxed (starts_at/expires_at) and
-- every step is audit-logged. status flow:
--   pending -> approved (consent given, window runs)
--           -> rejected | revoked | expired (window passed)
-- ---------------------------------------------------------------------
create table if not exists public.support_access_grants (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  requested_by text not null default '',
  approved_by text,
  reason text not null default '',
  duration_hours int not null default 24,
  starts_at timestamptz,
  expires_at timestamptz,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'revoked', 'expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_access_company_idx
  on public.support_access_grants (company_id, status, expires_at desc);

-- ---------------------------------------------------------------------
-- audit_log: append-only platform/company audit (company created /
-- closed / plan changed, application decided, support requested /
-- approved / revoked / used, sealed-file company mismatch, ...).
-- company_id is NULL for platform-level events.
-- ---------------------------------------------------------------------
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies (id) on delete set null,
  actor text not null default '',
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_company_idx
  on public.audit_log (company_id, created_at desc);
create index if not exists audit_log_created_idx
  on public.audit_log (created_at desc);

-- ---------------------------------------------------------------------
-- profiles: company membership + free-user fields + new roles.
-- company_id NULL + role 'free_user' = free account (calculators
-- only). Existing rows backfill to Square Fashions below.
-- ---------------------------------------------------------------------
alter table if exists public.profiles
  add column if not exists company_id uuid references public.companies (id);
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

alter table if exists public.profiles
  drop constraint if exists profiles_role_check;
alter table if exists public.profiles
  add constraint profiles_role_check
  check (role in ('standard_user', 'power_user', 'master_user',
                  'department_head', 'admin', 'company_admin',
                  'free_user'));

-- Employee ID is unique PER COMPANY now, not globally.
alter table if exists public.profiles
  drop constraint if exists profiles_employee_id_key;
do $$
begin
  if to_regclass('public.profiles') is not null then
    execute $idx$
    create unique index if not exists profiles_company_employee_unique
      on public.profiles (company_id, employee_id)
    $idx$;
  end if;
end $$;

do $$
begin
  if to_regclass('public.profiles') is not null then
    execute $idx$
    create index if not exists profiles_company_idx
      on public.profiles (company_id)
    $idx$;
  end if;
end $$;

do $$
begin
  if to_regclass('public.profiles') is not null then
    execute $idx$
    create index if not exists profiles_email_idx
      on public.profiles (lower(email)) where email <> ''
    $idx$;
  end if;
end $$;
-- ---------------------------------------------------------------------
-- company_id on every other private table.
-- ---------------------------------------------------------------------
alter table if exists public.module_access
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.module_grants
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.recovery_requests
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.user_activity
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.pending_ops
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.update_files
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.sync_state
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.masters
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.msg_conversations
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.msg_members
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.msg_messages
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.msg_reads
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.msg_attachments
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.reviews
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.bom_check_history
  add column if not exists company_id uuid references public.companies (id);
alter table if exists public.department_files
  add column if not exists company_id uuid references public.companies (id);

-- ---------------------------------------------------------------------
-- Backfill: everything that exists today belongs to Square Fashions
-- (free users keep company_id NULL by design).
-- ---------------------------------------------------------------------
do $$
declare
  square_id uuid;
  t text;
begin
  select id into square_id from public.companies where slug = 'square-fashions';
  if square_id is null then
    raise exception 'Square Fashions company row is missing';
  end if;

  if to_regclass('public.profiles') is not null then
    update public.profiles set company_id = square_id
      where company_id is null and role <> 'free_user';
  end if;

  foreach t in array array[
    'module_access', 'module_grants', 'recovery_requests',
    'user_activity', 'pending_ops', 'update_files', 'sync_state',
    'masters', 'msg_conversations', 'msg_members', 'msg_messages',
    'msg_reads', 'msg_attachments', 'reviews', 'bom_check_history',
    'department_files'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format(
        'update public.%I set company_id = $1 where company_id is null', t)
        using square_id;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Per-company unique keys (after backfill, so no NULL collisions).
-- ---------------------------------------------------------------------

-- masters: (company_id, key) replaces the key primary key.
alter table if exists public.masters
  drop constraint if exists masters_pkey;
do $$
begin
  if to_regclass('public.masters') is not null then
    execute $idx$
    create unique index if not exists masters_company_key_unique
      on public.masters (company_id, key)
    $idx$;
  end if;
end $$;
-- Whole-set rule stores + sync state: one row per company instead of
-- the single id=1 row. The Square row keeps id=1; new companies get
-- id NULL (the API upserts on company_id).
alter table if exists public.module_access
  drop constraint if exists module_access_pkey;
alter table if exists public.module_access
  drop constraint if exists module_access_id_check;
alter table if exists public.module_access alter column id drop not null;
do $$
begin
  if to_regclass('public.module_access') is not null then
    execute $idx$
    create unique index if not exists module_access_company_unique
      on public.module_access (company_id)
    $idx$;
  end if;
end $$;
alter table if exists public.module_grants
  drop constraint if exists module_grants_pkey;
alter table if exists public.module_grants
  drop constraint if exists module_grants_id_check;
alter table if exists public.module_grants alter column id drop not null;
do $$
begin
  if to_regclass('public.module_grants') is not null then
    execute $idx$
    create unique index if not exists module_grants_company_unique
      on public.module_grants (company_id)
    $idx$;
  end if;
end $$;
alter table if exists public.sync_state
  drop constraint if exists sync_state_pkey;
alter table if exists public.sync_state
  drop constraint if exists sync_state_id_check;
alter table if exists public.sync_state alter column id drop not null;
do $$
begin
  if to_regclass('public.sync_state') is not null then
    execute $idx$
    create unique index if not exists sync_state_company_unique
      on public.sync_state (company_id)
    $idx$;
  end if;
end $$;
-- Messages: a 1:1 pair is unique per company.
alter table if exists public.msg_conversations
  drop constraint if exists msg_conversations_pair_key_key;
do $$
begin
  if to_regclass('public.msg_conversations') is not null then
    execute $idx$
    create unique index if not exists msg_conversations_company_pair_unique
      on public.msg_conversations (company_id, pair_key)
    $idx$;
  end if;
end $$;
-- Reviews: one active review per (company, user). Free users have
-- company_id NULL, folded to a fixed uuid so the partial unique
-- index still catches a second active review.
drop index if exists public.reviews_one_active_per_user;
do $$
begin
  if to_regclass('public.reviews') is not null then
    execute $idx$
    create unique index if not exists reviews_one_active_per_company_user
      on public.reviews (
        coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid),
        user_id
      ) where not removed
    $idx$;
  end if;
end $$;
-- Company lookup indexes for the scoped queries.
do $$
begin
  if to_regclass('public.recovery_requests') is not null then
    execute $idx$
    create index if not exists recovery_requests_company_idx
      on public.recovery_requests (company_id, status)
    $idx$;
  end if;
end $$;

do $$
begin
  if to_regclass('public.user_activity') is not null then
    execute $idx$
    create index if not exists user_activity_company_idx
      on public.user_activity (company_id, at desc)
    $idx$;
  end if;
end $$;

do $$
begin
  if to_regclass('public.pending_ops') is not null then
    execute $idx$
    create index if not exists pending_ops_company_idx
      on public.pending_ops (company_id, exported_file_id)
    $idx$;
  end if;
end $$;

do $$
begin
  if to_regclass('public.update_files') is not null then
    execute $idx$
    create index if not exists update_files_company_idx
      on public.update_files (company_id, created_at desc)
    $idx$;
  end if;
end $$;

do $$
begin
  if to_regclass('public.msg_conversations') is not null then
    execute $idx$
    create index if not exists msg_conversations_company_idx
      on public.msg_conversations (company_id)
    $idx$;
  end if;
end $$;

do $$
begin
  if to_regclass('public.msg_members') is not null then
    execute $idx$
    create index if not exists msg_members_company_idx
      on public.msg_members (company_id, employee_id)
    $idx$;
  end if;
end $$;

do $$
begin
  if to_regclass('public.bom_check_history') is not null then
    execute $idx$
    create index if not exists bom_check_history_company_idx
      on public.bom_check_history (company_id, employee_id, created_at desc)
    $idx$;
  end if;
end $$;

do $$
begin
  if to_regclass('public.department_files') is not null then
    execute $idx$
    create index if not exists department_files_company_idx
      on public.department_files (company_id, department, uploaded_at desc)
    $idx$;
  end if;
end $$;
-- ---------------------------------------------------------------------
-- Row Level Security: on, with no policies = deny-all for
-- anon/authenticated. The service-role/secret key bypasses RLS and
-- is used server-side only.
-- ---------------------------------------------------------------------
alter table public.companies enable row level security;
alter table public.company_applications enable row level security;
alter table public.support_access_grants enable row level security;
alter table public.audit_log enable row level security;
alter table if exists public.profiles enable row level security;
alter table if exists public.module_access enable row level security;
alter table if exists public.module_grants enable row level security;
alter table if exists public.recovery_requests enable row level security;
alter table if exists public.user_activity enable row level security;
alter table if exists public.pending_ops enable row level security;
alter table if exists public.update_files enable row level security;
alter table if exists public.sync_state enable row level security;
alter table if exists public.masters enable row level security;
alter table if exists public.msg_conversations enable row level security;
alter table if exists public.msg_members enable row level security;
alter table if exists public.msg_messages enable row level security;
alter table if exists public.msg_reads enable row level security;
alter table if exists public.msg_attachments enable row level security;
alter table if exists public.reviews enable row level security;
alter table if exists public.bom_check_history enable row level security;
alter table if exists public.department_files enable row level security;

-- Table GRANTs: service_role ONLY — never anon/authenticated, which
-- would defeat the RLS deny-all posture above. Idempotent.
grant select, insert, update, delete on table
  public.companies, public.company_applications,
  public.support_access_grants, public.audit_log
  to service_role;

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'module_access', 'module_grants', 'recovery_requests',
    'user_activity', 'pending_ops', 'update_files', 'sync_state',
    'masters', 'msg_conversations', 'msg_members', 'msg_messages',
    'msg_reads', 'msg_attachments', 'reviews', 'bom_check_history',
    'department_files'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format(
        'grant select, insert, update, delete on table public.%I to service_role', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
