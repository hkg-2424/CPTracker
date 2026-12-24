create table tracker.topic_tracks (
  slug text primary key,
  title text not null,
  description text not null
);

create table tracker.topic_sections (
  track_slug text not null references tracker.topic_tracks(slug),
  position smallint not null check (position > 0),
  title text not null,
  goal text not null,
  primary key (track_slug, position)
);

create table tracker.topic_questions (
  track_slug text not null,
  question_key text not null,
  section_position smallint not null,
  position smallint not null check (position > 0),
  title text not null,
  url text not null check (url like 'https://%'),
  platform text not null,
  source text not null,
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard')),
  is_final boolean not null default false,
  primary key (track_slug, question_key),
  unique (track_slug, url),
  unique (track_slug, section_position, position),
  foreign key (track_slug, section_position) references tracker.topic_sections(track_slug, position)
);

create unique index one_final_question_per_track on tracker.topic_questions(track_slug) where is_final;

create table public.topic_practice_progress (
  user_id uuid not null references auth.users on delete cascade,
  track_slug text not null,
  question_key text not null,
  status text not null check (status in ('attempted','solved')),
  updated_at timestamptz not null default now(),
  primary key (user_id, track_slug, question_key),
  foreign key (track_slug, question_key) references tracker.topic_questions(track_slug, question_key)
);

alter table public.topic_practice_progress enable row level security;
revoke all on public.topic_practice_progress from public, anon, authenticated;
grant select on public.topic_practice_progress to authenticated;
create policy owner_read on public.topic_practice_progress for select to authenticated using ((select auth.uid()) = user_id);

insert into tracker.topic_tracks values
  ('binary-search', 'Binary Search', 'Practice exact lookup, sorted boundaries, and searching for a feasible answer.');

insert into tracker.topic_sections values
  ('binary-search',1,'Foundations','Set your bounds, maintain the search interval, and handle edge cases.'),
  ('binary-search',2,'Lower and upper bounds','Find the first or last valid position among repeated or ordered values.'),
  ('binary-search',3,'Search on the answer','Write a feasibility check and use it to find the smallest or largest valid answer.'),
  ('binary-search',4,'Mixed applications','Combine a search with sorting, greedy checks, or a heap.'),
  ('binary-search',5,'Final challenge','Choose an approach independently.');

-- Workbook rows supply direct LeetCode and Codeforces links. The catalog also
-- references the CSES Problem Set and the USACO Guide Silver Binary Search list.
insert into tracker.topic_questions values
  ('binary-search','lc-704',1,1,'Binary Search','https://leetcode.com/problems/binary-search/','LeetCode','Master workbook','Easy',false),
  ('binary-search','lc-35',1,2,'Search Insert Position','https://leetcode.com/problems/search-insert-position/','LeetCode','Master workbook','Easy',false),
  ('binary-search','lc-367',1,3,'Valid Perfect Square','https://leetcode.com/problems/valid-perfect-square/','LeetCode','Master workbook','Easy',false),
  ('binary-search','lc-153',1,4,'Find Minimum in Rotated Sorted Array','https://leetcode.com/problems/find-minimum-in-rotated-sorted-array/','LeetCode','Master workbook','Medium',false),
  ('binary-search','cf-706b',2,1,'Interesting Drink','https://codeforces.com/problemset/problem/706/B','Codeforces','Master workbook','Easy',false),
  ('binary-search','cf-600b',2,2,'Queries About Less or Equal Elements','https://codeforces.com/problemset/problem/600/B','Codeforces','Master workbook','Medium',false),
  ('binary-search','lc-34',2,3,'Find First and Last Position of Element in Sorted Array','https://leetcode.com/problems/find-first-and-last-position-of-element-in-sorted-array/','LeetCode','Master workbook','Medium',false),
  ('binary-search','cses-1091',2,4,'Concert Tickets','https://cses.fi/problemset/task/1091/','CSES','CSES Problem Set','Medium',false),
  ('binary-search','cses-1620',3,1,'Factory Machines','https://cses.fi/problemset/task/1620/','CSES','CSES Problem Set','Medium',false),
  ('binary-search','lc-1011',3,2,'Capacity to Ship Packages Within D Days','https://leetcode.com/problems/capacity-to-ship-packages-within-d-days/','LeetCode','Master workbook','Medium',false),
  ('binary-search','usaco-858',3,3,'Convention','https://usaco.org/index.php?page=viewproblem2&cpid=858','USACO','USACO Guide','Medium',false),
  ('binary-search','usaco-594',3,4,'Angry Cows (Silver)','https://usaco.org/index.php?page=viewproblem2&cpid=594','USACO','USACO Guide','Medium',false),
  ('binary-search','lc-1552',3,5,'Magnetic Force Between Two Balls','https://leetcode.com/problems/magnetic-force-between-two-balls/','LeetCode','Master workbook','Medium',false),
  ('binary-search','cses-1085',4,1,'Array Division','https://cses.fi/problemset/task/1085/','CSES','CSES Problem Set','Medium',false),
  ('binary-search','usaco-690',4,2,'Cow Dance Show','https://usaco.org/index.php?page=viewproblem2&cpid=690','USACO','USACO Guide','Medium',false),
  ('binary-search','usaco-1038',4,3,'Social Distancing','https://usaco.org/index.php?page=viewproblem2&cpid=1038','USACO','USACO Guide','Hard',false),
  ('binary-search','cf-1840d',4,4,'Wooden Toy Festival','https://codeforces.com/problemset/problem/1840/D','Codeforces','Master workbook','Medium',false),
  ('binary-search','final-1',5,1,'Multiplication Table','https://cses.fi/problemset/task/2422/','CSES','CSES Problem Set','Hard',true);

