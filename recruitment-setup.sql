-- PrimeGuard recruitment applications. Run in Supabase SQL Editor.
-- Entries contain private applicant responses. Only server-side service_role should access them.
create extension if not exists pgcrypto;
create table if not exists public.pg_recruitment_applications (
  id uuid primary key default gen_random_uuid(),
  discord_user_id text not null check (discord_user_id ~ '^[0-9]{17,20}$'),
  discord_name text not null,
  role text not null check (role in (
    'Director of Internal Affairs',
    'Deputy Director of Human Resources',
    'Deputy Director of Investigations',
    'Junior Human Resources Officer',
    'Director of Security',
    'Junior Security Agent',
    'Junior Investigations Officer'
  )),
  experience text not null,
  motivation text not null,
  availability text not null,
  extra text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','denied')),
  review_note text not null default '',
  reviewer_id text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  unique (discord_user_id,role)
);
create index if not exists pg_recruitment_status_idx on public.pg_recruitment_applications(status,created_at desc);
alter table public.pg_recruitment_applications enable row level security;
revoke all on table public.pg_recruitment_applications from public, anon, authenticated;
grant select,insert,update on table public.pg_recruitment_applications to service_role;
