create schema if not exists tracker;
revoke all on schema tracker from public, anon, authenticated;

create table public.tracker_settings (
  user_id uuid primary key references auth.users on delete cascade,
  timezone text not null default 'Asia/Kolkata',
  theme text not null default 'dark' check (theme in ('dark','light'))
);

create table public.problems (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  title text not null check (length(trim(title)) between 1 and 300),
  url text not null check (url ~* '^https?://[^ /?#@]+[^[:space:]]*$' and length(url) <= 2000),
  canonical_url text not null check (canonical_url ~* '^https?://[^ /?#@]+[^[:space:]]*$' and length(canonical_url) <= 2000),
  platform text check (length(platform) <= 80),
  external_id text check (length(external_id) <= 100),
  difficulty text not null check (difficulty in ('Easy','Medium','Hard')),
  topics text[] not null default '{}' check (cardinality(topics) <= 40),
  source text check (length(source) <= 300),
  notes text check (length(notes) <= 10000),
  archived boolean not null default false,
  manual_metadata boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, canonical_url)
);
create unique index problems_platform_identity on public.problems
  (user_id, lower(platform), lower(external_id)) where platform is not null and external_id is not null;
create index problems_inventory on public.problems (user_id, difficulty, id) where not archived;

create table public.problem_progress (
  problem_id uuid primary key,
  user_id uuid not null references auth.users on delete cascade,
  status text not null default 'unsolved' check (status in ('unsolved','attempted','solved')),
  first_solved_at timestamptz,
  first_solved_date date,
  last_solved_at timestamptz,
  last_attempt_at timestamptz,
  revisit_date date,
  personal_notes text check (length(personal_notes) <= 10000),
  foreign key (user_id, problem_id) references public.problems (user_id,id) on delete cascade,
  check ((first_solved_at is null) = (first_solved_date is null)),
  check (status <> 'solved' or first_solved_at is not null)
);
create index progress_revisit on public.problem_progress (user_id, revisit_date) where revisit_date is not null;
create index progress_first_solved on public.problem_progress (user_id, first_solved_date);

create table public.daily_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  local_date date not null,
  timezone text not null,
  hard_replaced boolean not null default false,
  reflection text check (length(reflection) <= 10000),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (user_id, local_date),
  unique (user_id, id)
);

create table public.daily_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  session_id uuid not null,
  problem_id uuid not null,
  slot smallint not null check (slot between 1 and 8),
  difficulty text not null check (
    (slot = 1 and difficulty = 'Easy') or (slot = 5 and difficulty = 'Hard')
    or (slot in (2,3,4,6,7,8) and difficulty = 'Medium')
  ),
  status text not null default 'pending' check (status in ('pending','attempted','solved','deferred')),
  replaces_task_id uuid,
  snapshot jsonb not null,
  assigned_at timestamptz not null default now(),
  completed_at timestamptz,
  deferred_at timestamptz,
  unique (user_id, session_id, id),
  unique (session_id, problem_id),
  foreign key (user_id, session_id) references public.daily_sessions (user_id,id) on delete cascade,
  foreign key (user_id, problem_id) references public.problems (user_id,id),
  foreign key (user_id, session_id, replaces_task_id) references public.daily_tasks (user_id,session_id,id)
    deferrable initially deferred,
  check ((status = 'deferred') = (deferred_at is not null)),
  check ((status = 'solved') = (completed_at is not null))
);
create unique index one_active_task_per_slot on public.daily_tasks (session_id,slot) where status <> 'deferred';
create index tasks_problem_history on public.daily_tasks (user_id,problem_id,assigned_at desc);

create table public.extra_practice (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  session_id uuid not null,
  problem_id uuid not null,
  snapshot jsonb not null,
  status text not null default 'pending' check (status in ('pending','attempted','solved')),
  added_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (session_id, problem_id),
  foreign key (user_id, session_id) references public.daily_sessions (user_id,id) on delete cascade,
  foreign key (user_id, problem_id) references public.problems (user_id,id),
  check ((status = 'solved') = (completed_at is not null))
);

