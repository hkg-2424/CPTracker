create table public.workbook_questions (
  slot integer primary key check (slot >= 0),
  title text not null,
  url text not null,
  canonical_url text not null unique,
  platform text,
  external_id text,
  difficulty text not null check (difficulty in ('Easy','Medium','Hard')),
  topics text[] not null,
  source text,
  notes text,
  archived boolean not null default false
);
create unique index workbook_platform_identity on public.workbook_questions(lower(platform),lower(external_id))
  where platform is not null and external_id is not null;
alter table public.workbook_questions enable row level security;
revoke all on public.workbook_questions from public, anon, authenticated;
grant select on public.workbook_questions to authenticated;
create policy workbook_read on public.workbook_questions for select to authenticated using (true);

create table public.workbook_accounts (
  user_id uuid primary key references auth.users on delete cascade,
  words integer[] not null,
  joined_at timestamptz not null default now()
);
alter table public.workbook_accounts enable row level security;
revoke all on public.workbook_accounts from public, anon, authenticated;
grant select on public.workbook_accounts to authenticated;
create policy own_workbook on public.workbook_accounts for select to authenticated using ((select auth.uid())=user_id);

alter table public.problems
  add column workbook_slot integer references public.workbook_questions(slot),
  alter column title drop not null,
  alter column url drop not null,
  alter column canonical_url drop not null,
  alter column difficulty drop not null,
  add constraint problem_metadata_or_reference check (
    (title is not null and url is not null and canonical_url is not null and difficulty is not null)
    or (workbook_slot is not null and title is null and url is null and canonical_url is null and difficulty is null)
  ),
  add constraint one_reference_per_workbook_slot unique (user_id,workbook_slot);

-- Keep locally edited entries and IDs used by existing assignments. References
-- materialize on first use so unopened questions need no row per account.
create view public.problem_catalog with (security_invoker=true) as
select p.id,p.user_id,coalesce(p.title,q.title) as title,coalesce(p.url,q.url) as url,
  coalesce(p.canonical_url,q.canonical_url) as canonical_url,
  case when p.title is null then q.platform else p.platform end as platform,
  case when p.title is null then q.external_id else p.external_id end as external_id,
  coalesce(p.difficulty,q.difficulty) as difficulty,
  case when p.title is null then q.topics else p.topics end as topics,
  case when p.title is null then q.source else p.source end as source,
  case when p.title is null then q.notes else p.notes end as notes,
  p.archived,p.manual_metadata,p.created_at,p.updated_at,p.workbook_slot
from public.problems p left join public.workbook_questions q on q.slot=p.workbook_slot
union all
select md5(a.user_id::text || ':workbook:' || q.slot::text)::uuid,a.user_id,q.title,q.url,q.canonical_url,
  q.platform,q.external_id,q.difficulty,q.topics,q.source,q.notes,q.archived,false,a.joined_at,a.joined_at,q.slot
from public.workbook_accounts a cross join public.workbook_questions q
where a.user_id=(select auth.uid()) and not exists (
  select 1 from public.problems p where p.user_id=a.user_id and (
    p.workbook_slot=q.slot or p.canonical_url=q.canonical_url
    or (lower(p.platform)=lower(q.platform) and lower(p.external_id)=lower(q.external_id))
  )
);
revoke all on public.problem_catalog from public, anon, authenticated;
grant select on public.problem_catalog to authenticated;

create or replace view public.problem_library with (security_invoker=true) as
select p.id,p.user_id,p.title,p.url,p.canonical_url,p.platform,p.external_id,p.difficulty,p.topics,p.source,p.notes,
  p.archived,p.manual_metadata,p.created_at,p.updated_at,
  case when p.workbook_slot is null or a.user_id is null then coalesce(g.status,'unsolved')
    when ((coalesce(a.words[1+p.workbook_slot/16],0) >> (2*(p.workbook_slot%16))) & 1)=1 then 'solved'
    when g.status='attempted' then 'attempted' else 'unsolved' end as status,
  case when p.workbook_slot is null or a.user_id is null
    or ((coalesce(a.words[1+p.workbook_slot/16],0) >> (2*(p.workbook_slot%16))) & 2)=2
    then g.revisit_date end as revisit_date,
  g.personal_notes,g.first_solved_at,g.last_solved_at,g.last_attempt_at,
  exists(select 1 from public.daily_tasks t where t.user_id=p.user_id and t.problem_id=p.id) as assigned,
  p.workbook_slot
