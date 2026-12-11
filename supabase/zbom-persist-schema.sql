-- ZBOM persistence — Supabase schema (1.0.64, parity Batch D)
--
-- HOW TO RUN (Main Admin, one time):
--   1. Open https://supabase.com/dashboard -> your ZBOM project
--   2. Left sidebar -> SQL Editor -> New query
--   3. Paste this whole file -> Run
--   4. Success looks like: "Success. No rows returned"
--   5. Wait about 10 seconds, then reload the ZBOM website.
-- Safe to run again: every statement is idempotent.
--
-- What this enables:
--   * BOM Check history + result reports survive reload, per admin
--     (bom_check_history).
--   * Department files upload / list / download on the website
--     (department_files, 2.5 MB per file online cap).
--   * Frozen-master uploads (ZKNG / LSMW / ROUTING / Characteristics
--     / Finish Type / Summary / Code Requirement / Yarn for BOM
--     Check / Fabric Master gzip / Departments) in the existing
--     masters table — the key check constraint is widened below.
--
-- Security: Row Level Security is ON and there are NO policies, so
-- the anon/authenticated roles can read and write nothing. Only the
-- server-side secret key (Vercel env var, never in the browser) can
-- reach these tables; the API enforces the rules on every route
-- (api/_persist.cjs, api/_masters.cjs).

-- ---------------------------------------------------------------------
-- Widen masters.key for the Batch D master keys.
-- ---------------------------------------------------------------------
alter table public.masters drop constraint if exists masters_key_check;
alter table public.masters add constraint masters_key_check
  check (key in (
    'manpower', 'machineProfile', 'sapAssistant', 'diaWiseSummary',
    'zkng', 'lsmwBom', 'routing', 'characteristics', 'finishType',
    'summary', 'codeRequirement', 'yarnBomCheck', 'fabricMaster',
    'departments'
  ));

-- ---------------------------------------------------------------------
-- bom_check_history: one row per check/recheck run, private to the
-- admin who ran it (employee_id). payload holds the original BOM
-- grid + per-row results (capped ~2.5 MB JSON server-side) so the
-- report workbook rebuilds exactly after a reload. Older records
-- are never deleted by a new run (desktop rule).
-- ---------------------------------------------------------------------
create table if not exists public.bom_check_history (
  id text primary key,
  employee_id text not null,
  kind text not null default 'check' check (kind in ('check', 'recheck')),
  bom_file text not null default '',
  yarn_master_at timestamptz,
  yarn_master_file text not null default '',
  totals jsonb not null default '{}'::jsonb,
  report_name text not null default '',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists bom_check_history_user_idx
  on public.bom_check_history (employee_id, created_at desc);
alter table public.bom_check_history enable row level security;
grant select, insert, update, delete on table public.bom_check_history to service_role;

-- ---------------------------------------------------------------------
-- department_files: one row per uploaded department/material file.
-- data_b64 is the file content (online cap 2.5 MB per file).
-- ---------------------------------------------------------------------
create table if not exists public.department_files (
  id text primary key,
  department text not null,
  file_slot text not null default '',
  file_name text not null default '',
  size bigint not null default 0,
  extension text not null default '',
  category text not null default 'attachment',
  mime text not null default 'application/octet-stream',
  data_b64 text not null default '',
  uploaded_by text not null default '',
  uploaded_by_id text not null default '',
  uploaded_at timestamptz not null default now()
);
create index if not exists department_files_dept_idx
  on public.department_files (department, uploaded_at desc);
alter table public.department_files enable row level security;
grant select, insert, update, delete on table public.department_files to service_role;

notify pgrst, 'reload schema';
