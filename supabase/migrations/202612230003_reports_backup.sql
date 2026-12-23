create function tracker.streaks(owner uuid, day date) returns jsonb
language sql stable set search_path = '' as $$
  with completed as (
    select local_date,local_date-row_number() over(order by local_date)::integer as run
    from public.daily_sessions where user_id=owner and completed_at is not null and local_date<=day
  ), runs as (
    select max(local_date) as last_day,count(*)::integer as days from completed group by run
  )
  select jsonb_build_object('current',coalesce(max(days) filter(where last_day>=day-1),0),'longest',coalesce(max(days),0))
  from runs
$$;

create function public.tracker_context() returns jsonb language sql stable security definer set search_path = '' as $$
  with account as (select tracker.owner_id() as id)
  select jsonb_build_object('date',tracker.local_day(id),'timezone',tracker.account_zone(id),
    'theme',coalesce((select theme from public.tracker_settings where user_id=id),'dark'),
    'streak',tracker.streaks(id,tracker.local_day(id))) from account
$$;

create function public.tracker_statistics() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); today_date date := tracker.local_day(owner);
  week_start date := date_trunc('week',today_date)::date; month_start date := date_trunc('month',today_date)::date; answer jsonb;
begin
  with library as (select * from public.problem_library where user_id=owner),
  first_solves as (select g.problem_id,g.first_solved_date as day,l.difficulty,l.topics
    from public.problem_progress g join library l on l.id=g.problem_id where g.user_id=owner and g.first_solved_date is not null),
  days as (select month_start+i as day from generate_series(0,today_date-month_start) i
    union select week_start+i from generate_series(0,today_date-week_start) i),
  topics as (
    select min(topic) as name, count(*) filter (where l.first_solved_at is not null) as solved,
      count(*) filter (where l.status='attempted') as attempted,
      count(*) filter (where l.first_solved_at is not null and l.difficulty='Easy') as easy,
      count(*) filter (where l.first_solved_at is not null and l.difficulty='Medium') as medium,
      count(*) filter (where l.first_solved_at is not null and l.difficulty='Hard') as hard,
      count(*) filter (where practiced.problem_id is not null) as this_week
    from library l left join (
      select distinct a.problem_id from public.problem_attempts a
      where a.user_id=owner and a.local_date between week_start and today_date
    ) practiced on practiced.problem_id=l.id cross join lateral (
      select distinct on (lower(entry)) entry as topic from unnest(l.topics) entry order by lower(entry),entry
    ) labels group by lower(topic)
  ), counts as (
    select count(*) as library, count(*) filter(where first_solved_at is not null) as first_solves,
      count(*) filter(where last_attempt_at is not null) as attempted,
      count(*) filter(where status<>'solved') as unsolved,
      count(*) filter(where revisit_date<=today_date) as due from library
  ), sessions as (select * from public.daily_sessions where user_id=owner and local_date<=today_date),
  methods as (select a.* from public.problem_attempts a where a.user_id=owner and a.outcome='solved'),
  reviews as (select * from public.revisit_history where user_id=owner),
  deferred as (select t.problem_id,s.local_date as day from public.daily_tasks t
    join sessions s on s.id=t.session_id where t.status='deferred'),
  unfinished as (select t.problem_id,s.local_date as day from public.daily_tasks t
    join sessions s on s.id=t.session_id where t.status in ('pending','attempted') and s.local_date<today_date)
  select jsonb_build_object(
    'counts',to_jsonb(counts),
    'deferred',(select count(distinct problem_id) from deferred),
    'reviews',(select count(*) from reviews),
    'complete',(select count(*) from sessions where completed_at is not null),
    'incomplete',(select count(*) from sessions where completed_at is null),
    'streak',tracker.streaks(owner,today_date),
    'difficulty',(select jsonb_build_object('Easy',count(*) filter(where difficulty='Easy'),
      'Medium',count(*) filter(where difficulty='Medium'),'Hard',count(*) filter(where difficulty='Hard')) from first_solves),
    'periods',(select jsonb_build_object('today',count(*) filter(where f.day=today_date),
      'week',count(*) filter(where f.day between week_start and today_date),
      'last_week',count(*) filter(where f.day between week_start-7 and week_start-1),
      'month',count(*) filter(where f.day between month_start and today_date)) from first_solves f),
    'weekly',(select jsonb_build_object(
      'quotas',(select count(*) from sessions where completed_at is not null and local_date>=week_start),
      'previous_quotas',(select count(*) from sessions where completed_at is not null and local_date between week_start-7 and week_start-1),
      'reviews',(select count(*) from reviews where local_date between week_start and today_date),
      'unfinished',(select count(distinct problem_id) from
        (select * from deferred union select * from unfinished) incidents where incidents.day between week_start and today_date),
      'difficulty',(select jsonb_build_object('Easy',count(*) filter(where difficulty='Easy'),
        'Medium',count(*) filter(where difficulty='Medium'),'Hard',count(*) filter(where difficulty='Hard'))
        from first_solves f where f.day between week_start and today_date)
    )),
    'topics',coalesce((select jsonb_agg(to_jsonb(topics) order by solved desc,attempted desc,name) from topics),'[]'),
    'activity',coalesce((select jsonb_agg(jsonb_build_object('date',d.day,'solved',d.amount) order by d.day)
      from (select days.day,count(f.problem_id) as amount from days left join first_solves f on f.day=days.day group by days.day) d),'[]'),
    'week_start',week_start,'month_start',month_start,
    'quality',(select jsonb_build_object('average_minutes',round(avg(minutes),1),
      'independent',round(100.0*count(*) filter(where independent)/nullif(count(independent),0),0),
      'editorial',round(100.0*count(*) filter(where editorial)/nullif(count(editorial),0),0)) from methods)
  ) into answer from counts;
  return answer;