from public.problem_catalog p
left join public.problem_progress g on g.problem_id=p.id and g.user_id=p.user_id
left join public.workbook_accounts a on a.user_id=p.user_id;

create view public.revisit_log with (security_invoker=true) as
select r.*, p.title as problem_title
from public.revisit_history r join public.problem_catalog p on p.id=r.problem_id and p.user_id=r.user_id;
revoke all on public.revisit_log from public, anon, authenticated;
grant select on public.revisit_log to authenticated;

create function tracker.materialize_workbook_question(p_owner uuid, p_problem uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if exists(select 1 from public.problems p where p.user_id=p_owner and p.id=p_problem) then return; end if;
  insert into public.problems (id,user_id,workbook_slot,archived,created_at,updated_at)
    select c.id,c.user_id,c.workbook_slot,c.archived,c.created_at,c.updated_at
    from public.problem_catalog c where c.user_id=p_owner and c.id=p_problem and c.workbook_slot is not null
    on conflict (id) do nothing;
end
$$;

create function tracker.write_workbook_bits(p_owner uuid, p_slot integer, p_bits integer) returns void
language plpgsql set search_path = '' as $$
declare word_position integer := 1+p_slot/16; shift_count integer := 2*(p_slot%16);
begin
  if p_slot is null then return; end if;
  update public.workbook_accounts a
    set words=case when cardinality(a.words)<word_position
      then a.words || array_fill(0,array[word_position-cardinality(a.words)]) else a.words end
  where a.user_id=p_owner and cardinality(a.words)<word_position;
  update public.workbook_accounts a
    set words[word_position]=(a.words[word_position] & ~(3 << shift_count)) | (p_bits << shift_count)
  where a.user_id=p_owner and ((a.words[word_position] >> shift_count) & 3) <> p_bits;
end
$$;

create function tracker.sync_workbook_progress() returns trigger
language plpgsql set search_path = '' as $$
declare slot integer;
begin
  select p.workbook_slot into slot from public.problems p where p.id=new.problem_id and p.user_id=new.user_id;
  perform tracker.write_workbook_bits(new.user_id,slot,(new.status='solved')::integer + 2*(new.revisit_date is not null)::integer);
  return new;
end
$$;

create trigger pack_workbook_progress after insert or update of status,revisit_date on public.problem_progress
for each row execute function tracker.sync_workbook_progress();

create function tracker.join_workbook(p_owner uuid) returns boolean
language plpgsql set search_path = '' as $$
begin
  insert into public.workbook_accounts(user_id,words)
    select p_owner,array_fill(0,array[coalesce(max(slot)/16+1,0)]) from public.workbook_questions
    on conflict (user_id) do nothing;
  return found;
end
$$;

create function public.use_shared_workbook() returns integer
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); entry record;
begin
  perform tracker.lock_account(owner);
  if tracker.join_workbook(owner) then
    update public.problems p set workbook_slot=q.slot
    from public.workbook_questions q
    where p.user_id=owner and p.canonical_url=q.canonical_url;

    update public.problems p set title=null,url=null,canonical_url=null,difficulty=null,
      platform=null,external_id=null,topics='{}',source=null,notes=null
    from public.workbook_questions q
    where p.user_id=owner and p.workbook_slot=q.slot and not p.manual_metadata
      and row(p.title,p.url,p.platform,p.external_id,p.difficulty,p.topics,p.source,p.notes)
        is not distinct from row(q.title,q.url,q.platform,q.external_id,q.difficulty,q.topics,q.source,q.notes);

    for entry in select p.workbook_slot,g.status,g.revisit_date from public.problems p
      join public.problem_progress g on g.problem_id=p.id and g.user_id=p.user_id
      where p.user_id=owner and p.workbook_slot is not null
    loop
      perform tracker.write_workbook_bits(owner,entry.workbook_slot,(entry.status='solved')::integer + 2*(entry.revisit_date is not null)::integer);
    end loop;
    perform public.open_today(true);
  end if;
  return (select count(*)::integer from public.workbook_questions);
end
$$;

create function public.shared_workbook_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('enabled',exists(
    select 1 from public.workbook_accounts where user_id=tracker.owner_id()
  ),'total',(select count(*) from public.workbook_questions))
$$;

revoke all on function public.use_shared_workbook(),public.shared_workbook_status() from public, anon, authenticated;
grant execute on function public.use_shared_workbook(),public.shared_workbook_status() to authenticated;

