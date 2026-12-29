-- Akvaryum Gunlugu — Exact Supabase PostgreSQL Schema with RLS
-- Run this SQL in your Supabase Dashboard -> SQL Editor.

-- 1. profiles
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Ayça',
  calorie_target integer not null default 1500,
  protein_target_g integer not null default 100,
  fat_target_g integer not null default 50,
  water_target_ml integer not null default 2000,
  step_target integer not null default 6000,
  step_baseline integer not null default 4000,
  kcal_per_1000_steps integer not null default 40,
  workout_bonus_kcal integer not null default 200,
  updated_at timestamptz not null default now()
);

-- If upgrading an existing database, run:
-- alter table public.profiles add column if not exists step_baseline integer not null default 4000;
-- alter table public.profiles add column if not exists kcal_per_1000_steps integer not null default 40;

-- 2. daily_logs
create table if not exists public.daily_logs (
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  is_workout boolean not null default false,
  workout_type text check (workout_type in ('A', 'B')),
  steps integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, log_date)
);

-- 3. meal_entries
create table if not exists public.meal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  name text not null,
  calories integer not null,
  protein_g numeric(6,1) not null default 0,
  fat_g numeric(6,1) not null default 0,
  carbs_g numeric(6,1) not null default 0,
  source text not null default 'manual' check (source in ('manual', 'ai')),
  items jsonb not null default '[]'::jsonb,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists idx_meal_entries_user_date on public.meal_entries (user_id, log_date);

-- If upgrading an existing database, run:
-- alter table public.meal_entries add column if not exists items jsonb not null default '[]'::jsonb;
-- alter table public.meal_entries add column if not exists note text;

-- 4. water_entries (row-based for clean Undo)
create table if not exists public.water_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  amount_ml integer not null check (amount_ml > 0),
  created_at timestamptz not null default now()
);
create index if not exists idx_water_entries_user_date on public.water_entries (user_id, log_date, created_at desc);

-- 5. weight_entries
create table if not exists public.weight_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  weight_kg numeric(5,1) not null check (weight_kg > 0),
  is_cycle_bloat boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, log_date)
);

-- If upgrading an existing database, run:
-- alter table public.weight_entries add column if not exists is_cycle_bloat boolean not null default false;

-- 6. aquarium_state
create table if not exists public.aquarium_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  current_fish_species text not null default 'goldfish',
  current_growth_stage integer not null default 0,
  fish_list jsonb not null default '[]'::jsonb,
  unlocked_decorations jsonb not null default '[]'::jsonb,
  discovered_species jsonb not null default '[]'::jsonb,
  last_activity_date date not null default current_date,
  total_fish_raised integer not null default 0,
  reset_count integer not null default 0,
  updated_at timestamptz not null default now()
);

-- If upgrading an existing database, run:
-- alter table public.aquarium_state add column if not exists unlocked_decorations jsonb not null default '[]'::jsonb;
-- alter table public.aquarium_state add column if not exists discovered_species jsonb not null default '[]'::jsonb;

-- 7. workout_entries (flexible multi-entry daily activities)
create table if not exists public.workout_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  name text not null,
  calories_burned integer not null check (calories_burned > 0),
  duration_min integer check (duration_min is null or duration_min > 0),
  created_at timestamptz not null default now()
);
create index if not exists idx_workout_entries_user_date on public.workout_entries (user_id, log_date);

-- 8. favorite_meals (saved quick-add meals)
create table if not exists public.favorite_meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  calories integer not null check (calories >= 0),
  protein_g numeric(6,1) not null default 0,
  fat_g numeric(6,1) not null default 0,
  carbs_g numeric(6,1) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_favorite_meals_user_created on public.favorite_meals (user_id, created_at desc);

-- Enable Row Level Security on all tables
alter table public.profiles enable row level security;
alter table public.daily_logs enable row level security;
alter table public.meal_entries enable row level security;
alter table public.water_entries enable row level security;
alter table public.weight_entries enable row level security;
alter table public.aquarium_state enable row level security;
alter table public.workout_entries enable row level security;
alter table public.favorite_meals enable row level security;

-- Owner-only RLS policies (user_id = auth.uid())
create policy "profiles_owner_all" on public.profiles
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "daily_logs_owner_all" on public.daily_logs
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "meal_entries_owner_all" on public.meal_entries
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "water_entries_owner_all" on public.water_entries
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "weight_entries_owner_all" on public.weight_entries
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "aquarium_state_owner_all" on public.aquarium_state
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "workout_entries_owner_all" on public.workout_entries
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "favorite_meals_owner_all" on public.favorite_meals
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
