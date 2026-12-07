-- Run this once in Supabase -> SQL Editor.
-- Safe to re-run: it creates the table if missing and adds any new columns
-- to an existing table (so your current data is kept).

create extension if not exists "pgcrypto";

create table if not exists public.transactions (
  id               uuid primary key default gen_random_uuid(),
  transaction_date timestamptz not null default now(),
  amount           bigint      not null check (amount > 0),
  bank             text        not null default 'Other',
  category         text        not null,
  note             text        not null default '',
  receiver_name    text        not null default '',
  receiver_bank    text        not null default '',
  created_at       timestamptz not null default now()
);

-- Columns added in this version (no-ops if they already exist)
alter table public.transactions add column if not exists receiver_name text not null default '';
alter table public.transactions add column if not exists receiver_bank text not null default '';
alter table public.transactions add column if not exists created_at    timestamptz not null default now();

-- Categories are now per user and editable, so the old fixed list must go
alter table public.transactions drop constraint if exists transactions_category_check;

create index if not exists transactions_date_idx
  on public.transactions (transaction_date desc);

-- The app talks to Supabase only from the server with the service_role key.
-- Row Level Security ON with no policies = the public anon key can read nothing.
alter table public.transactions enable row level security;

-- ---------------------------------------------------------------------------
-- Family accounts (added in v2). Safe to re-run.
-- ---------------------------------------------------------------------------
create table if not exists public.users (
  id            uuid primary key default gen_random_uuid(),
  username      text not null unique,
  password_hash text not null,
  created_at    timestamptz not null default now()
);
alter table public.users enable row level security;

alter table public.transactions
  add column if not exists user_id uuid references public.users(id) on delete cascade;
create index if not exists transactions_user_date_idx
  on public.transactions (user_id, transaction_date desc);

-- ---------------------------------------------------------------------------
-- Multi-user (family accounts)
-- ---------------------------------------------------------------------------
create table if not exists public.users (
  id            uuid primary key default gen_random_uuid(),
  username      text not null unique,          -- stored lowercase
  password_hash text not null,                 -- scrypt hash, never the password
  created_at    timestamptz not null default now()
);
alter table public.users enable row level security;

-- Every transaction belongs to one user
alter table public.transactions
  add column if not exists user_id uuid references public.users(id) on delete cascade;

create index if not exists transactions_user_date_idx
  on public.transactions (user_id, transaction_date desc);

-- ---------------------------------------------------------------------------
-- Custom categories per user (added in v3). Safe to re-run.
-- Each user gets the 4 default categories automatically on first use.
-- ---------------------------------------------------------------------------
create table if not exists public.categories (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users(id) on delete cascade,
  name       text not null,
  color      text not null default 'sage',
  sort_order int  not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
alter table public.categories enable row level security;

-- Transactions may now use any of the user's category names
alter table public.transactions drop constraint if exists transactions_category_check;

-- ---------------------------------------------------------------------------
-- Custom banks ("Paid from") per user (added in v4). Safe to re-run.
-- Each user gets a starting list automatically on first use.
-- ---------------------------------------------------------------------------
create table if not exists public.banks (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users(id) on delete cascade,
  name       text not null,
  sort_order int  not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
alter table public.banks enable row level security;

-- ---------------------------------------------------------------------------
-- Dark mode choice, remembered per user (added in v5). Safe to re-run.
-- ---------------------------------------------------------------------------
alter table public.users add column if not exists dark_mode boolean not null default false;
