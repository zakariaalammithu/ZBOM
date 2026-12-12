-- ZBOM Messages delivered ticks (1.0.91): WhatsApp-style
-- single check = sent, double grey = delivered to the other
-- user's app, double blue = read.
-- A msg_reads row with delivered_at set and read_at null means
-- delivered-but-not-read. Safe to run more than once; existing
-- read rows and messages are untouched. Until this runs, online
-- ticks simply go sent -> read (nothing breaks).
alter table public.msg_reads
  add column if not exists delivered_at timestamptz;

alter table public.msg_reads
  alter column read_at drop not null;

alter table public.msg_reads
  alter column read_at drop default;