end
$$;

create function public.export_tracker_backup() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); result jsonb := jsonb_build_object('version',1,'exported_at',now());
  target text; rows jsonb;
begin
  foreach target in array array['tracker_settings','problems','problem_progress','daily_sessions',
    'daily_tasks','extra_practice','problem_attempts','revisit_history'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(r) - ''user_id''),''[]'') from public.%I r where user_id=$1',target)
      into rows using owner;
    result := result || jsonb_build_object(target,rows);
  end loop;
  return result;
end
$$;

create function public.restore_tracker_backup(p_backup jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); target text; ids jsonb;
begin
  perform tracker.lock_account(owner);
  if p_backup->'version' is distinct from '1'::jsonb then raise exception 'Unsupported backup version.'; end if;
  if exists(select 1 from public.problems where user_id=owner) or exists(
    select 1 from public.daily_sessions s where s.user_id=owner and
      (s.reflection is not null or s.completed_at is not null or s.hard_replaced or
        exists(select 1 from public.daily_tasks t where t.session_id=s.id))
  ) then raise exception 'Restore into an empty tracker account to protect existing history.'; end if;
  delete from public.daily_sessions where user_id=owner;
  delete from public.tracker_settings where user_id=owner;
  select coalesce(jsonb_object_agg(old_id,gen_random_uuid()),'{}') into ids
  from (select distinct e->>'id' as old_id
    from unnest(array['problems','daily_sessions','daily_tasks','extra_practice','problem_attempts','revisit_history']) section
    cross join lateral jsonb_array_elements(p_backup->section) e where e->>'id' is not null) mapping;
  foreach target in array array['tracker_settings','problems','problem_progress','daily_sessions',
    'daily_tasks','extra_practice','problem_attempts','revisit_history'] loop
    if jsonb_typeof(p_backup->target) is distinct from 'array' then raise exception 'Backup section % is missing or invalid.',target; end if;
    execute format('insert into public.%1$I select r.* from jsonb_array_elements($1) e
      cross join lateral jsonb_populate_record(null::public.%1$I, e || jsonb_build_object(
        ''user_id'',$2,''id'',$3->>(e->>''id''),''problem_id'',$3->>(e->>''problem_id''),
        ''session_id'',$3->>(e->>''session_id''),''task_id'',$3->>(e->>''task_id''),
        ''replaces_task_id'',$3->>(e->>''replaces_task_id''),
        ''snapshot'',(e->''snapshot'') || jsonb_build_object(''id'',$3->>(e->>''problem_id''))
      )) r',target)
      using p_backup->target,owner,ids;
  end loop;
  if exists(select 1 from public.tracker_settings s where s.user_id=owner and not exists(
    select 1 from pg_timezone_names tz where tz.name=s.timezone
  )) or exists(select 1 from public.daily_sessions s where s.user_id=owner and not exists(
    select 1 from pg_timezone_names tz where tz.name=s.timezone
  )) then raise exception 'The backup contains an invalid timezone.'; end if;
  if exists(
    select 1 from public.daily_results s where s.user_id=owner and (
      ((s.solved=s.required) <> (s.completed_at is not null))
      or (s.hard_replaced and (
        (select count(*) from public.daily_tasks t where t.session_id=s.id and t.slot=5 and t.status='deferred')<>1
        or (select count(*) from public.daily_tasks t where t.session_id=s.id and t.slot between 6 and 8 and t.status<>'deferred')<>3
        or exists(select 1 from public.daily_tasks t where t.session_id=s.id and t.slot=5 and t.status<>'deferred')
      ))
      or (not s.hard_replaced and exists(
        select 1 from public.daily_tasks t where t.session_id=s.id and (t.slot>5 or (t.slot=5 and t.status='deferred'))
      ))
      or (s.completed_at is null and exists(select 1 from public.extra_practice e where e.session_id=s.id))
    )
  ) or exists(
    select 1 from public.daily_tasks t left join public.daily_tasks prior on prior.id=t.replaces_task_id
    where t.user_id=owner and (
      (t.replaces_task_id is null and t.slot>5)
      or (t.replaces_task_id is not null and (
        prior.id is null or prior.session_id<>t.session_id or prior.status<>'deferred'
        or not (t.slot=prior.slot and t.difficulty='Medium' or t.slot>5 and prior.slot=5)
      ))
      or (t.status='deferred' and (t.slot=1 or not exists(select 1 from public.daily_tasks next where next.replaces_task_id=t.id)))
    )
  ) then raise exception 'The backup contains an inconsistent daily quota or replacement record.'; end if;
end
$$;

do $$
declare routine record;
begin
  for routine in select p.oid::regprocedure as signature
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname=any(array[
      'open_today','replace_daily_task','add_extra_practice','record_activity','save_problem','import_problems',
      'set_problem_archive','delete_problem','save_personal_notes','schedule_revisit','complete_revisit',
      'save_tracker_settings','save_reflection','library_facets','find_problems','session_detail',
      'tracker_context','tracker_statistics','export_tracker_backup','restore_tracker_backup'
    ])
  loop
    execute format('revoke all on function %s from public, anon, authenticated',routine.signature);
    execute format('grant execute on function %s to authenticated',routine.signature);
  end loop;
end
$$;
