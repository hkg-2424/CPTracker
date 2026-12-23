import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { asUser, call, otherOwner, postgres, problem, seed } from './database';
import type { SessionDetail, Statistics, Task } from '../src/lib/types';

let db: Awaited<ReturnType<typeof postgres>>;
const detail = (session: string) => call<SessionDetail>(db, 'session_detail', session);
const solve = (session: string, task: Task) => call(db, 'record_activity', task.problem.id, 'solved', session, task.id);

before(async () => { db = await postgres(); });
after(async () => { await db?.close(); });

test('shortages preserve existing slots and refresh is stable', async () => {
  await asUser(db);
  await db.exec("set tracker.test_date = '2026-01-01'");
  await seed(db, { Easy: 1, Medium: 2, Hard: 1 });
  const sessions = await Promise.all([call<string>(db, 'open_today'), call<string>(db, 'open_today')]);
  assert.equal(sessions[0], sessions[1]);
  const initial = await detail(sessions[0]);
  assert.equal(initial.session.required, 5);
  assert.equal(initial.tasks.length, 4);
  const hard = initial.tasks.find(task => task.slot === 5)!;
  await assert.rejects(call(db, 'replace_daily_task', sessions[0], hard.id, true), /3 unused Medium/);
  assert.deepEqual(await detail(sessions[0]), initial);
  await call(db, 'save_problem', JSON.stringify(problem('Medium 3', 'Medium')));
  assert.equal((await detail(await call(db, 'open_today'))).tasks.length, 4);
  const filled = await detail(await call(db, 'open_today', true));
  assert.equal(filled.tasks.length, 5);
  assert.deepEqual(filled.tasks.map(task => task.snapshot.difficulty), ['Easy', 'Medium', 'Medium', 'Medium', 'Hard']);
  assert.equal(new Set(filled.tasks.map(task => task.problem.id)).size, 5);
  assert.ok(initial.tasks.every(task => filled.tasks.some(current => current.id === task.id)));
  await assert.rejects(call(db, 'add_extra_practice', sessions[0], hard.problem.id), /unlock Extra Practice/);
  for (const task of filled.tasks.filter(task => task.slot !== 5)) await solve(sessions[0], task);
  assert.equal((await detail(sessions[0])).session.solved, 4);
  assert.equal((await detail(sessions[0])).session.completed_at, null);
  await solve(sessions[0], hard);
  assert.ok((await detail(sessions[0])).session.completed_at);
  await assert.rejects(call(db, 'replace_daily_task', sessions[0], hard.id, true), /already changed/);
});

