-- ZBOM Allow-Based Permissions (1.0.71, Access Management Batch D).
--
-- HOW TO RUN (Main Admin, one time):
--   1. Open https://supabase.com/dashboard -> your ZBOM project
--   2. Left sidebar -> SQL Editor -> New query
--   3. Paste this whole file -> Run
--   4. Success looks like: "Success. No rows returned"
--   5. Wait about 10 seconds, then reload the ZBOM website / panel.
-- Safe to run again: every statement is idempotent.
--
-- RUN ORDER: after zbom-company-foundation.sql (company_id
-- references companies). Until this file runs, the existing
-- deny-list + grants behaviour continues exactly as before and
-- only the new Permissions screens answer an honest 503 naming
-- this file — nothing is silently faked.
--
-- Model (audit section 8.5): allow-based. A user may View / Upload
-- / Download / Edit / Delete / Manage a module only when an allow
-- resolves: company module switch -> user deny -> user allow ->
-- department deny -> department allow -> role default -> denied.
-- Role defaults in code reproduce today's access, legacy deny
-- rules become explicit deny overrides and legacy Fabric/Dia
-- grants become explicit user allows (migration mapping in
-- api/_permissions.cjs), so nobody loses access on migration.
-- Fabric Material Code and Dia Wise Summary open ONLY with an
-- explicit per-user Allow (never department, never role). Dia
-- Wise in Square Fashions is granted by the Main Admin only; in
-- another company its Company Admin grants it. Salary is NOT a
-- permission: it is Main-Admin-only on the desktop and never
-- online — the check constraints below refuse salary module ids.
--
-- Security: Row Level Security is ON and there are NO policies, so
-- anon/authenticated can read/write nothing. Only the server-side
-- secret key (Vercel env var, never in the browser) reaches these
-- tables. GRANTs go to service_role ONLY (1.0.62 lesson).

create extension if not exists pgcrypto;

-- One explicit override per (company, user, module, action).
create table if not exists public.user_permissions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies (id) on delete cascade,
  employee_id text not null,
  module_id text not null,
  action text not null check (action in ('view','upload','download','edit','delete','manage')),
  effect text not null check (effect in ('allow','deny')),
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  check (module_id !~* 'salar|sellary')
);
create unique index if not exists user_permissions_unique_idx
  on public.user_permissions (company_id, employee_id, module_id, action);
create unique index if not exists user_permissions_unique_null_company_idx
  on public.user_permissions (employee_id, module_id, action)
  where company_id is null;
create index if not exists user_permissions_employee_idx
  on public.user_permissions (employee_id);

-- Department defaults: apply to every user in the department
-- unless a user override exists. Grant-locked modules are refused
-- an allow here at the API layer (per-user only).
create table if not exists public.department_permissions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies (id) on delete cascade,
  department text not null,
  module_id text not null,
  action text not null check (action in ('view','upload','download','edit','delete','manage')),
  effect text not null check (effect in ('allow','deny')),
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  check (module_id !~* 'salar|sellary')
);
create unique index if not exists department_permissions_unique_idx
  on public.department_permissions (company_id, department, module_id, action);
create unique index if not exists department_permissions_unique_null_company_idx
  on public.department_permissions (department, module_id, action)
  where company_id is null;

-- Company module switches: enabled=false closes the module for
-- the whole company (Main Admin / Super Admin unaffected).
create table if not exists public.company_module_settings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies (id) on delete cascade,
  module_id text not null,
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  check (module_id !~* 'salar|sellary')
);
create unique index if not exists company_module_settings_unique_idx
  on public.company_module_settings (company_id, module_id);
create unique index if not exists company_module_settings_unique_null_company_idx
  on public.company_module_settings (module_id)
  where company_id is null;

-- Backfill defaults: every known module enabled for every company
-- (absence also means enabled; rows make the state explicit and
-- editable in the panel). Idempotent via the unique indexes.
insert into public.company_module_settings (company_id, module_id, enabled, updated_by)
select c.id, m.module_id, true, 'zbom-permissions.sql'
from public.companies c
cross join (values
  ('materials'), ('finishType'), ('codeRequirement'),
  ('zkngMaterialUpload'), ('lsmwBomUpload'), ('routingUploadFormat'),
  ('characteristicsUpload'), ('sapAssistant'), ('summary'),
  ('diaWiseSummary'), ('manpower'), ('machineProfile'),
  ('productionCalculation'), ('ydStripeCalculator'),
  ('fleeceCalculation'), ('departmentFiles'), ('administration')
) as m(module_id)
on conflict do nothing;

-- NOTE: no user/department rows are backfilled on purpose. Role
-- defaults + legacy deny/grant mapping in code reproduce current
-- effective access exactly; explicit rows are created only when
-- an admin edits the matrix.

alter table public.user_permissions enable row level security;
alter table public.department_permissions enable row level security;
alter table public.company_module_settings enable row level security;

grant select, insert, update, delete on table public.user_permissions to service_role;
grant select, insert, update, delete on table public.department_permissions to service_role;
grant select, insert, update, delete on table public.company_module_settings to service_role;
notify pgrst, 'reload schema';
