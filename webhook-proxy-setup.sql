-- PrimeGuard Discord webhook proxy: run in Supabase SQL Editor.
-- Webhook credentials are AES-256-GCM encrypted by the API; only the service role can read rows.
create extension if not exists pgcrypto;
create table if not exists public.pg_webhook_proxies (
 id uuid primary key default gen_random_uuid(),
 guild_id text not null check(guild_id ~ '^[0-9]{17,20}$'),
 created_by text not null check(created_by ~ '^[0-9]{17,20}$'),
 label text not null check(char_length(label) between 1 and 60),
 discord_webhook_ciphertext text not null,
 token_sha256 text not null unique check(token_sha256 ~ '^[0-9a-f]{64}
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
create index if not exists pg_webhook_proxies_guild_idx on public.pg_webhook_proxies(guild_id,created_at desc);
alter table public.pg_webhook_proxies enable row level security;
revoke all on public.pg_webhook_proxies from public, anon, authenticated;
grant select,insert,update,delete on public.pg_webhook_proxies to service_role;

-- Rate-limit claims are atomic across concurrent Vercel functions.
-- 20 sends/minute and at most one attempt every 2 seconds per proxy.
create or replace function public.pg_webhook_proxy_claim(p_id uuid,p_token_sha256 text)
returns table (outcome text, encrypted_target text)
language plpgsql security definer set search_path = public
as $$
declare r public.pg_webhook_proxies%rowtype; now_at timestamptz := clock_timestamp();
begin
 select * into r from public.pg_webhook_proxies
 where id=p_id and token_sha256=p_token_sha256 for update;
 if not found or not r.enabled then
   return query select 'invalid'::text, null::text;return;
 end if;
 if (r.window_started_at > now_at - interval '1 minute' and r.window_count>=20)
   or (r.last_request_at is not null and r.last_request_at > now_at - interval '2 seconds') then
   return query select 'rate_limited'::text, null::text;return;
 end if;
 update public.pg_webhook_proxies
 set window_started_at=case when r.window_started_at <= now_at-interval '1 minute' then now_at else r.window_started_at end,
     window_count=case when r.window_started_at <= now_at-interval '1 minute' then 1 else r.window_count+1 end,
     last_request_at=now_at
 where id=p_id;
 return query select 'allowed'::text,r.discord_webhook_ciphertext;return;
end;$$;
revoke all on function public.pg_webhook_proxy_claim(uuid,text) from public,anon,authenticated;
grant execute on function public.pg_webhook_proxy_claim(uuid,text) to service_role;
),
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
create index if not exists pg_webhook_proxies_guild_idx on public.pg_webhook_proxies(guild_id,created_at desc);
alter table public.pg_webhook_proxies enable row level security;
revoke all on public.pg_webhook_proxies from public, anon, authenticated;
grant select,insert,update,delete on public.pg_webhook_proxies to service_role;

-- Rate-limit claims are atomic across concurrent Vercel functions.
-- 20 sends/minute and at most one attempt every 2 seconds per proxy.
create or replace function public.pg_webhook_proxy_claim(p_id uuid,p_token_sha256 text)
returns table (outcome text, encrypted_target text)
language plpgsql security definer set search_path = public
as $$
declare r public.pg_webhook_proxies%rowtype; now_at timestamptz := clock_timestamp();
begin
 select * into r from public.pg_webhook_proxies
 where id=p_id and token_sha256=p_token_sha256 for update;
 if not found or not r.enabled then
   return query select 'invalid'::text, null::text;return;
 end if;
 if (r.window_started_at > now_at - interval '1 minute' and r.window_count>=20)
   or (r.last_request_at is not null and r.last_request_at > now_at - interval '2 seconds') then
   return query select 'rate_limited'::text, null::text;return;
 end if;
 update public.pg_webhook_proxies
 set window_started_at=case when r.window_started_at <= now_at-interval '1 minute' then now_at else r.window_started_at end,
     window_count=case when r.window_started_at <= now_at-interval '1 minute' then 1 else r.window_count+1 end,
     last_request_at=now_at
 where id=p_id;
 return query select 'allowed'::text,r.discord_webhook_ciphertext;return;
end;$$;
revoke all on function public.pg_webhook_proxy_claim(uuid,text) from public,anon,authenticated;
grant execute on function public.pg_webhook_proxy_claim(uuid,text) to service_role;

-- Record successful sends without reading or storing message contents.
create or replace function public.pg_webhook_proxy_mark(p_id uuid,p_status int,p_success boolean)
returns void language plpgsql security definer set search_path=public
as $$
begin
 update public.pg_webhook_proxies
 set last_used_at=clock_timestamp(),
     last_status=p_status,
     sent_count=sent_count + case when p_success then 1 else 0 end
 where id=p_id;
end;$$;
revoke all on function public.pg_webhook_proxy_mark(uuid,int,boolean) from public,anon,authenticated;
grant execute on function public.pg_webhook_proxy_mark(uuid,int,boolean) to service_role;
