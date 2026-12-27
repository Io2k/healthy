-- Healthy — workout tracker schema
-- Paste into Supabase SQL editor (project uwwofnhuiinftmcvbuko) and run once.
-- Family-only app: every table is gated by Row Level Security.
-- Partner mode: a session owner generates a share code; the partner joins via
-- the join_session() RPC, after which both members can read the session and
-- write their own set logs.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, split_part(new.email, '@', 1))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- exercises
-- owner_id null  = shared seed library (read-only for users)
-- owner_id set   = that user's custom exercise
create table if not exists public.exercises (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  muscle_group text not null default 'Other',
  equipment text not null default 'Other',
  pattern text not null default 'other',
  gif_url text,
  owner_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create unique index if not exists exercises_seed_name_uidx
  on public.exercises (lower(name)) where owner_id is null;
create unique index if not exists exercises_custom_name_uidx
  on public.exercises (owner_id, lower(name)) where owner_id is not null;

-- ---------------------------------------------------------------- routines
create table if not exists public.routines (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.routine_exercises (
  id uuid primary key default gen_random_uuid(),
  routine_id uuid not null references public.routines(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  position int not null default 0,
  target_sets int not null default 3,
  target_reps text not null default '8-12',
  superset_group int
);
create index if not exists routine_exercises_routine_idx
  on public.routine_exercises (routine_id, position);

-- ---------------------------------------------------------------- sessions
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid references auth.users(id) on delete set null,
  title text not null default 'Workout',
  status text not null default 'active' check (status in ('active','finished')),
  share_code text unique,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  rest_seconds int not null default 90,
  rest_ends_at timestamptz,
  rest_started_by uuid references auth.users(id) on delete set null,
  source text not null default 'app',           -- app | import | generated
  import_key text,                              -- Hevy dedupe: title|start_time
  created_at timestamptz not null default now()
);
create unique index if not exists sessions_import_uidx
  on public.sessions (owner_id, import_key) where import_key is not null;
create index if not exists sessions_owner_idx
  on public.sessions (owner_id, started_at desc);
create index if not exists sessions_partner_idx
  on public.sessions (partner_id, started_at desc);

create table if not exists public.session_exercises (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  position int not null default 0,
  superset_group int
);
create index if not exists session_exercises_session_idx
  on public.session_exercises (session_id, position);

create table if not exists public.set_logs (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  session_exercise_id uuid not null references public.session_exercises(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  set_index int not null default 0,
  set_type text not null default 'normal'
    check (set_type in ('warmup','normal','drop','failure')),
  weight_lbs numeric,
  reps int,
  duration_seconds int,
  distance_miles numeric,
  done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_exercise_id, user_id, set_index)
);
create index if not exists set_logs_session_idx on public.set_logs (session_id);
create index if not exists set_logs_user_idx on public.set_logs (user_id, created_at desc);

-- ------------------------------------------------------------- membership
create or replace function public.is_session_member(p_session_id uuid)
returns boolean
language sql
security definer set search_path = public
stable
as $$
  select exists (
    select 1 from public.sessions s
    where s.id = p_session_id
      and (s.owner_id = auth.uid() or s.partner_id = auth.uid())
  );
$$;

-- Join a partner session by share code. Security definer so the partner can
-- find the session before they are a member; only ever sets partner_id to
-- the caller, only on an active session with a matching code.
create or replace function public.join_session(p_code text)
returns table (session_id uuid, title text, owner_name text)
language plpgsql
security definer set search_path = public
as $$
declare
  v_session public.sessions%rowtype;
begin
  select * into v_session from public.sessions
   where share_code = upper(trim(p_code)) and status = 'active'
   limit 1;
  if not found then
    raise exception 'No active workout found for that code';
  end if;
  if v_session.owner_id = auth.uid() then
    raise exception 'That is your own workout — share the code with your partner';
  end if;
  if v_session.partner_id is not null and v_session.partner_id <> auth.uid() then
    raise exception 'That workout already has a partner';
  end if;
  update public.sessions set partner_id = auth.uid() where id = v_session.id;
  return query
    select v_session.id, v_session.title,
           coalesce(p.display_name, 'Partner')
      from public.profiles p where p.id = v_session.owner_id;
end;
$$;

-- --------------------------------------------------------------------- RLS
alter table public.profiles          enable row level security;
alter table public.exercises         enable row level security;
alter table public.routines          enable row level security;
alter table public.routine_exercises enable row level security;
alter table public.sessions          enable row level security;
alter table public.session_exercises enable row level security;
alter table public.set_logs          enable row level security;

drop policy if exists "profiles read"   on public.profiles;
drop policy if exists "profiles insert" on public.profiles;
drop policy if exists "profiles update" on public.profiles;
create policy "profiles read"   on public.profiles for select to authenticated using (true);
create policy "profiles insert" on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "profiles update" on public.profiles for update to authenticated using (id = auth.uid());

drop policy if exists "exercises read"   on public.exercises;
drop policy if exists "exercises insert" on public.exercises;
drop policy if exists "exercises update" on public.exercises;
drop policy if exists "exercises delete" on public.exercises;
create policy "exercises read"   on public.exercises for select to authenticated
  using (owner_id is null or owner_id = auth.uid());
create policy "exercises insert" on public.exercises for insert to authenticated
  with check (owner_id = auth.uid());
create policy "exercises update" on public.exercises for update to authenticated
  using (owner_id = auth.uid());
create policy "exercises delete" on public.exercises for delete to authenticated
  using (owner_id = auth.uid());

drop policy if exists "routines own" on public.routines;
create policy "routines own" on public.routines for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "routine exercises own" on public.routine_exercises;
create policy "routine exercises own" on public.routine_exercises for all to authenticated
  using (exists (select 1 from public.routines r
                  where r.id = routine_id and r.owner_id = auth.uid()))
  with check (exists (select 1 from public.routines r
                  where r.id = routine_id and r.owner_id = auth.uid()));

drop policy if exists "sessions member read"   on public.sessions;
drop policy if exists "sessions owner insert"  on public.sessions;
drop policy if exists "sessions member update" on public.sessions;
drop policy if exists "sessions owner delete"  on public.sessions;
create policy "sessions member read" on public.sessions for select to authenticated
  using (owner_id = auth.uid() or partner_id = auth.uid());
create policy "sessions owner insert" on public.sessions for insert to authenticated
  with check (owner_id = auth.uid());
create policy "sessions member update" on public.sessions for update to authenticated
  using (owner_id = auth.uid() or partner_id = auth.uid());
create policy "sessions owner delete" on public.sessions for delete to authenticated
  using (owner_id = auth.uid());

drop policy if exists "session exercises member" on public.session_exercises;
create policy "session exercises member" on public.session_exercises for all to authenticated
  using (public.is_session_member(session_id))
  with check (public.is_session_member(session_id));

drop policy if exists "set logs member read" on public.set_logs;
drop policy if exists "set logs own write"   on public.set_logs;
create policy "set logs member read" on public.set_logs for select to authenticated
  using (public.is_session_member(session_id));
create policy "set logs own write" on public.set_logs for all to authenticated
  using (user_id = auth.uid() and public.is_session_member(session_id))
  with check (user_id = auth.uid() and public.is_session_member(session_id));

grant select, insert, update, delete on
  public.profiles, public.exercises, public.routines, public.routine_exercises,
  public.sessions, public.session_exercises, public.set_logs
  to authenticated;
grant execute on function public.join_session(text) to authenticated;
grant execute on function public.is_session_member(uuid) to authenticated;

-- Realtime for partner sync (safe to re-run: ignore duplicate errors by
-- checking membership first via a DO block)
do $$
begin
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and tablename = 'set_logs') then
    alter publication supabase_realtime add table public.set_logs;
  end if;
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and tablename = 'sessions') then
    alter publication supabase_realtime add table public.sessions;
  end if;
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and tablename = 'session_exercises') then
    alter publication supabase_realtime add table public.session_exercises;
  end if;