create table public.problem_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  problem_id uuid not null,
  session_id uuid,
  task_id uuid,
  activity text not null check (activity in ('daily','extra','library')),
  outcome text not null check (outcome in ('attempted','solved')),
  local_date date not null,
  completed_at timestamptz not null default now(),
  minutes integer check (minutes between 1 and 1440),
  attempt_count integer check (attempt_count between 1 and 1000),
  independent boolean,
  hints boolean,
  editorial boolean,
  approach text check (length(approach) <= 10000),
  observations text check (length(observations) <= 10000),
  mistakes text check (length(mistakes) <= 10000),
  takeaway text check (length(takeaway) <= 10000),
  foreign key (user_id, problem_id) references public.problems (user_id,id),
  foreign key (user_id, session_id) references public.daily_sessions (user_id,id) on delete cascade,
  foreign key (user_id,session_id,task_id) references public.daily_tasks (user_id,session_id,id),
  check ((activity = 'daily') = (task_id is not null)),
  check ((activity = 'library') = (session_id is null))
);
create index attempts_date on public.problem_attempts (user_id,local_date);
create index attempts_problem on public.problem_attempts (user_id,problem_id,completed_at desc);

create table public.revisit_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  problem_id uuid not null,
  scheduled_date date not null,
  local_date date not null,
  completed_at timestamptz not null default now(),
  independent boolean,
  remembered boolean,
  forgotten text check (length(forgotten) <= 10000),
  observations text check (length(observations) <= 10000),
  next_date date,
  foreign key (user_id,problem_id) references public.problems (user_id,id)
);
create index reviews_date on public.revisit_history (user_id,local_date);

do $$
declare target text;
begin
  foreach target in array array['tracker_settings','problems','problem_progress','daily_sessions',
    'daily_tasks','extra_practice','problem_attempts','revisit_history'] loop
    execute format('alter table public.%I enable row level security',target);
    execute format('revoke all on public.%I from public, anon, authenticated',target);
    execute format('grant select on public.%I to authenticated',target);
    execute format('create policy owner_read on public.%I for select to authenticated using ((select auth.uid()) = user_id)',target);
  end loop;
end
$$;

create view public.problem_library with (security_invoker = true) as
select p.*, coalesce(g.status, 'unsolved') as status, g.revisit_date, g.personal_notes, g.first_solved_at,
  g.last_solved_at, g.last_attempt_at,
  exists(select 1 from public.daily_tasks t where t.user_id=p.user_id and t.problem_id=p.id) as assigned
from public.problems p left join public.problem_progress g on g.problem_id=p.id and g.user_id=p.user_id;

create view public.daily_results with (security_invoker = true) as
select s.*,
  case when hard_replaced then 7 else 5 end as required,
  (select count(*)::integer from public.daily_tasks t where t.session_id=s.id and t.status='solved') as solved,
  (select count(*)::integer from public.extra_practice e where e.session_id=s.id and e.status='solved') as extra_solved
from public.daily_sessions s;

revoke all on public.problem_library, public.daily_results from public, anon, authenticated;
grant select on public.problem_library, public.daily_results to authenticated;

create function tracker.owner_id() returns uuid language plpgsql stable set search_path = '' as $$
declare owner uuid := auth.uid();
begin
  if owner is null then raise exception 'Please sign in.' using errcode = '42501'; end if;
  return owner;
end
$$;

create function tracker.lock_account(owner uuid) returns void language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended(owner::text,0))
$$;

create function tracker.account_zone(owner uuid) returns text language sql stable set search_path = '' as $$
  select coalesce((select timezone from public.tracker_settings where user_id=owner),'Asia/Kolkata')
$$;

create function tracker.local_day(owner uuid, instant timestamptz default now())
returns date language sql stable set search_path = '' as $$
  select (instant at time zone tracker.account_zone(owner))::date
$$;

create function tracker.require_today(owner uuid, session uuid) returns public.daily_sessions
language plpgsql stable set search_path = '' as $$
declare result public.daily_sessions;
begin
  select * into result from public.daily_sessions where id=session and user_id=owner;
  if not found or result.local_date <> tracker.local_day(owner) then
    raise exception 'This session is no longer current. Refresh Today to continue.';
  end if;
  return result;
end
$$;

create function tracker.catalog_snapshot(p public.problems) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id',p.id,'title',p.title,'url',p.url,'difficulty',p.difficulty,
     'platform',p.platform,'external_id',p.external_id,'topics',p.topics)
$$;