-- Route existing library and quota entry points through the shared catalog.
create function tracker.catalog_snapshot(p public.problem_catalog) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id',p.id,'title',p.title,'url',p.url,'difficulty',p.difficulty,
     'platform',p.platform,'external_id',p.external_id,'topics',p.topics)
$$;

create or replace function tracker.select_problems(owner uuid, session uuid, level text, amount integer)
returns setof uuid language sql stable set search_path = '' as $$
  select p.id
  from public.problem_library p
  left join lateral (
    select max(t.assigned_at) as last_assigned
    from public.daily_tasks t where t.user_id=owner and t.problem_id=p.id
  ) h on true
  where p.user_id=owner and p.difficulty=level and not p.archived
    and p.first_solved_at is null and p.status <> 'solved'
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

create or replace function tracker.assign_problem(owner uuid, session uuid, problem uuid, slot_number integer, previous uuid default null)
returns void language sql set search_path = '' as $$
  select tracker.materialize_workbook_question(owner,problem);
  insert into public.daily_tasks(user_id,session_id,problem_id,slot,difficulty,snapshot,replaces_task_id)
  select owner,session,p.id,slot_number,p.difficulty,tracker.catalog_snapshot(p),previous
  from public.problem_catalog p where p.user_id=owner and p.id=problem
$$;

create or replace function public.add_extra_practice(p_session uuid, p_problem uuid) returns void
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
  perform tracker.materialize_workbook_question(owner,p_problem);
  insert into public.extra_practice(user_id,session_id,problem_id,snapshot)
    select owner,p_session,p_problem,tracker.catalog_snapshot(p) from public.problem_catalog p where p.user_id=owner and p.id=p_problem
    on conflict (session_id,problem_id) do nothing;
end
$$;

create or replace function public.record_activity(p_problem uuid, p_status text, p_session uuid default null,
  p_task uuid default null, p_details jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); session public.daily_sessions; task public.daily_tasks;
  extra public.extra_practice; old_status text; activity_kind text := 'library'; day date; instant timestamptz := now();
begin
  perform tracker.lock_account(owner);
  perform tracker.materialize_workbook_question(owner,p_problem);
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

create or replace function tracker.write_problem(owner uuid, input jsonb, problem uuid default null)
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
  if exists (
    select 1 from public.problem_catalog p where p.user_id=owner and (problem is null or p.id<>problem)
      and (p.canonical_url=canonical or (lower(p.platform)=lower(platform_value) and lower(p.external_id)=lower(external_value)))
  ) then raise unique_violation using message='This problem already exists in your library.'; end if;
  if problem is null then
    insert into public.problems(user_id,title,url,canonical_url,platform,external_id,difficulty,topics,source,notes,archived)
    values(owner,title_value,url_value,canonical,platform_value,external_value,input->>'difficulty',topic_values,
      nullif(trim(input->>'source'),''),nullif(trim(input->>'notes'),''),coalesce((input->>'archived')::boolean,false))
    returning id into result;
  else
    perform tracker.materialize_workbook_question(owner,problem);
    update public.problems set title=title_value,url=url_value,canonical_url=canonical,platform=platform_value,
      external_id=external_value,difficulty=input->>'difficulty',topics=topic_values,source=nullif(trim(input->>'source'),''),
      notes=nullif(trim(input->>'notes'),''),manual_metadata=true,updated_at=now()
    where user_id=owner and id=problem returning id into result;
    if result is null then raise exception 'Problem not found.'; end if;
  end if;
  return result;
end
$$;

create or replace function public.import_problems(p_rows jsonb, p_policy text default 'merge') returns jsonb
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
      select array_agg(p.id) into hits from public.problem_catalog p
        where p.user_id=owner and (p.canonical_url=item->>'canonical_url'
          or (lower(p.platform)=lower(item->>'platform') and lower(p.external_id)=lower(item->>'external_id')));
      if cardinality(hits)>1 then raise exception 'The URL and platform ID match different problems.'; end if;
      if hits is null then
        perform tracker.write_problem(owner,item);
        added := added+1;
      else
        select * into existing from public.problems where id=hits[1];
        if not found or p_policy='add_only' or existing.manual_metadata or existing.workbook_slot is not null then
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

