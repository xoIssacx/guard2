-- PrimeGuard recruitment: dynamic vacancy management.
-- Run in the Supabase SQL Editor AFTER the original recruitment-setup.sql.
-- Safe to re-run: existing applications and existing positions are preserved.

create extension if not exists pgcrypto;

create table if not exists public.pg_recruitment_positions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 100),
  department text not null check (char_length(trim(department)) between 2 and 80),
  work_mode text not null default 'Remote' check (work_mode in ('Remote','Hybrid','On-site')),
  employment_type text not null default 'Volunteer' check (employment_type in ('Volunteer','Full-time','Part-time','Contract','Internship')),
  location text not null default '' check (char_length(location)<=120),
  summary text not null check (char_length(trim(summary)) between 10 and 350),
  description text not null default '' check (char_length(description)<=5000),
  requirements text not null default '' check (char_length(requirements)<=3000),
  is_open boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- First-time import of the original seven vacancies. Nothing is overwritten on repeat runs.
insert into public.pg_recruitment_positions (title,department,work_mode,employment_type,summary,description,requirements)
select seed.title,seed.department,'Remote','Volunteer',seed.summary,'',''
from (values
 ('Director of Internal Affairs','Internal Affairs','Lead the Internal Affairs department and its accountability and professional-standards work.'),
 ('Deputy Director of Human Resources','Human Resources','Support HR leadership with recruitment, staff development and team operations.'),
 ('Deputy Director of Investigations','Investigations','Assist with investigations coordination, case review and departmental leadership.'),
 ('Junior Human Resources Officer','Human Resources','Support staff onboarding, recruitment and day-to-day HR administration.'),
 ('Director of Security','Security','Lead the Security department''s community protection and security operations.'),
 ('Junior Security Agent','Security','Assist the Security team with monitoring, reporting and community safety.'),
 ('Junior Investigations Officer','Investigations','Support investigative casework, incident records and evidence review.')
) as seed(title,department,summary)
where not exists (select 1 from public.pg_recruitment_positions p where p.title=seed.title);

-- Keep the historical title on each application while allowing dynamically created titles.
alter table public.pg_recruitment_applications
  add column if not exists position_id uuid references public.pg_recruitment_positions(id) on delete set null;

-- Old schema has an inline CHECK on only seven role names. Drop specifically that constraint.
alter table public.pg_recruitment_applications
  drop constraint if exists pg_recruitment_applications_role_check;

-- Old unique (discord_user_id, role) would reject new instances of a reopened/renamed job.
alter table public.pg_recruitment_applications
  drop constraint if exists pg_recruitment_applications_discord_user_id_role_key;

update public.pg_recruitment_applications a
set position_id=(
  select p.id from public.pg_recruitment_positions p
  where p.title=a.role order by p.created_at asc limit 1
)
where a.position_id is null and exists (
  select 1 from public.pg_recruitment_positions p where p.title=a.role
);

create unique index if not exists pg_recruitment_applicant_position_unique
  on public.pg_recruitment_applications(discord_user_id,position_id)
  where position_id is not null;

create index if not exists pg_recruitment_positions_open_idx
  on public.pg_recruitment_positions(is_open,created_at desc);

-- Every submission is validated inside Postgres, including concurrent closure.
create or replace function public.pg_recruitment_validate_application()
returns trigger language plpgsql set search_path=public as $$
declare p record;
begin
  if new.position_id is null then
    raise exception 'A valid open vacancy is required';
  end if;
  select id,title,is_open into p
    from public.pg_recruitment_positions
    where id=new.position_id for share;
  if not found or not p.is_open then
    raise exception 'This vacancy is closed or unavailable';
  end if;
  new.role := p.title; -- preserve the position title at the time of application
  return new;
end $$;

drop trigger if exists pg_recruitment_validate_application_trigger on public.pg_recruitment_applications;
create trigger pg_recruitment_validate_application_trigger
before insert on public.pg_recruitment_applications
for each row execute function public.pg_recruitment_validate_application();

alter table public.pg_recruitment_positions enable row level security;
revoke all on table public.pg_recruitment_positions from public,anon,authenticated;
grant select,insert,update,delete on table public.pg_recruitment_positions to service_role;

-- Do not grant access to candidate data beyond the existing service-role access.
grant select,insert,update on table public.pg_recruitment_applications to service_role;