create function tracker.select_problems(owner uuid, session uuid, level text, amount integer)
returns setof uuid language sql stable set search_path = '' as $$
  select p.id
  from public.problems p
  left join public.problem_progress g on g.problem_id=p.id and g.user_id=owner
  left join lateral (
    select max(t.assigned_at) as last_assigned
    from public.daily_tasks t where t.user_id=owner and t.problem_id=p.id
  ) h on true
  where p.user_id=owner and p.difficulty=level and not p.archived
    and g.first_solved_at is null and coalesce(g.status,'unsolved') <> 'solved'
    and not exists(select 1 from public.daily_tasks t where t.session_id=session and t.problem_id=p.id)
  order by (h.last_assigned is not null), h.last_assigned asc,
    (select count(*) from public.daily_tasks t
       where t.session_id=session and t.status <> 'deferred'
       and exists (select 1 from unnest(p.topics) new_topic
         cross join jsonb_array_elements_text(t.snapshot->'topics') old_topic
         where lower(new_topic)=lower(old_topic))),
    md5(session::text || p.id::text), p.id
  limit amount
$$;

create function tracker.assign_problem(owner uuid, session uuid, problem uuid, slot_number integer, previous uuid default null)
returns void language sql set search_path = '' as $$
  insert into public.daily_tasks(user_id,session_id,problem_id,slot,difficulty,snapshot,replaces_task_id)
  select owner,session,p.id,slot_number,p.difficulty,tracker.catalog_snapshot(p),previous
  from public.problems p where p.user_id=owner and p.id=problem
$$;

create function tracker.sync_completion(owner uuid, session uuid) returns void
language sql set search_path = '' as $$
  update public.daily_sessions s set completed_at =
    case when r.solved=r.required then coalesce(s.completed_at,now()) else null end
  from public.daily_results r where s.user_id=owner and s.id=session and r.id=s.id
$$;

create function public.open_today(p_fill boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); session public.daily_sessions;
  day date; zone text; is_new boolean; slot_number integer; level text; chosen uuid;
begin
  perform tracker.lock_account(owner);
  zone := tracker.account_zone(owner);
  day := tracker.local_day(owner);
  insert into public.daily_sessions(user_id,local_date,timezone) values(owner,day,zone)
    on conflict (user_id,local_date) do nothing returning * into session;
  is_new := found;
  if not is_new then
    select * into session from public.daily_sessions where user_id=owner and local_date=day;
  end if;
  if is_new or coalesce(p_fill,false) then
    for slot_number in 1..5 loop
      if slot_number=5 and session.hard_replaced then continue; end if;
      if exists(select 1 from public.daily_tasks where session_id=session.id and slot=slot_number) then continue; end if;
      level := case slot_number when 1 then 'Easy' when 5 then 'Hard' else 'Medium' end;
      select * into chosen from tracker.select_problems(owner,session.id,level,1);
      if chosen is not null then perform tracker.assign_problem(owner,session.id,chosen,slot_number); end if;
    end loop;
  end if;
  return session.id;
end
$$;

create function public.replace_daily_task(p_session uuid, p_task uuid, p_hard boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); session public.daily_sessions; previous public.daily_tasks;
  chosen uuid; offset_slot integer; available integer;
begin
  perform tracker.lock_account(owner);
  session := tracker.require_today(owner,p_session);
  select * into previous from public.daily_tasks where session_id=p_session and user_id=owner and id=p_task;
  if not found or previous.status not in ('pending','attempted') then
    raise exception 'This task has already changed. Refresh Today and try again.';
  end if;
  if coalesce(p_hard,false) then
    if previous.slot<>5 or session.hard_replaced then raise exception 'Only an active Hard task can be exchanged.'; end if;
    select count(*) into available from tracker.select_problems(owner,p_session,'Medium',3);
    if available<3 then
      raise exception 'Hard replacement needs 3 unused Medium problems. % available, % more needed.', available, 3-available;
    end if;
    update public.daily_tasks set status='deferred', deferred_at=now() where id=previous.id;
    update public.daily_sessions set hard_replaced=true where id=p_session;
    for offset_slot in 6..8 loop
      select * into chosen from tracker.select_problems(owner,p_session,'Medium',1);
      perform tracker.assign_problem(owner,p_session,chosen,offset_slot,previous.id);
    end loop;
  else
    if previous.difficulty<>'Medium' then raise exception 'Only Medium tasks can be replaced one for one.'; end if;
    select * into chosen from tracker.select_problems(owner,p_session,'Medium',1);
    if chosen is null then raise exception 'No unused Medium problem is available. Add 1 more Medium problem to replace this task.'; end if;
    update public.daily_tasks set status='deferred', deferred_at=now() where id=previous.id;
    perform tracker.assign_problem(owner,p_session,chosen,previous.slot,previous.id);
  end if;
  perform tracker.sync_completion(owner,p_session);
end
$$;