create or replace function public.delete_problem(p_problem uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id();
begin
  perform tracker.lock_account(owner);
  if exists(select 1 from public.problem_catalog p where p.id=p_problem and p.user_id=owner and p.workbook_slot is not null)
    then raise exception 'Archive a shared workbook question to hide it from your library.'; end if;
  if exists(select 1 from public.problem_progress where user_id=owner and problem_id=p_problem) then
    raise exception 'This problem has progress, notes, or a revisit. Archive it to keep its history.';
  end if;
  delete from public.problems where user_id=owner and id=p_problem;
  if not found then raise exception 'Problem not found.'; end if;
exception when foreign_key_violation then
  raise exception 'This problem has assignment or practice history. Archive it to keep its history.';
end
$$;

create or replace function public.library_facets() returns jsonb language sql stable security definer set search_path = '' as $$
  with own as (select * from public.problem_catalog where user_id=tracker.owner_id())
  select jsonb_build_object(
    'platforms',coalesce((select jsonb_agg(x order by x) from (select distinct platform as x from own where platform is not null) p),'[]'),
    'topics',coalesce((select jsonb_agg(x order by x) from (select min(topic) as x from own cross join unnest(topics) topic group by lower(topic)) t),'[]')
  )
$$;

create or replace function public.set_problem_archive(p_problem uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id();
begin
  perform tracker.lock_account(owner);
  perform tracker.materialize_workbook_question(owner,p_problem);
  update public.problems set archived=p_archived,updated_at=now() where user_id=owner and id=p_problem;
  if not found then raise exception 'Problem not found.'; end if;
end
$$;

create or replace function public.save_personal_notes(p_problem uuid, p_notes text) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id();
begin
  perform tracker.lock_account(owner);
  perform tracker.materialize_workbook_question(owner,p_problem);
  if not exists(select 1 from public.problems where id=p_problem and user_id=owner) then raise exception 'Problem not found.'; end if;
  insert into public.problem_progress (user_id,problem_id,personal_notes)
    values(owner,p_problem,nullif(trim(p_notes),''))
    on conflict(problem_id) do update set personal_notes=excluded.personal_notes
    where public.problem_progress.user_id=owner;
exception when foreign_key_violation then raise exception 'Problem not found.';
end
$$;

create or replace function public.schedule_revisit(p_problem uuid, p_date date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id();
begin
  perform tracker.lock_account(owner);
  perform tracker.materialize_workbook_question(owner,p_problem);
  if not exists(select 1 from public.problems where id=p_problem and user_id=owner) then raise exception 'Problem not found.'; end if;
  if p_date < tracker.local_day(owner) then raise exception 'Choose today or a future revisit date.'; end if;
  insert into public.problem_progress(user_id,problem_id,revisit_date) values(owner,p_problem,p_date)
    on conflict(problem_id) do update set revisit_date=excluded.revisit_date
    where public.problem_progress.user_id=owner;
exception when foreign_key_violation then raise exception 'Problem not found.';
end
$$;

create or replace function public.export_tracker_backup() returns jsonb
language sql stable security definer set search_path = '' as $$
  select tracker.export_tracker_backup() || jsonb_build_object('topic_practice_progress',coalesce((
    select jsonb_agg(to_jsonb(p) - 'user_id' order by p.track_slug,p.question_key)
    from public.topic_practice_progress p where p.user_id=tracker.owner_id()
  ),'[]'), 'shared_workbook',exists(select 1 from public.workbook_accounts where user_id=tracker.owner_id()))
$$;

create or replace function public.restore_tracker_backup(p_backup jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); topic_rows jsonb := coalesce(p_backup->'topic_practice_progress','[]');
begin
  perform tracker.lock_account(owner);
  if exists(select 1 from public.topic_practice_progress where user_id=owner) then
    raise exception 'Restore into an empty tracker account to protect existing history.';
  end if;
  if jsonb_typeof(topic_rows) is distinct from 'array' then raise exception 'Invalid topic practice backup section.'; end if;
  delete from public.workbook_accounts where user_id=owner;
  if p_backup->'shared_workbook'='true'::jsonb then perform tracker.join_workbook(owner); end if;
  perform tracker.restore_tracker_backup(p_backup);
  insert into public.topic_practice_progress(user_id,track_slug,question_key,status,updated_at)
    select owner,p.track_slug,p.question_key,p.status,p.updated_at
    from jsonb_to_recordset(topic_rows) p(track_slug text,question_key text,status text,updated_at timestamptz);
  if exists (
    select 1 from public.topic_practice_progress p join tracker.topic_questions q using(track_slug,question_key)
    where p.user_id=owner and q.is_final and not tracker.topic_final_unlocked(owner,p.track_slug)
  ) then raise exception 'The topic practice backup contains a locked final challenge.'; end if;
end
$$;
