-- Reference schema for a NEW database. Not applied.
-- Inspect and adapt to existing table/column names before running on an existing database.
begin;

create type public.training_role as enum ('coach', 'athlete');
create table public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role public.training_role not null
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "Read own role" on public.user_roles for select to authenticated using (user_id = auth.uid());

create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete cascade,
  coach_id uuid references auth.users(id) on delete set null,
  display_name text not null,
  date_of_birth date,
  bodyweight numeric check (bodyweight > 0),
  weight_unit text not null default 'lb' check (weight_unit in ('lb','kg')),
  weight_rounding_increment numeric not null default 5 check (weight_rounding_increment in (2.5, 5)),
  created_at timestamptz not null default now()
);
grant select, insert, delete on public.profiles to authenticated;
grant update(display_name, date_of_birth, bodyweight, weight_unit, weight_rounding_increment) on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;

create function public.is_coach() returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.user_roles where user_id = auth.uid() and role = 'coach') $$;
create function public.can_access_athlete(_athlete_id uuid) returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.profiles where id = _athlete_id and (auth_user_id = auth.uid() or (coach_id = auth.uid() and public.is_coach()))) $$;
create function public.owns_athlete(_athlete_id uuid) returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.profiles where id = _athlete_id and auth_user_id = auth.uid()) $$;
revoke all on function public.is_coach(), public.can_access_athlete(uuid), public.owns_athlete(uuid) from public, anon;
grant execute on function public.is_coach(), public.can_access_athlete(uuid), public.owns_athlete(uuid) to authenticated;

create policy "Read own or coached profiles" on public.profiles for select to authenticated
using (auth_user_id = auth.uid() or (coach_id = auth.uid() and public.is_coach()));
create policy "Coaches create unclaimed athletes" on public.profiles for insert to authenticated
with check (public.is_coach() and coach_id = auth.uid() and auth_user_id is null);
create policy "Update own or coached profile" on public.profiles for update to authenticated
using (auth_user_id = auth.uid() or (coach_id = auth.uid() and public.is_coach()))
with check (auth_user_id = auth.uid() or (coach_id = auth.uid() and public.is_coach()));
create policy "Delete unclaimed coached profiles" on public.profiles for delete to authenticated
using (coach_id = auth.uid() and public.is_coach() and auth_user_id is null);

create function public.create_training_account() returns trigger language plpgsql security definer set search_path = public
as $$
declare selected_role public.training_role;
begin
  selected_role := case when new.raw_user_meta_data->>'role' = 'coach' then 'coach'::public.training_role else 'athlete'::public.training_role end;
  insert into public.user_roles(user_id, role) values(new.id, selected_role);
  insert into public.profiles(id, auth_user_id, coach_id, display_name)
  values(new.id, new.id, case when selected_role = 'coach' then new.id else null end,
    coalesce(nullif(new.raw_user_meta_data->>'display_name',''), 'New athlete'));
  return new;
end $$;
revoke all on function public.create_training_account() from public, anon, authenticated;
create trigger create_training_account after insert on auth.users for each row execute function public.create_training_account();
-- Existing user backfill and coach/athlete linking must be performed by trusted administration.
-- Never let clients change auth_user_id, coach_id, or user_roles.

create table public.bodyweight_logs (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  weight numeric not null check(weight > 0),
  weight_unit text not null check(weight_unit in ('lb','kg')),
  logged_at timestamptz not null default now()
);
grant select, insert, update, delete on public.bodyweight_logs to authenticated;
grant all on public.bodyweight_logs to service_role;
alter table public.bodyweight_logs enable row level security;
create policy "Access own or coached bodyweight" on public.bodyweight_logs for all to authenticated
using(public.can_access_athlete(athlete_id)) with check(public.can_access_athlete(athlete_id));

create function public.sync_bodyweight_profile() returns trigger language plpgsql security definer set search_path = public
as $$ begin
  update public.profiles p set bodyweight = latest.weight, weight_unit = latest.weight_unit
  from (select weight, weight_unit from public.bodyweight_logs where athlete_id = new.athlete_id order by logged_at desc, id desc limit 1) latest
  where p.id = new.athlete_id;
  return new;
end $$;
revoke all on function public.sync_bodyweight_profile() from public, anon, authenticated;
create trigger sync_bodyweight_profile after insert or update on public.bodyweight_logs for each row execute function public.sync_bodyweight_profile();

create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  e_tier text not null default 'E1', m_tier text not null default 'M1',
  is_unilateral boolean not null default false,
  default_effort_mode text not null default 'RPE',
  de_sub_type text, default_plyo_rating integer not null default 0 check(default_plyo_rating between 0 and 5)
);
create unique index exercises_canonical_name on public.exercises(lower(trim(name)));
grant select, insert, update, delete on public.exercises to authenticated;
grant all on public.exercises to service_role;
alter table public.exercises enable row level security;
create policy "Signed in movement library" on public.exercises for select to authenticated using(true);
create policy "Coaches manage canonical movements" on public.exercises for all to authenticated using(public.is_coach()) with check(public.is_coach());

