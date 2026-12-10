-- PrimeGuard voice recordings schema. Run in Supabase SQL Editor.
-- Private recordings. Never make the storage bucket public.
create extension if not exists pgcrypto;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('pg-voice-recordings','pg-voice-recordings',false,52428800,array['audio/ogg'])
on conflict (id) do update set public=false,file_size_limit=52428800,allowed_mime_types=array['audio/ogg'];

create table if not exists public.pg_voice_recordings (
 id uuid primary key default gen_random_uuid(),
 guild_id text not null check (guild_id ~ '^[0-9]{17,20}$'),
 channel_id text not null,
 started_by text not null,
 started_at timestamptz not null default now(),
 ended_at timestamptz,
 status text not null default 'recording' check(status in ('recording','complete','failed')),
 note text not null default '',
 created_at timestamptz not null default now()
);
create index if not exists pg_voice_recordings_guild_idx on public.pg_voice_recordings(guild_id,started_at desc);
create table if not exists public.pg_voice_recording_tracks (
 id uuid primary key default gen_random_uuid(),
 recording_id uuid not null references public.pg_voice_recordings(id) on delete cascade,
 guild_id text not null,
 speaker_id text not null,
 object_path text not null unique,
 bytes bigint not null check(bytes>0),
 created_at timestamptz not null default now()
);
create index if not exists pg_voice_recording_tracks_recording_idx on public.pg_voice_recording_tracks(recording_id);
alter table public.pg_voice_recordings enable row level security;
alter table public.pg_voice_recording_tracks enable row level security;
revoke all on public.pg_voice_recordings,public.pg_voice_recording_tracks from public,anon,authenticated;
grant select,insert,update on public.pg_voice_recordings to service_role;
grant select,insert on public.pg_voice_recording_tracks to service_role;