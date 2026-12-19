create extension if not exists pgcrypto;

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  room text not null check (room ~ '^[A-Za-z0-9][A-Za-z0-9 _-]{0,31}$'),
  sender_name text not null check (char_length(sender_name) between 1 and 40),
  content text not null check (char_length(content) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists messages_room_created_at_idx
  on public.messages (room, created_at desc);

alter table public.messages enable row level security;
revoke all on table public.messages from anon, authenticated;
