-- PrimeGuard Roblox identity and group role bindings
create extension if not exists pgcrypto;
create table if not exists public.pg_roblox_links (
 discord_user_id text primary key check (discord_user_id ~ '^[0-9]{17,20}$'),
 roblox_id text not null unique check(roblox_id ~ '^[0-9]{1,20}$'),
 username text not null, display_name text not null,
 linked_at timestamptz not null default now()
);
create table if not exists public.pg_roblox_guild_configs (
 guild_id text primary key check(guild_id ~ '^[0-9]{17,20}$'),
 enabled boolean not null default true,
 sync_nickname boolean not null default true,
 nickname_format text not null default '{roblox_username}' check(nickname_format in ('{roblox_username}','{roblox_display}','{roblox_username} | {discord_username}')),
 verified_role_id text check(verified_role_id is null or verified_role_id ~ '^[0-9]{17,20}$'),
 updated_at timestamptz not null default now()
);
create table if not exists public.pg_roblox_role_bindings (
 id uuid primary key default gen_random_uuid(),
 guild_id text not null references public.pg_roblox_guild_configs(guild_id) on delete cascade,
 roblox_group_id text not null check (roblox_group_id ~ '^[0-9]{1,20}$'),
 min_rank smallint not null check(min_rank between 1 and 255),
 max_rank smallint not null check(max_rank between 1 and 255 and max_rank>=min_rank),
 discord_role_id text not null check(discord_role_id ~ '^[0-9]{17,20}$'),
 created_at timestamptz not null default now(),
 unique(guild_id,roblox_group_id,min_rank,max_rank,discord_role_id)
);
create index if not exists pg_roblox_role_bindings_guild_idx on public.pg_roblox_role_bindings(guild_id);
create table if not exists public.pg_roblox_sync_jobs (
 id uuid primary key default gen_random_uuid(),
 guild_id text not null check(guild_id ~ '^[0-9]{17,20}$'),
 discord_user_id text not null check(discord_user_id ~ '^[0-9]{17,20}$'),
 status text not null default 'pending' check(status in ('pending','complete','failed')),
 attempts int not null default 0,
 last_error text,
 created_at timestamptz not null default now(),
 processed_at timestamptz
);
create index if not exists pg_roblox_sync_pending_idx on public.pg_roblox_sync_jobs(status,created_at) where status='pending';
alter table public.pg_roblox_links enable row level security;
alter table public.pg_roblox_guild_configs enable row level security;
alter table public.pg_roblox_role_bindings enable row level security;
alter table public.pg_roblox_sync_jobs enable row level security;
revoke all on public.pg_roblox_links,public.pg_roblox_guild_configs,public.pg_roblox_role_bindings,public.pg_roblox_sync_jobs from public,anon,authenticated;
grant select,insert,update,delete on public.pg_roblox_links,public.pg_roblox_guild_configs,public.pg_roblox_role_bindings,public.pg_roblox_sync_jobs to service_role;

-- Track only roles that PrimeGuard itself added, so we never remove unrelated manually assigned roles.
create table if not exists public.pg_roblox_managed_roles (
 guild_id text not null check(guild_id ~ '^[0-9]{17,20}$'),
 discord_user_id text not null check(discord_user_id ~ '^[0-9]{17,20}$'),
 discord_role_id text not null check(discord_role_id ~ '^[0-9]{17,20}$'),
 created_at timestamptz not null default now(),
 primary key(guild_id,discord_user_id,discord_role_id)
);
alter table public.pg_roblox_managed_roles enable row level security;
revoke all on public.pg_roblox_managed_roles from public,anon,authenticated;
grant select,insert,update,delete on public.pg_roblox_managed_roles to service_role;
