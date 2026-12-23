-- PrimeGuard Roblox -> Discord Webhook Proxy
-- Run the ENTIRE file in Supabase SQL Editor, not just a selected line.
-- This is rerunnable if a previous run only created part of the schema.

create extension if not exists pgcrypto;

create table if not exists public.pg_webhook_proxies (
  id uuid primary key default gen_random_uuid(),
  guild_id text not null check (guild_id ~ '^[0-9]{17,20}$'),
  created_by text not null check (created_by ~ '^[0-9]{17,20}$'),
  label text not null check (char_length(label) between 1 and 60),
  discord_webhook_ciphertext text not null,
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  public_token_ciphertext text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_used_at timestamptz,
  last_status int,
  sent_count bigint not null default 0,
  window_started_at timestamptz not null default now(),
  window_count int not null default 0,
  last_request_at timestamptz
);

-- Repair older partially installed schemas, if any.
alter table public.pg_webhook_proxies
  add column if not exists public_token_ciphertext text;

create index if not exists pg_webhook_proxies_guild_idx
  on public.pg_webhook_proxies (guild_id, created_at desc);

alter table public.pg_webhook_proxies enable row level security;
revoke all on public.pg_webhook_proxies from public, anon, authenticated;
grant select, insert, update, delete on public.pg_webhook_proxies to service_role;

-- Claim a send slot atomically. At most 20/minute and one per 2 seconds.
create or replace function public.pg_webhook_proxy_claim(
  p_id uuid,
  p_token_sha256 text
)
returns table (outcome text, encrypted_target text)
language plpgsql security definer
set search_path = public
as $function$
declare
  target public.pg_webhook_proxies%rowtype;
  request_time timestamptz := clock_timestamp();
begin
  select p.* into target
  from public.pg_webhook_proxies as p
  where p.id = p_id
    and p.token_sha256 = p_token_sha256
  for update;

  if not found or not target.enabled then
    outcome := 'invalid';
    encrypted_target := null;
    return next;
    return;
  end if;

  if (
       target.window_started_at > request_time - interval '1 minute'
       and target.window_count >= 20
     ) or (
       target.last_request_at is not null
       and target.last_request_at > request_time - interval '2 seconds'
     ) then
    outcome := 'rate_limited';
    encrypted_target := null;
    return next;
    return;
  end if;

  update public.pg_webhook_proxies as p
  set window_started_at = case
        when target.window_started_at <= request_time - interval '1 minute'
        then request_time else target.window_started_at end,
      window_count = case
        when target.window_started_at <= request_time - interval '1 minute'
        then 1 else target.window_count + 1 end,
      last_request_at = request_time
  where p.id = p_id;

  outcome := 'allowed';
  encrypted_target := target.discord_webhook_ciphertext;
  return next;
end;
$function$;

revoke all on function public.pg_webhook_proxy_claim(uuid,text)
  from public, anon, authenticated;
grant execute on function public.pg_webhook_proxy_claim(uuid,text)
  to service_role;

-- Increment successful delivery totals atomically.
create or replace function public.pg_webhook_proxy_mark(
  p_id uuid,
  p_status int,
  p_success boolean
)
returns void
language plpgsql security definer
set search_path = public
as $function$
begin
  update public.pg_webhook_proxies
  set last_used_at = clock_timestamp(),
      last_status = p_status,
      sent_count = sent_count + case when p_success then 1 else 0 end
  where id = p_id;
end;
$function$;

revoke all on function public.pg_webhook_proxy_mark(uuid,int,boolean)
  from public, anon, authenticated;
grant execute on function public.pg_webhook_proxy_mark(uuid,int,boolean)
  to service_role;
