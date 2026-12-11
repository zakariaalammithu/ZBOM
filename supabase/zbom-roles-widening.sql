-- ZBOM role widening (1.0.60, parity Batch A)
--
-- WHY: profiles.role only allowed 'standard_user' / 'power_user'. The
-- desktop role set also has 'master_user', 'department_head' and
-- 'admin'. The panel and website now handle all five roles, but saving
-- one of the three new roles fails until this migration runs.
-- Sign-in and existing standard/power accounts work without it.
--
-- HOW TO RUN (Main Admin, one time):
--   1. Open https://supabase.com/dashboard -> your ZBOM project
--   2. Left sidebar -> SQL Editor -> New query
--   3. Paste this whole file -> Run
--   4. Success looks like: "Success. No rows returned"
-- Safe to run again: the constraint is dropped and re-added.
--
-- Security posture unchanged: Row Level Security stays ON with no
-- policies; only the server-side secret key reaches the table.

alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('standard_user', 'power_user', 'master_user', 'department_head', 'admin'));

-- Table GRANTs (1.0.62): Supabase stopped auto-granting new public
-- tables to Data API roles (new projects from 2026-05-30, all
-- projects from 2026-10-30). Without these grants PostgREST returns
-- 403 / code 42501 "permission denied for table ..." even for
-- service_role (BYPASSRLS does not bypass table grants). Grant to
-- service_role ONLY -- never anon/authenticated, which would defeat
-- the RLS deny-all posture above. Idempotent: safe to run again.
grant select, insert, update, delete on table public.profiles to service_role;
notify pgrst, 'reload schema';