create function tracker.topic_final_unlocked(p_owner uuid, p_track text) returns boolean
language sql stable set search_path = '' as $$
  select not exists (
    select 1 from tracker.topic_questions q
    where q.track_slug=p_track and not q.is_final and not exists (
      select 1 from public.topic_practice_progress p
      where p.user_id=p_owner and p.track_slug=q.track_slug and p.question_key=q.question_key and p.status='solved'
    )
  )
$$;

create function public.get_topic_track(p_track text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); result jsonb;
begin
  with questions as (
    select q.*,coalesce(p.status,'unsolved') as status,
      q.is_final and not tracker.topic_final_unlocked(owner,p_track) as locked
    from tracker.topic_questions q
    left join public.topic_practice_progress p on p.user_id=owner and p.track_slug=q.track_slug and p.question_key=q.question_key
    where q.track_slug=p_track
  ), counts as (
    select count(*) as total,count(*) filter(where status='solved') as solved from questions
  )
  select jsonb_build_object('slug',t.slug,'title',t.title,'description',t.description,'total',counts.total,'solved',counts.solved,
    'sections',coalesce((
      select jsonb_agg(jsonb_build_object('position',s.position,'title',s.title,'goal',s.goal,'questions',coalesce((
        select jsonb_agg(jsonb_build_object('key',q.question_key,'status',q.status,'is_final',q.is_final,'locked',q.locked)
          || case when q.locked then '{}'::jsonb
            else jsonb_build_object('title',q.title,'url',q.url,'platform',q.platform,'source',q.source,'difficulty',q.difficulty) end
          order by q.position)
        from questions q where q.section_position=s.position
      ),'[]')) order by s.position)
      from tracker.topic_sections s where s.track_slug=t.slug
    ),'[]')) into result
    from tracker.topic_tracks t cross join counts where t.slug=p_track;
  if result is null then raise exception 'Topic track not found.'; end if;
  return result;
end
$$;

create function public.record_topic_practice(p_track text, p_question text, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); final_question boolean;
begin
  perform tracker.lock_account(owner);
  if p_status is null or p_status not in ('attempted','solved') then raise exception 'Invalid practice status.'; end if;
  select is_final into final_question from tracker.topic_questions where track_slug=p_track and question_key=p_question;
  if not found then raise exception 'Topic question not found.'; end if;
  if final_question and not tracker.topic_final_unlocked(owner,p_track) then
    raise exception 'Solve the practice questions to unlock the final challenge.';
  end if;
  insert into public.topic_practice_progress as progress(user_id,track_slug,question_key,status)
    values(owner,p_track,p_question,p_status)
    on conflict (user_id,track_slug,question_key) do update set status=excluded.status,updated_at=now()
    where progress.status='attempted' and excluded.status='solved';
end
$$;

-- Backups from before Topic Practice omit the new, optional progress array.
alter function public.export_tracker_backup() set schema tracker;
alter function public.restore_tracker_backup(jsonb) set schema tracker;
revoke all on function tracker.export_tracker_backup(), tracker.restore_tracker_backup(jsonb) from public, anon, authenticated;

create function public.export_tracker_backup() returns jsonb
language sql stable security definer set search_path = '' as $$
  select tracker.export_tracker_backup() || jsonb_build_object('topic_practice_progress',coalesce((
    select jsonb_agg(to_jsonb(p) - 'user_id' order by p.track_slug,p.question_key)
    from public.topic_practice_progress p where p.user_id=tracker.owner_id()
  ),'[]'))
$$;

create function public.restore_tracker_backup(p_backup jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); topic_rows jsonb := coalesce(p_backup->'topic_practice_progress','[]');
begin
  perform tracker.lock_account(owner);
  if exists(select 1 from public.topic_practice_progress where user_id=owner) then
    raise exception 'Restore into an empty tracker account to protect existing history.';
  end if;
  if jsonb_typeof(topic_rows) is distinct from 'array' then raise exception 'Invalid topic practice backup section.'; end if;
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

revoke all on function public.get_topic_track(text), public.record_topic_practice(text,text,text),
  public.export_tracker_backup(), public.restore_tracker_backup(jsonb) from public, anon, authenticated;
grant execute on function public.get_topic_track(text), public.record_topic_practice(text,text,text),
  public.export_tracker_backup(), public.restore_tracker_backup(jsonb) to authenticated;