test('Medium replacements stay in their slots; Hard exchange requires seven solves; extras preserve history', async () => {
  await asUser(db);
  await db.exec("set tracker.test_date = '2026-01-02'");
  await seed(db);
  const session = await call<string>(db, 'open_today');
  const original = await detail(session);
  assert.equal(original.tasks.length, 5);
  assert.ok(original.tasks.every(task => !task.problem.first_solved_at));
  const medium = original.tasks.find(task => task.slot === 2)!;
  const medium2 = original.tasks.find(task => task.slot === 3)!;
  const hard = original.tasks.find(task => task.slot === 5)!;
  const results = await Promise.allSettled([
    call(db, 'replace_daily_task', session, medium.id, false),
    call(db, 'replace_daily_task', session, medium.id, false),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const replacement = (await detail(session)).tasks.find(task => task.replaces_task_id === medium.id)!;
  await call(db, 'replace_daily_task', session, replacement.id, false);
  await call(db, 'replace_daily_task', session, medium2.id, false);
  assert.equal((await detail(session)).session.required, 5);
  await assert.rejects(solve(session, medium), /replaced/);
  await call(db, 'replace_daily_task', session, hard.id, true);
  await assert.rejects(call(db, 'replace_daily_task', session, hard.id, true), /already changed/);
  const changed = await detail(session);
  const active = changed.tasks.filter(task => task.status !== 'deferred');
  assert.equal(changed.session.required, 7);
  assert.deepEqual(active.map(task => task.slot), [1, 2, 3, 4, 6, 7, 8]);
  assert.equal(changed.tasks.filter(task => task.replaces_task_id === hard.id).length, 3);
  assert.equal(changed.tasks.find(task => task.id === hard.id)?.status, 'deferred');
  assert.equal(changed.tasks.find(task => task.id === medium.id)?.problem.status, 'unsolved');
  assert.equal(new Set(changed.tasks.map(task => task.problem.id)).size, changed.tasks.length);
  assert.ok(changed.backlog_count >= 4);
  // A library solve updates global progress but cannot satisfy the assigned slot.
  await call(db, 'record_activity', active[6].problem.id, 'solved');
  for (const task of active.slice(0, 6)) await solve(session, task);
  assert.equal((await detail(session)).session.solved, 6);
  assert.equal((await detail(session)).session.completed_at, null);
  await assert.rejects(call(db, 'add_extra_practice', session, medium.problem.id), /unlock/);
  await solve(session, active[6]);
  const completed = await detail(session);
  assert.ok(completed.session.completed_at);
  await call(db, 'add_extra_practice', session, medium.problem.id);
  await call(db, 'record_activity', medium.problem.id, 'solved', session, null);
  const after = await detail(session);
  assert.equal(after.session.solved, 7);
  assert.equal(after.session.extra_solved, 1);
  assert.equal(after.session.completed_at, completed.session.completed_at);
  const deferred = after.tasks.find(task => task.id === medium.id)!;
  assert.equal(deferred.status, 'deferred');
  assert.equal(deferred.problem.status, 'solved');
  assert.equal(after.backlog_count, completed.backlog_count - 1);
  assert.equal((await call<Statistics>(db, 'tracker_statistics')).streak.current, 2);
});

test('new local day retains incomplete work, login reloads progress, and RLS isolates owners', async () => {
  await asUser(db);
  await db.exec("set tracker.test_date = '2026-01-04'");
  const previous = await call<string>(db, 'open_today');
  const initial = await detail(previous);
  await solve(previous, initial.tasks[0]);
  await db.exec('reset role; set request.jwt.claim.sub = \'\'; set role anon;');
  await assert.rejects(call(db, 'open_today'), /permission denied/);
  await asUser(db, otherOwner);
  await assert.rejects(detail(previous), /not found/);
  assert.equal((await db.query('select id from public.problems')).rows.length, 0);
  await assert.rejects(db.query(`update public.daily_sessions set completed_at=now() where id=$1`, [previous]), /permission denied/);
  await asUser(db);
  assert.equal((await detail(await call(db, 'open_today'))).session.solved, 1);
  await db.exec("set tracker.test_date = '2026-01-05'");
  const today = await call<string>(db, 'open_today');
  assert.notEqual(today, previous);
  assert.equal((await detail(previous)).session.solved, 1);
  assert.ok((await detail(today)).backlog_count >= 1);
  const dates = await db.query<{ local_date: string }>('select local_date::text from public.daily_sessions order by local_date');
  assert.deepEqual(dates.rows.map(row => row.local_date), ['2026-01-01', '2026-01-02', '2026-01-04', '2026-01-05']);
  await assert.rejects(solve(previous, initial.tasks[1]), /no longer current/);
});

test('additive reimport, manual metadata, revisit history and JSON recovery', async () => {
  await asUser(db);
  const input = problem('Portable', 'Medium');
  const result = await call<{ added: number }>(db, 'import_problems', JSON.stringify([input]));
  assert.equal(result.added, 1);
  const row = await db.query<{ id: string }>('select id from public.problems where title=$1', [input.title]);
  const id = row.rows[0].id;
  await call(db, 'record_activity', id, 'solved');
  await call(db, 'save_personal_notes', id, 'Remember the invariant');
  await call(db, 'schedule_revisit', id, '2026-01-12');
  const reimport = await call<{ updated: number }>(db, 'import_problems', JSON.stringify([{ ...input, title: 'Updated title' }]));
  assert.equal(reimport.updated, 1);
  assert.deepEqual((await db.query('select title,status,personal_notes,revisit_date::text from public.problem_library where id=$1', [id])).rows,
    [{ title: 'Updated title', status: 'solved', personal_notes: 'Remember the invariant', revisit_date: '2026-01-12' }]);
  await call(db, 'save_problem', JSON.stringify({ ...input, title: 'Manual title' }), id);
  const skipped = await call<{ skipped: number }>(db, 'import_problems', JSON.stringify([input]));
  assert.equal(skipped.skipped, 1);
  const before = await call<Statistics>(db, 'tracker_statistics');
  await call(db, 'complete_revisit', id, '2026-01-12', JSON.stringify({ independent: true, remembered: false }), '2026-01-19');
  const reviewed = await call<Statistics>(db, 'tracker_statistics');
  assert.equal(reviewed.counts.first_solves, before.counts.first_solves);
  assert.equal(reviewed.reviews, before.reviews + 1);
  await assert.rejects(call(db, 'delete_problem', id), /Archive/);
  const backup = await call<Record<string, unknown>>(db, 'export_tracker_backup');
  assert.equal(backup.version, 1);
  await asUser(db, otherOwner);
  await call(db, 'restore_tracker_backup', JSON.stringify(backup));
  assert.equal((await call<Statistics>(db, 'tracker_statistics')).reviews, reviewed.reviews);
  assert.equal((await call<Statistics>(db, 'tracker_statistics')).counts.first_solves, reviewed.counts.first_solves);
  await assert.rejects(call(db, 'restore_tracker_backup', JSON.stringify(backup)), /empty tracker account/);
});
