-- Run this once in the Supabase SQL editor.

-- Full game state, including face-down card values and player secrets.
-- RLS is on with NO policies, so the anon key can never read this table.
-- Only the server (service role key) touches it.
create table if not exists public.rooms (
  code       text primary key,
  state      jsonb not null,
  version    integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.rooms enable row level security;

-- A public "something changed" bell. Deliberately contains no game data,
-- so it is safe for every client to subscribe to.
create table if not exists public.room_pings (
  code       text primary key,
  version    integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.room_pings enable row level security;

drop policy if exists "anyone can watch pings" on public.room_pings;
create policy "anyone can watch pings"
  on public.room_pings for select
  using (true);

-- Broadcast ping changes over Realtime.
alter publication supabase_realtime add table public.room_pings;

-- Housekeeping: drop rooms nobody has touched in a day.
create index if not exists rooms_updated_at_idx on public.rooms (updated_at);
