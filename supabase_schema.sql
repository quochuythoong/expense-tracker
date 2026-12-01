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

-- Only the four categories the app uses
alter table public.transactions drop constraint if exists transactions_category_check;
alter table public.transactions
  add constraint transactions_category_check
  check (category in ('Daily', 'Company Claim', 'Shared - Spouse', 'Shared - Friends'));

create index if not exists transactions_date_idx
  on public.transactions (transaction_date desc);

-- The app talks to Supabase only from the server with the service_role key.
-- Row Level Security ON with no policies = the public anon key can read nothing.
alter table public.transactions enable row level security;
