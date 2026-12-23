create function tracker.write_problem(owner uuid, input jsonb, problem uuid default null)
returns uuid language plpgsql set search_path = '' as $$
declare
  title_value text := nullif(trim(input->>'title'),'');
  url_value text := nullif(trim(input->>'url'),'');
  canonical text := nullif(trim(input->>'canonical_url'),'');
  platform_value text := nullif(trim(input->>'platform'),'');
  external_value text := nullif(trim(input->>'external_id'),'');
  topic_values text[];
  result uuid;
begin
  if title_value is null or url_value is null or canonical is null then raise exception 'Title and an HTTP(S) URL are required.'; end if;
  if url_value ~* '^https?://[^/]*@' or canonical ~* '^https?://[^/]*@' then
    raise exception 'Problem URLs cannot contain credentials.';
  end if;
  select coalesce(array_agg(topic order by first_index),'{}') into topic_values
  from (select min(trim(value)) as topic,min(n) as first_index
    from jsonb_array_elements_text(coalesce(input->'topics','[]')) with ordinality a(value,n)
    where length(trim(value)) between 1 and 100 group by lower(trim(value))) t;
  if problem is null then
    insert into public.problems(user_id,title,url,canonical_url,platform,external_id,difficulty,topics,source,notes,archived)
    values(owner,title_value,url_value,canonical,platform_value,external_value,input->>'difficulty',topic_values,
      nullif(trim(input->>'source'),''),nullif(trim(input->>'notes'),''),coalesce((input->>'archived')::boolean,false))
    returning id into result;
  else
    update public.problems set title=title_value,url=url_value,canonical_url=canonical,platform=platform_value,
      external_id=external_value,difficulty=input->>'difficulty',topics=topic_values,source=nullif(trim(input->>'source'),''),
      notes=nullif(trim(input->>'notes'),''),manual_metadata=true,updated_at=now()
    where user_id=owner and id=problem returning id into result;
    if result is null then raise exception 'Problem not found.'; end if;
  end if;
  return result;
end
$$;

create function public.save_problem(p_input jsonb, p_problem uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id();
begin
  perform tracker.lock_account(owner);
  return tracker.write_problem(owner,p_input,p_problem);
exception when unique_violation then
  raise exception 'This problem already exists in your library.';
end
$$;

create function public.import_problems(p_rows jsonb, p_policy text default 'merge') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); item jsonb; hits uuid[]; existing public.problems; updated public.problems;
  added integer := 0; changed integer := 0; skipped integer := 0; rejected jsonb := '[]';
begin
  perform tracker.lock_account(owner);
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>500 then
    raise exception 'Import up to 500 rows per request.';
  end if;
  if p_policy not in ('merge','add_only') or p_policy is null then raise exception 'Invalid import policy.'; end if;
  for item in select * from jsonb_array_elements(p_rows) loop
    begin
      select array_agg(p.id) into hits from public.problems p
        where p.user_id=owner and (p.canonical_url=item->>'canonical_url'
          or (lower(p.platform)=lower(item->>'platform') and lower(p.external_id)=lower(item->>'external_id')));
      if cardinality(hits)>1 then raise exception 'The URL and platform ID match different problems.'; end if;
      if hits is null then
        perform tracker.write_problem(owner,item);
        added := added+1;
      else
        select * into existing from public.problems where id=hits[1];
        if p_policy='add_only' or existing.manual_metadata then
          skipped := skipped+1;
        else
          updated := existing;
          updated.title := coalesce(nullif(trim(item->>'title'),''),existing.title);
          updated.url := coalesce(nullif(trim(item->>'url'),''),existing.url);
          updated.canonical_url := coalesce(nullif(trim(item->>'canonical_url'),''),existing.canonical_url);
          updated.difficulty := coalesce(item->>'difficulty',existing.difficulty);
          updated.platform := coalesce(nullif(trim(item->>'platform'),''),existing.platform);
          updated.external_id := coalesce(nullif(trim(item->>'external_id'),''),existing.external_id);
          updated.source := coalesce(nullif(trim(item->>'source'),''),existing.source);
          updated.notes := coalesce(nullif(trim(item->>'notes'),''),existing.notes);
          select coalesce(array_agg(topic order by first_index),'{}') into updated.topics
          from (select min(trim(value)) as topic,min(n) as first_index
            from unnest(existing.topics || array(select jsonb_array_elements_text(coalesce(item->'topics','[]'))))
              with ordinality a(value,n)
            where length(trim(value)) between 1 and 100 group by lower(trim(value)) order by min(n) limit 40) t;
          if updated is distinct from existing then
            if updated.url ~* '^https?://[^/]*@' or updated.canonical_url ~* '^https?://[^/]*@' then
              raise exception 'Problem URLs cannot contain credentials.';
            end if;
            update public.problems set title=updated.title,url=updated.url,canonical_url=updated.canonical_url,
              difficulty=updated.difficulty,platform=updated.platform,external_id=updated.external_id,
              source=updated.source,notes=updated.notes,topics=updated.topics,updated_at=now()
            where id=existing.id;
            changed := changed+1;
          else
            skipped := skipped+1;
          end if;
        end if;
      end if;
    exception when data_exception or integrity_constraint_violation or raise_exception then
      rejected := rejected || jsonb_build_array(jsonb_build_object('row',item->>'row','message',sqlerrm));
    end;
  end loop;
  return jsonb_build_object('added',added,'updated',changed,'skipped',skipped,'rejected',rejected);
