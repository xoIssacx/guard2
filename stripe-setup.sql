-- Run once in Supabase SQL Editor before enabling Stripe Checkout.
-- Stripe service-role access only; browser clients must not read or modify billing records.
create table if not exists public.pg_stripe_subscriptions (
  guild_id text primary key check (guild_id ~ '^[0-9]{17,20}$'),
  stripe_subscription_id text not null unique,
  stripe_customer_id text not null,
  discord_user_id text not null check (discord_user_id ~ '^[0-9]{17,20}$'),
  status text not null check (status in ('active','trialing','past_due','unpaid','incomplete','incomplete_expired','paused','canceled')),
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists pg_stripe_subscriptions_customer_idx on public.pg_stripe_subscriptions (stripe_customer_id);
alter table public.pg_stripe_subscriptions enable row level security;
revoke all on table public.pg_stripe_subscriptions from public, anon, authenticated;
grant select,insert,update on table public.pg_stripe_subscriptions to service_role;
