import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { asUser, call, otherOwner, postgres } from './database';
import type { Problem, SessionDetail } from '../src/lib/types';

let db: Awaited<ReturnType<typeof postgres>>;
const readProblem = async (slot: number) =>
  (await db.query<{ value: Problem }>('select to_jsonb(p) as value from public.problem_library p where workbook_slot=$1', [slot])).rows[0].value;
const count = async (table: 'problems' | 'problem_catalog' | 'workbook_questions') =>
  (await db.query<{ count: number }>('select count(*)::integer as count from public.' + table)).rows[0].count;
const words = async () =>
  (await db.query<{ words: number[] }>('select words from public.workbook_accounts')).rows[0]?.words ?? [];

before(async () => { db = await postgres(); });
after(async () => { await db?.close(); });

test('joins the shared catalog without cloning it and preserves an imported problem ID', async () => {
  await asUser(db);
  await db.exec("set tracker.test_date = '2026-01-01'");
  assert.equal(await count('workbook_questions'), 2697);
  assert.equal(await count('problem_catalog'), 0);
  const source = (await db.query('select * from public.workbook_questions where slot=15')).rows[0];
  const oldId = await call<string>(db, 'save_problem', JSON.stringify(source));
  await call(db, 'save_personal_notes', oldId, 'Keep this note');
  await call(db, 'record_activity', oldId, 'solved');
  assert.equal(await call(db, 'use_shared_workbook'), 2697);
  assert.equal(await count('problem_catalog'), 2697);
  const oldRow = await readProblem(15);
  assert.equal(oldRow.id, oldId);
  assert.equal(oldRow.personal_notes, 'Keep this note');
  assert.equal(oldRow.status, 'solved');
  assert.equal((await db.query<{ title: string | null }>('select title from public.problems where id=$1', [oldId])).rows[0].title, null);
  assert.ok((await count('problems')) <= 6);
  const list = await words();
  assert.equal(list.length, 169);
  assert.equal(list[0] >>> 30, 1);
  assert.ok(list.slice(1).every(word => word === 0));
  const reimport = await call<{ added: number; skipped: number }>(db, 'import_problems', JSON.stringify([source]));
  assert.equal(reimport.added, 0);
  assert.equal(reimport.skipped, 1);
  const today = await call<string>(db, 'open_today');
  const detail = await call<SessionDetail>(db, 'session_detail', today);
  assert.equal(detail.tasks.length, 5);
  assert.ok(detail.tasks.every(task => task.snapshot.title && task.snapshot.url));
  assert.equal(detail.session.required, 5);
  assert.equal(await call(db, 'use_shared_workbook'), 2697);
  assert.deepEqual(await call(db, 'session_detail', today), detail);
});

test('sets and clears packed flags at a word boundary while keeping dates and history', async () => {
  const lastInWord = await readProblem(15);
  const firstInWord = await readProblem(16);
  await call(db, 'record_activity', lastInWord.id, 'solved');
  await call(db, 'schedule_revisit', lastInWord.id, '2026-01-03');
  await call(db, 'schedule_revisit', firstInWord.id, '2026-01-04');
  assert.equal((await words())[0] >>> 30, 3);
  assert.equal((await words())[1] & 3, 2);
  assert.equal((await readProblem(15)).status, 'solved');
  assert.equal((await readProblem(16)).revisit_date, '2026-01-04');
  await call(db, 'complete_revisit', lastInWord.id, '2026-01-03');
  assert.equal((await words())[0] >>> 30, 1);
  assert.equal((await words())[1] & 3, 2);
  assert.equal((await readProblem(15)).revisit_date, null);
  assert.equal((await db.query<{ problem_title: string }>('select problem_title from public.revisit_log')).rows[0].problem_title, lastInWord.title);

  const session = await call<string>(db, 'open_today');
  const original = await call<SessionDetail>(db, 'session_detail', session);
  assert.equal(original.session.solved, 0);
  const medium = original.tasks.find(task => task.slot === 2)!;
  await call(db, 'replace_daily_task', session, medium.id);
  const after = await call<SessionDetail>(db, 'session_detail', session);
  assert.equal(after.tasks.find(task => task.id === medium.id)?.status, 'deferred');
  assert.ok(after.tasks.some(task => task.replaces_task_id === medium.id && task.snapshot.title));
  assert.equal(after.session.required, 5);

  const backup = await call<Record<string, unknown>>(db, 'export_tracker_backup');
  assert.equal(backup.shared_workbook, true);
  await asUser(db, otherOwner);
  assert.deepEqual(await words(), []);
  assert.equal(await count('problem_catalog'), 0);
  await assert.rejects(call(db, 'record_activity', lastInWord.id, 'solved'), /not found/);
  await assert.rejects(db.query('update public.workbook_accounts set words = array[0]'), /permission denied/);
  await call(db, 'restore_tracker_backup', JSON.stringify(backup));
  assert.equal((await readProblem(15)).status, 'solved');
  assert.equal((await readProblem(15)).personal_notes, 'Keep this note');
  assert.equal((await readProblem(16)).revisit_date, '2026-01-04');
  assert.equal((await words())[0] >>> 30, 1);
  assert.notEqual((await readProblem(15)).id, lastInWord.id);
});
