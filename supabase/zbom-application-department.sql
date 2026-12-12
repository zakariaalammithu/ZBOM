-- ZBOM 1.0.84 — department on company applications.
-- Additive only: existing applications/accounts are untouched.
-- The server already tolerates this column being absent (it retries
-- the insert without department), so running this is not urgent;
-- run it so the selected department is stored on new applications.
alter table public.company_applications
  add column if not exists department text not null default '';