end
$$;

create function public.set_problem_archive(p_problem uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id();
begin
  perform tracker.lock_account(owner);
  update public.problems set archived=p_archived,updated_at=now() where user_id=owner and id=p_problem;
  if not found then raise exception 'Problem not found.'; end if;
end
$$;

create function public.delete_problem(p_problem uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id();
begin
  perform tracker.lock_account(owner);
  if exists(select 1 from public.problem_progress where user_id=owner and problem_id=p_problem) then
    raise exception 'This problem has progress, notes, or a revisit. Archive it to keep its history.';
  end if;
  delete from public.problems where user_id=owner and id=p_problem;
  if not found then raise exception 'Problem not found.'; end if;
exception when foreign_key_violation then
  raise exception 'This problem has assignment or practice history. Archive it to keep its history.';
end
$$;

create function public.save_personal_notes(p_problem uuid, p_notes text) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id();
begin
  perform tracker.lock_account(owner);
  if not exists(select 1 from public.problems where id=p_problem and user_id=owner) then raise exception 'Problem not found.'; end if;
  insert into public.problem_progress (user_id,problem_id,personal_notes)
    values(owner,p_problem,nullif(trim(p_notes),''))
    on conflict(problem_id) do update set personal_notes=excluded.personal_notes
    where public.problem_progress.user_id=owner;
exception when foreign_key_violation then raise exception 'Problem not found.';
end
$$;

create function public.schedule_revisit(p_problem uuid, p_date date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id();
begin
  perform tracker.lock_account(owner);
  if not exists(select 1 from public.problems where id=p_problem and user_id=owner) then raise exception 'Problem not found.'; end if;
  if p_date < tracker.local_day(owner) then raise exception 'Choose today or a future revisit date.'; end if;
  insert into public.problem_progress(user_id,problem_id,revisit_date) values(owner,p_problem,p_date)
    on conflict(problem_id) do update set revisit_date=excluded.revisit_date
    where public.problem_progress.user_id=owner;
exception when foreign_key_violation then raise exception 'Problem not found.';
end
$$;

create function public.complete_revisit(p_problem uuid, p_scheduled date, p_details jsonb default '{}', p_next date default null)
returns void language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); scheduled date; day date;
begin
  perform tracker.lock_account(owner);
  day := tracker.local_day(owner);
  select revisit_date into scheduled from public.problem_progress where user_id=owner and problem_id=p_problem;
  if scheduled is null or scheduled is distinct from p_scheduled then raise exception 'This revisit has already changed. Refresh and try again.'; end if;
  if p_next <= day then raise exception 'Choose a future date for the next revisit.'; end if;
  insert into public.revisit_history(user_id,problem_id,scheduled_date,local_date,independent,remembered,forgotten,observations,next_date)
    values(owner,p_problem,scheduled,day,(p_details->>'independent')::boolean,(p_details->>'remembered')::boolean,
      p_details->>'forgotten',p_details->>'observations',p_next);
  update public.problem_progress set revisit_date=p_next where user_id=owner and problem_id=p_problem;
end
$$;

create function public.save_tracker_settings(p_timezone text, p_theme text) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id();
begin
  perform tracker.lock_account(owner);
  if not exists(select 1 from pg_timezone_names where name=p_timezone)
    then raise exception 'Choose a valid IANA timezone, such as Asia/Kolkata.'; end if;
  insert into public.tracker_settings(user_id,timezone,theme) values(owner,p_timezone,p_theme)
    on conflict (user_id) do update set timezone=excluded.timezone,theme=excluded.theme;
end
$$;

create function public.save_reflection(p_session uuid, p_reflection text) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id();
begin
  perform tracker.lock_account(owner);
  perform tracker.require_today(owner,p_session);
  update public.daily_sessions set reflection=nullif(trim(p_reflection),'') where user_id=owner and id=p_session;
end
$$;

create function tracker.backlog(owner uuid, day date)
returns table(problem_id uuid, reasons text[], assigned_date date, assigned_dates date[])
language sql stable set search_path = '' as $$
  with events as (
    select t.problem_id,case when t.status='deferred' then 'Deferred' else 'Unfinished' end as reason,s.local_date
    from public.daily_tasks t join public.daily_sessions s on s.id=t.session_id
    where t.user_id=owner and (t.status='deferred' or (t.status in ('pending','attempted') and s.local_date<day))
    union all
    select e.problem_id,'Unfinished',s.local_date from public.extra_practice e
      join public.daily_sessions s on s.id=e.session_id
    where e.user_id=owner and e.status<>'solved' and s.local_date<day
    union all
    select g.problem_id,'Attempted',null from public.problem_progress g where g.user_id=owner and g.status='attempted'
    union all
    select t.problem_id,'Attempted',s.local_date from public.daily_tasks t join public.daily_sessions s on s.id=t.session_id
    where t.user_id=owner and t.status='attempted'
  )
  select events.problem_id,array_agg(distinct reason order by reason),max(local_date),
    coalesce(array_agg(distinct local_date) filter (where local_date is not null),'{}')
  from events group by events.problem_id
$$;

create function public.library_facets() returns jsonb language sql stable security definer set search_path = '' as $$
  with own as (select * from public.problems where user_id=tracker.owner_id())
  select jsonb_build_object(
    'platforms',coalesce((select jsonb_agg(x order by x) from (select distinct platform as x from own where platform is not null) p),'[]'),
    'topics',coalesce((select jsonb_agg(x order by x) from (select min(topic) as x from own cross join unnest(topics) topic group by lower(topic)) t),'[]')
  )
$$;

create function public.find_problems(p_filter jsonb default '{}', p_page integer default 0, p_mode text default 'library')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); day date := tracker.local_day(owner); session uuid;
  needle text := lower(trim(coalesce(p_filter->>'search',''))); answer jsonb;
begin
  if p_mode not in ('library','backlog','extra','revisit') then raise exception 'Unknown library view.'; end if;
  if p_mode='extra' then select id into session from public.daily_sessions where user_id=owner and local_date=day; end if;
  with matching as (
    select p.*,coalesce(b.reasons,'{}') as reasons,b.assigned_date
    from public.problem_library p
    left join tracker.backlog(owner,day) b on b.problem_id=p.id
    where p.user_id=owner
      and (needle='' or strpos(lower(p.title),needle)>0 or strpos(lower(coalesce(p.external_id,'')),needle)>0)
      and (coalesce(p_filter->>'difficulty','')='' or p.difficulty=p_filter->>'difficulty')
      and (coalesce(p_filter->>'platform','')='' or p.platform=p_filter->>'platform')
      and (coalesce(p_filter->>'topic','')='' or exists(select 1 from unnest(p.topics) topic where lower(topic)=lower(p_filter->>'topic')))
      and (coalesce(p_filter->>'status','')='' or p.status=p_filter->>'status')
      and (coalesce(p_filter->>'reason','')='' or p_filter->>'reason'=any(b.reasons))
      and (coalesce(p_filter->>'assigned_date','')='' or (p_filter->>'assigned_date')::date=any(b.assigned_dates))
      and case coalesce(p_filter->>'practice','')
        when 'deferred' then 'Deferred'=any(b.reasons)
        when 'attempted' then p.last_attempt_at is not null
        when 'unassigned' then not p.assigned
        when 'revisit' then p.revisit_date is not null
        else true end
      and case coalesce(p_filter->>'due','')
        when 'overdue' then p.revisit_date<day when 'today' then p.revisit_date=day when 'upcoming' then p.revisit_date>day else true end
      and case p_mode
        when 'backlog' then not p.archived and p.status<>'solved' and b.problem_id is not null
        when 'revisit' then p.revisit_date is not null
        when 'extra' then not p.archived and (p.status<>'solved' or p.revisit_date is not null)
          and not exists(select 1 from public.daily_tasks t where t.session_id=session and t.problem_id=p.id and t.status<>'deferred')
          and not exists(select 1 from public.extra_practice e where e.session_id=session and e.problem_id=p.id)
        else case coalesce(p_filter->>'archive','') when 'archived' then p.archived when 'all' then true else not p.archived end
      end
  ), ordered as (
    select matching.*,row_number() over(order by
      case when p_mode='revisit' then revisit_date end,
      case when p_mode='backlog' then assigned_date end desc nulls last,
      case when p_mode='extra' then cardinality(reasons) end desc nulls last,
      case when p_filter->>'sort'='recent' then created_at end desc,
      case when p_filter->>'sort'='solved' then last_solved_at end desc nulls last,
      case when p_filter->>'sort'='difficulty' then array_position(array['Easy','Medium','Hard'],difficulty) end,
      lower(title),id) as position from matching
  ), page as (select * from ordered order by position limit 20 offset greatest(0,least(100000,p_page))*20)
  select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(page) - 'position' order by position) from page),'[]'),
    'total',(select count(*) from matching)) into answer;
  return answer;