create function public.add_extra_practice(p_session uuid, p_problem uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); session public.daily_sessions;
begin
  perform tracker.lock_account(owner);
  session := tracker.require_today(owner,p_session);
  if session.completed_at is null then raise exception 'Complete the daily quota to unlock Extra Practice.'; end if;
  if not exists(select 1 from public.problem_library p where p.user_id=owner and p.id=p_problem
    and not p.archived and (p.status<>'solved' or p.revisit_date is not null))
    then raise exception 'Choose an active unsolved problem or a scheduled revisit.'; end if;
  if exists(select 1 from public.daily_tasks where session_id=p_session and problem_id=p_problem and status<>'deferred')
    then raise exception 'This problem is already part of today’s required practice.'; end if;
  insert into public.extra_practice(user_id,session_id,problem_id,snapshot)
    select owner,p_session,p_problem,tracker.catalog_snapshot(p) from public.problems p where p.user_id=owner and p.id=p_problem
    on conflict (session_id,problem_id) do nothing;
end
$$;

create function public.record_activity(p_problem uuid, p_status text, p_session uuid default null,
  p_task uuid default null, p_details jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); session public.daily_sessions; task public.daily_tasks;
  extra public.extra_practice; old_status text; activity_kind text := 'library'; day date; instant timestamptz := now();
begin
  perform tracker.lock_account(owner);
  if p_status is null or p_status not in ('unsolved','attempted','solved') then raise exception 'Invalid progress status.'; end if;
  if not exists(select 1 from public.problems where id=p_problem and user_id=owner) then raise exception 'Problem not found.'; end if;
  select status into old_status from public.problem_progress where problem_id=p_problem and user_id=owner;
  day := tracker.local_day(owner,instant);
  if p_session is not null then
    session := tracker.require_today(owner,p_session);
    if p_status='unsolved' then raise exception 'Use the library to change a global status to Unsolved.'; end if;
    if p_task is not null then
      activity_kind := 'daily';
      select * into task from public.daily_tasks where session_id=p_session and id=p_task and problem_id=p_problem;
      if not found or task.status='deferred' then raise exception 'This task has been replaced or is unavailable.'; end if;
      if task.status='solved' or (task.status=p_status and coalesce(p_details,'{}')='{}') then return; end if;
      update public.daily_tasks set status=p_status,
        completed_at=case when p_status='solved' then instant end where id=p_task;
      perform tracker.sync_completion(owner,p_session);
    else
      activity_kind := 'extra';
      if session.completed_at is null then raise exception 'Complete the daily quota to unlock Extra Practice.'; end if;
      select * into extra from public.extra_practice where session_id=p_session and problem_id=p_problem;
      if not found then raise exception 'Add this problem to Extra Practice first.'; end if;
      if extra.status='solved' or (extra.status=p_status and coalesce(p_details,'{}')='{}') then return; end if;
      update public.extra_practice set status=p_status,
        completed_at=case when p_status='solved' then instant end where id=extra.id;
    end if;
  elsif p_task is not null then
    raise exception 'A daily task requires its session.';
  elsif old_status=p_status and coalesce(p_details,'{}')='{}' then
    return;
  end if;
  insert into public.problem_progress (problem_id,user_id,status,last_attempt_at,first_solved_at,first_solved_date,last_solved_at)
  values(p_problem,owner,case when p_session is not null and old_status='solved' then 'solved' else p_status end,
    case when p_status<>'unsolved' then instant end,
    case when p_status='solved' then instant end,case when p_status='solved' then day end,
    case when p_status='solved' then instant end)
  on conflict(problem_id) do update set status=excluded.status,
    last_attempt_at=coalesce(excluded.last_attempt_at,public.problem_progress.last_attempt_at),
    first_solved_at=coalesce(public.problem_progress.first_solved_at,excluded.first_solved_at),
    first_solved_date=coalesce(public.problem_progress.first_solved_date,excluded.first_solved_date),
    last_solved_at=coalesce(excluded.last_solved_at,public.problem_progress.last_solved_at);
  if p_status<>'unsolved' then
    insert into public.problem_attempts(user_id,problem_id,session_id,task_id,activity,outcome,local_date,completed_at,
      minutes,attempt_count,independent,hints,editorial,approach,observations,mistakes,takeaway)
    values(owner,p_problem,p_session,p_task,activity_kind,p_status,day,instant,
      (p_details->>'minutes')::integer,(p_details->>'attempt_count')::integer,(p_details->>'independent')::boolean,
      (p_details->>'hints')::boolean,(p_details->>'editorial')::boolean,p_details->>'approach',
      p_details->>'observations',p_details->>'mistakes',p_details->>'takeaway');
  end if;
end
$$;