end $$;

-- ------------------------------------------------------------ seed library
-- 114 exercises; gif_url from ExerciseDB (oss.exercisedb.dev, non-commercial
-- terms, AscendAPI attribution in app footer). Null gif_url = original
-- fallback icon in the app. Generated by the build matcher with strict
-- press-vs-fly / angle / equipment validation.
insert into public.exercises (name, muscle_group, equipment, pattern, gif_url) values
  ('Bench Press (Barbell)', 'Chest', 'Barbell', 'push', 'https://static.exercisedb.dev/media/EIeI8Vf.gif'),
  ('Bench Press (Dumbbell)', 'Chest', 'Dumbbell', 'push', 'https://static.exercisedb.dev/media/SpYC0Kp.gif'),
  ('Incline Bench Press (Barbell)', 'Chest', 'Barbell', 'push', 'https://static.exercisedb.dev/media/3TZduzM.gif'),
  ('Incline Bench Press (Dumbbell)', 'Chest', 'Dumbbell', 'push', 'https://static.exercisedb.dev/media/B3Rxp6L.gif'),
  ('Decline Bench Press (Dumbbell)', 'Chest', 'Dumbbell', 'push', 'https://static.exercisedb.dev/media/DwhEmmE.gif'),
  ('Chest Press (Machine)', 'Chest', 'Machine', 'push', 'https://static.exercisedb.dev/media/DOoWcnA.gif'),
  ('Incline Chest Press (Machine)', 'Chest', 'Machine', 'push', 'https://static.exercisedb.dev/media/jHAnWmT.gif'),
  ('Chest Fly (Dumbbell)', 'Chest', 'Dumbbell', 'push', 'https://static.exercisedb.dev/media/yz9nUhF.gif'),
  ('Incline Chest Fly (Dumbbell)', 'Chest', 'Dumbbell', 'push', 'https://static.exercisedb.dev/media/ESOd5Pl.gif'),
  ('Cable Fly', 'Chest', 'Cable', 'push', 'https://static.exercisedb.dev/media/FVmZVhk.gif'),
  ('Pec Deck (Machine)', 'Chest', 'Machine', 'push', null),
  ('Chest Dip', 'Chest', 'Bodyweight', 'push', 'https://static.exercisedb.dev/media/9WTm7dq.gif'),
  ('Push Up', 'Chest', 'Bodyweight', 'push', 'https://static.exercisedb.dev/media/I4hDWkc.gif'),
  ('Incline Dumbbell Squeeze Press', 'Chest', 'Dumbbell', 'push', null),
  ('Reverse Grip Bench Press', 'Chest', 'Barbell', 'push', 'https://static.exercisedb.dev/media/945zpRg.gif'),
  ('Bench Press (Smith Machine)', 'Chest', 'Smith Machine', 'push', null),
  ('Lat Pulldown (Cable)', 'Back', 'Cable', 'pull', 'https://static.exercisedb.dev/media/qdRxqCj.gif'),
  ('Lat Pulldown - Close Grip (Cable)', 'Back', 'Cable', 'pull', 'https://static.exercisedb.dev/media/4c9BhzB.gif'),
  ('Seated Cable Row - V Grip (Cable)', 'Back', 'Cable', 'pull', 'https://static.exercisedb.dev/media/fUBheHs.gif'),
  ('Bent Over Row (Barbell)', 'Back', 'Barbell', 'pull', 'https://static.exercisedb.dev/media/eZyBC3j.gif'),
  ('Bent Over Row (Dumbbell)', 'Back', 'Dumbbell', 'pull', 'https://static.exercisedb.dev/media/BJ0Hz5L.gif'),
  ('One Arm Dumbbell Row', 'Back', 'Dumbbell', 'pull', 'https://static.exercisedb.dev/media/v2DfH14.gif'),
  ('T Bar Row', 'Back', 'Barbell', 'pull', 'https://static.exercisedb.dev/media/aaXr7ld.gif'),
  ('Iso-Lateral High Row (Machine)', 'Back', 'Machine', 'pull', 'https://static.exercisedb.dev/media/OIFMAp1.gif'),
  ('Pull Up (Assisted)', 'Back', 'Machine', 'pull', 'https://static.exercisedb.dev/media/kiJ4Z2K.gif'),
  ('Pull Up', 'Back', 'Bodyweight', 'pull', 'https://static.exercisedb.dev/media/lBDjFxJ.gif'),
  ('Chin Up', 'Back', 'Bodyweight', 'pull', 'https://static.exercisedb.dev/media/T2mxWqc.gif'),
  ('Deadlift (Barbell)', 'Back', 'Barbell', 'hinge', 'https://static.exercisedb.dev/media/ila4NZS.gif'),
  ('Romanian Deadlift (Barbell)', 'Hamstrings', 'Barbell', 'hinge', 'https://static.exercisedb.dev/media/wQ2c4XD.gif'),
  ('Romanian Deadlift (Dumbbell)', 'Hamstrings', 'Dumbbell', 'hinge', 'https://static.exercisedb.dev/media/rR0LJzx.gif'),
  ('Back Extension', 'Back', 'Bodyweight', 'hinge', 'https://static.exercisedb.dev/media/zhMwOwE.gif'),
  ('Super Rowing', 'Back', 'Machine', 'pull', null),
  ('Face Pull (Cable)', 'Shoulders', 'Cable', 'pull', null),
  ('Straight Arm Pulldown (Cable)', 'Back', 'Cable', 'pull', 'https://static.exercisedb.dev/media/x69MAlq.gif'),
  ('Overhead Press (Barbell)', 'Shoulders', 'Barbell', 'push', 'https://static.exercisedb.dev/media/kTbSH9h.gif'),
  ('Overhead Press (Dumbbell)', 'Shoulders', 'Dumbbell', 'push', 'https://static.exercisedb.dev/media/A6wtbuL.gif'),
  ('Seated Shoulder Press (Machine)', 'Shoulders', 'Machine', 'push', 'https://static.exercisedb.dev/media/67n3r98.gif'),
  ('Lateral Raise (Dumbbell)', 'Shoulders', 'Dumbbell', 'shoulders', 'https://static.exercisedb.dev/media/DsgkuIt.gif'),
  ('Lateral Raise (Cable)', 'Shoulders', 'Cable', 'shoulders', 'https://static.exercisedb.dev/media/goJ6ezq.gif'),
  ('Front Raise (Dumbbell)', 'Shoulders', 'Dumbbell', 'shoulders', 'https://static.exercisedb.dev/media/3eGE2JC.gif'),
  ('Rear Delt Fly (Dumbbell)', 'Shoulders', 'Dumbbell', 'shoulders', 'https://static.exercisedb.dev/media/8DiFDVA.gif'),
  ('Reverse Pec Deck (Machine)', 'Shoulders', 'Machine', 'shoulders', 'https://static.exercisedb.dev/media/myfUsKf.gif'),
  ('Arnold Press (Dumbbell)', 'Shoulders', 'Dumbbell', 'push', 'https://static.exercisedb.dev/media/eOrFCnx.gif'),
  ('Shrug (Dumbbell)', 'Traps', 'Dumbbell', 'pull', 'https://static.exercisedb.dev/media/NJzBsGJ.gif'),
  ('Shrug (Barbell)', 'Traps', 'Barbell', 'pull', 'https://static.exercisedb.dev/media/dG7tG5y.gif'),
  ('Upright Row (Barbell)', 'Shoulders', 'Barbell', 'pull', 'https://static.exercisedb.dev/media/83HoW9X.gif'),
  ('Overhead Press (Smith Machine)', 'Shoulders', 'Smith Machine', 'push', 'https://static.exercisedb.dev/media/903mzG8.gif'),
  ('Bicep Curl (Dumbbell)', 'Biceps', 'Dumbbell', 'arms', 'https://static.exercisedb.dev/media/NbVPDMW.gif'),
  ('Bicep Curl (Barbell)', 'Biceps', 'Barbell', 'arms', 'https://static.exercisedb.dev/media/25GPyDY.gif'),
  ('EZ Bar Biceps Curl', 'Biceps', 'EZ Bar', 'arms', 'https://static.exercisedb.dev/media/6TG6x2w.gif'),
  ('Bicep Curl (Cable)', 'Biceps', 'Cable', 'arms', 'https://static.exercisedb.dev/media/G08RZcQ.gif'),
  ('Hammer Curl (Dumbbell)', 'Biceps', 'Dumbbell', 'arms', 'https://static.exercisedb.dev/media/2NpxjC1.gif'),
  ('Pinwheel Curl (Dumbbell)', 'Biceps', 'Dumbbell', 'arms', 'https://static.exercisedb.dev/media/HDYiZcY.gif'),
  ('Incline Curl (Dumbbell)', 'Biceps', 'Dumbbell', 'arms', 'https://static.exercisedb.dev/media/ae9UoXQ.gif'),
  ('Preacher Curl (Barbell)', 'Biceps', 'Barbell', 'arms', 'https://static.exercisedb.dev/media/qOgPVf6.gif'),
  ('Concentration Curl (Dumbbell)', 'Biceps', 'Dumbbell', 'arms', 'https://static.exercisedb.dev/media/gvsWLQw.gif'),
  ('Kettlebell Curl', 'Biceps', 'Kettlebell', 'arms', null),
  ('Reverse Curl (Barbell)', 'Forearms', 'Barbell', 'arms', 'https://static.exercisedb.dev/media/xNrS20v.gif'),
  ('Spider Curl (Dumbbell)', 'Biceps', 'Dumbbell', 'arms', 'https://static.exercisedb.dev/media/6sMAmNv.gif'),
  ('Triceps Pushdown', 'Triceps', 'Cable', 'arms', 'https://static.exercisedb.dev/media/3ZflifB.gif'),
  ('Triceps Rope Pushdown', 'Triceps', 'Cable', 'arms', 'https://static.exercisedb.dev/media/dU605di.gif'),
  ('Triceps Extension (Machine)', 'Triceps', 'Machine', 'arms', 'https://static.exercisedb.dev/media/Ser9eQp.gif'),
  ('Triceps Extension (Dumbbell)', 'Triceps', 'Dumbbell', 'arms', 'https://static.exercisedb.dev/media/kont8Ut.gif'),
  ('Skullcrusher (Barbell)', 'Triceps', 'Barbell', 'arms', 'https://static.exercisedb.dev/media/iZop9xO.gif'),
  ('Overhead Triceps Extension (Cable)', 'Triceps', 'Cable', 'arms', 'https://static.exercisedb.dev/media/1xHyxys.gif'),
  ('Tricep Press', 'Triceps', 'Machine', 'arms', null),
  ('Triceps Kickback (Dumbbell)', 'Triceps', 'Dumbbell', 'arms', 'https://static.exercisedb.dev/media/W6PxUkg.gif'),
  ('Close Grip Bench Press (Barbell)', 'Triceps', 'Barbell', 'push', 'https://static.exercisedb.dev/media/J6Dx1Mu.gif'),
  ('Bench Dip', 'Triceps', 'Bodyweight', 'push', 'https://static.exercisedb.dev/media/9RT8oQW.gif'),
  ('Squat (Barbell)', 'Quads', 'Barbell', 'squat', null),
  ('Squat (Machine)', 'Quads', 'Machine', 'squat', null),
  ('Leg Press (Machine)', 'Quads', 'Machine', 'squat', 'https://static.exercisedb.dev/media/10Z2DXU.gif'),
  ('Leg Extension (Machine)', 'Quads', 'Machine', 'legs', 'https://static.exercisedb.dev/media/my33uHU.gif'),
  ('Lying Leg Curl (Machine)', 'Hamstrings', 'Machine', 'legs', 'https://static.exercisedb.dev/media/17lJ1kr.gif'),
  ('Seated Leg Curl (Machine)', 'Hamstrings', 'Machine', 'legs', 'https://static.exercisedb.dev/media/Zg3XY7P.gif'),
  ('Standing Leg Curls', 'Hamstrings', 'Machine', 'legs', null),
  ('Bulgarian Split Squat (Dumbbell)', 'Quads', 'Dumbbell', 'single-leg', 'https://static.exercisedb.dev/media/qx4fgX7.gif'),
  ('Lunge (Dumbbell)', 'Quads', 'Dumbbell', 'single-leg', 'https://static.exercisedb.dev/media/RRWFUcw.gif'),
  ('Walking Lunge (Dumbbell)', 'Quads', 'Dumbbell', 'single-leg', 'https://static.exercisedb.dev/media/RRWFUcw.gif'),
  ('Goblet Squat (Dumbbell)', 'Quads', 'Dumbbell', 'squat', 'https://static.exercisedb.dev/media/yn8yg1r.gif'),
  ('Hip Thrust (Barbell)', 'Glutes', 'Barbell', 'hinge', 'https://static.exercisedb.dev/media/qg2PGl6.gif'),
  ('Glute Bridge', 'Glutes', 'Bodyweight', 'hinge', 'https://static.exercisedb.dev/media/u0cNiij.gif'),
  ('Standing Calf Raise (Machine)', 'Calves', 'Machine', 'calf', 'https://static.exercisedb.dev/media/ykUOVze.gif'),
  ('Seated Calf Raise (Machine)', 'Calves', 'Machine', 'calf', 'https://static.exercisedb.dev/media/bOOdeyc.gif'),
  ('Nordic Curl', 'Hamstrings', 'Bodyweight', 'legs', null),
  ('Hip Abduction (Machine)', 'Glutes', 'Machine', 'legs', 'https://static.exercisedb.dev/media/CHpahtl.gif'),
  ('Hip Adduction (Machine)', 'Adductors', 'Machine', 'legs', 'https://static.exercisedb.dev/media/oHsrypV.gif'),
  ('Step Up (Dumbbell)', 'Quads', 'Dumbbell', 'single-leg', 'https://static.exercisedb.dev/media/aXtJhlg.gif'),
  ('Hack Squat (Machine)', 'Quads', 'Machine', 'squat', 'https://static.exercisedb.dev/media/Qa55kX1.gif'),
  ('Squat (Smith Machine)', 'Quads', 'Smith Machine', 'squat', null),
  ('Decline Crunch', 'Core', 'Bodyweight', 'core', 'https://static.exercisedb.dev/media/9Ap7miY.gif'),
  ('Crunch', 'Core', 'Bodyweight', 'core', 'https://static.exercisedb.dev/media/TFqbd8t.gif'),
  ('Plank', 'Core', 'Bodyweight', 'core', 'https://static.exercisedb.dev/media/VBAWRPG.gif'),
  ('Russian Twist', 'Core', 'Bodyweight', 'core', 'https://static.exercisedb.dev/media/XVDdcoj.gif'),
  ('Hanging Leg Raise', 'Core', 'Bodyweight', 'core', 'https://static.exercisedb.dev/media/I3tsCnC.gif'),
  ('Cable Crunch', 'Core', 'Cable', 'core', 'https://static.exercisedb.dev/media/WW95auq.gif'),
  ('Ab Wheel', 'Core', 'Bodyweight', 'core', 'https://static.exercisedb.dev/media/NAgVB3t.gif'),
  ('Toe Touch Crunch', 'Core', 'Bodyweight', 'core', null),
  ('Dead Bug', 'Core', 'Bodyweight', 'core', 'https://static.exercisedb.dev/media/iny3m5y.gif'),
  ('Bird Dog', 'Core', 'Bodyweight', 'core', null),
  ('Mountain Climber', 'Core', 'Bodyweight', 'core', 'https://static.exercisedb.dev/media/RJgzwny.gif'),
  ('Sit Up', 'Core', 'Bodyweight', 'core', 'https://static.exercisedb.dev/media/Bn6TXyO.gif'),
  ('Leg Raise', 'Core', 'Bodyweight', 'core', 'https://static.exercisedb.dev/media/9IxJdtC.gif'),
  ('Pallof Press (Cable)', 'Core', 'Cable', 'core', 'https://static.exercisedb.dev/media/9pa4H5m.gif'),
  ('Treadmill', 'Cardio', 'Machine', 'cardio', 'https://static.exercisedb.dev/media/rjiM4L3.gif'),
  ('Running', 'Cardio', 'Bodyweight', 'cardio', 'https://static.exercisedb.dev/media/oLrKqDH.gif'),
  ('Cycling', 'Cardio', 'Machine', 'cardio', 'https://static.exercisedb.dev/media/a8VDgLw.gif'),
  ('Rowing Machine', 'Cardio', 'Machine', 'cardio', null),
  ('Elliptical', 'Cardio', 'Machine', 'cardio', 'https://static.exercisedb.dev/media/rjtuP6X.gif'),
  ('Stair Climber', 'Cardio', 'Machine', 'cardio', null),
  ('Suitcase Carry', 'Core', 'Dumbbell', 'core', null),
  ('Farmer''s Walk', 'Forearms', 'Dumbbell', 'core', 'https://static.exercisedb.dev/media/qPEzJjA.gif'),
  ('Tibialis Raise', 'Calves', 'Bodyweight', 'calf', null),
  ('Wrist Roller', 'Forearms', 'Other', 'arms', 'https://static.exercisedb.dev/media/bd5b860.gif')
on conflict do nothing;

-- Keep-alive: anon may read seed exercises only (owner_id is null),
-- so daily REST reads count as activity vs free-tier pausing. Added Dec 24, 2026.
grant select on public.exercises to anon;
drop policy if exists "exercises seed read anon" on public.exercises;
create policy "exercises seed read anon" on public.exercises for select to anon using (owner_id is null);

-- Per-exercise notes (Dec 27, 2026): note text + when it was saved.
-- The timestamp is stored for later use and not displayed in the app.
alter table public.session_exercises add column if not exists note text;
alter table public.session_exercises add column if not exists note_updated_at timestamptz;