end
$$;

create function public.session_detail(p_session uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); session public.daily_results;
begin
  select * into session from public.daily_results where user_id=owner and id=p_session;
  if not found then raise exception 'Session not found.'; end if;
  return jsonb_build_object('session',to_jsonb(session),
    'tasks',coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object('problem',to_jsonb(p))
      order by t.slot,t.assigned_at,t.id) from public.daily_tasks t join public.problem_library p on p.id=t.problem_id
      where t.session_id=session.id),'[]'),
    'extras',coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object('problem',to_jsonb(p))
      order by e.added_at,e.id) from public.extra_practice e join public.problem_library p on p.id=e.problem_id
      where e.session_id=session.id),'[]'),
    'minutes',coalesce((select sum(a.minutes) from public.problem_attempts a where a.user_id=owner and a.local_date=session.local_date),0),
    'available',case when session.local_date=tracker.local_day(owner) and session.required>(
      select count(*) from public.daily_tasks t where t.session_id=session.id and t.status<>'deferred'
    ) then
      (select jsonb_object_agg(level,amount) from (
        select levels.level,(select count(*) from tracker.select_problems(owner,session.id,levels.level,
          greatest(0,levels.maximum - (select count(*)::integer from public.daily_tasks t
            where t.session_id=session.id and t.difficulty=levels.level and t.status<>'deferred'))
        )) as amount
        from (values ('Easy',1),('Medium',case when session.hard_replaced then 6 else 3 end),('Hard',1)) levels(level,maximum)
      ) inventory) else '{}'::jsonb end,
    'backlog_count',(select count(*) from tracker.backlog(owner,tracker.local_day(owner)) b
      join public.problem_library p on p.id=b.problem_id where not p.archived and p.status<>'solved'),
    'due_count',(select count(*) from public.problem_progress g where g.user_id=owner and g.revisit_date<=tracker.local_day(owner))
  );
end
$$;