create table public.athlete_maxes (
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  weight numeric not null check(weight > 0),
  weight_unit text not null check(weight_unit in ('lb','kg')),
  recorded_at timestamptz not null default now(),
  primary key(athlete_id, exercise_id)
);
grant select, insert, update, delete on public.athlete_maxes to authenticated;
grant all on public.athlete_maxes to service_role;
alter table public.athlete_maxes enable row level security;
create policy "Own or coached maxes" on public.athlete_maxes for all to authenticated
using(public.can_access_athlete(athlete_id)) with check(public.can_access_athlete(athlete_id));

create table public.workout_library (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null default auth.uid() references auth.users(id),
  name text not null, category text not null default 'Strength',
  blocks jsonb not null default '[]'::jsonb check(jsonb_typeof(blocks)='array')
);
grant select, insert, update, delete on public.workout_library to authenticated;
grant all on public.workout_library to service_role;
alter table public.workout_library enable row level security;
create policy "Coach owns workout library" on public.workout_library for all to authenticated
using(coach_id = auth.uid() and public.is_coach()) with check(coach_id = auth.uid() and public.is_coach());

create table public.program_templates (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null default auth.uid() references auth.users(id),
  name text not null, category text not null default 'Strength',
  num_weeks integer not null default 4 check(num_weeks > 0),
  block_length integer not null default 4 check(block_length in (3, 4, 5, 6))
);
grant select, insert, update, delete on public.program_templates to authenticated;
grant all on public.program_templates to service_role;
alter table public.program_templates enable row level security;
create policy "Coach owns program templates" on public.program_templates for all to authenticated
using(coach_id = auth.uid() and public.is_coach()) with check(coach_id = auth.uid() and public.is_coach());

create table public.program_template_days (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.program_templates(id) on delete cascade,
  day_offset integer not null check(day_offset >= 0),
  name text not null, blocks jsonb not null default '[]'::jsonb check(jsonb_typeof(blocks)='array')
);
grant select, insert, update, delete on public.program_template_days to authenticated;
grant all on public.program_template_days to service_role;
alter table public.program_template_days enable row level security;
create policy "Coach owns program days" on public.program_template_days for all to authenticated
using(exists(select 1 from public.program_templates p where p.id = program_id and p.coach_id = auth.uid() and public.is_coach()))
with check(exists(select 1 from public.program_templates p where p.id = program_id and p.coach_id = auth.uid() and public.is_coach() and day_offset < p.num_weeks*7));

create table public.scheduled_workouts (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  coach_id uuid not null default auth.uid() references auth.users(id),
  program_id uuid references public.program_templates(id) on delete set null,
  scheduled_date date not null, name text not null,
  blocks jsonb not null default '[]'::jsonb check(jsonb_typeof(blocks)='array'),
  completed boolean not null default false
);
grant select, insert, delete on public.scheduled_workouts to authenticated;
grant update(name, blocks, completed, scheduled_date) on public.scheduled_workouts to authenticated;
grant all on public.scheduled_workouts to service_role;
alter table public.scheduled_workouts enable row level security;
create policy "Read own or coached sessions" on public.scheduled_workouts for select to authenticated
using(public.can_access_athlete(athlete_id));
create policy "Coaches assign owned workouts" on public.scheduled_workouts for insert to authenticated
with check(public.is_coach() and coach_id=auth.uid() and public.can_access_athlete(athlete_id)
  and (program_id is null or exists(select 1 from public.program_templates p where p.id=program_id and p.coach_id=auth.uid())));
create policy "Own or coached session updates" on public.scheduled_workouts for update to authenticated
using(public.can_access_athlete(athlete_id)) with check(public.can_access_athlete(athlete_id));
create policy "Coaches delete owned sessions" on public.scheduled_workouts for delete to authenticated
using(public.is_coach() and coach_id=auth.uid() and public.can_access_athlete(athlete_id));

create function public.assign_training_program(_program_id uuid, _athlete_id uuid, _start_date date)
returns integer language plpgsql security invoker set search_path = public
as $$
declare assigned integer;
begin
  if not public.is_coach() or not public.can_access_athlete(_athlete_id) then raise exception 'Forbidden'; end if;
  if not exists(select 1 from public.program_templates where id=_program_id and coach_id=auth.uid()) then raise exception 'Program not found'; end if;
  insert into public.scheduled_workouts(athlete_id,coach_id,program_id,scheduled_date,name,blocks)
  select _athlete_id,auth.uid(),_program_id,_start_date+d.day_offset,d.name,d.blocks
  from public.program_template_days d where d.program_id=_program_id;
  get diagnostics assigned = row_count;
  return assigned;
end $$;
revoke all on function public.assign_training_program(uuid,uuid,date) from public, anon;
grant execute on function public.assign_training_program(uuid,uuid,date) to authenticated;
-- JSONB blocks are copied by value, never linked to mutable master blocks.
-- Resolve each block's percentage from athlete_maxes in the athlete's unit;
-- when the matching max is absent, scheduled set weight must remain null.
commit;