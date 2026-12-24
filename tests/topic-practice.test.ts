import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { asUser, call, otherOwner, postgres, problem, seed } from './database';
import { canonicalUrl } from '../src/lib/problems';
import { previewSpreadsheet, readSpreadsheet } from '../src/lib/spreadsheet';
import type { TopicTrack, TopicTrackSummary } from '../src/lib/topic-practice';
import type { SessionDetail } from '../src/lib/types';

let db: Awaited<ReturnType<typeof postgres>>;
const slug = 'binary-search';
const getTrack = (track = slug) => call<TopicTrack>(db, 'get_topic_track', track);
const record = (key: string, status: string, track = slug) => call(db, 'record_topic_practice', track, key, status);
const list = () => call<TopicTrackSummary[]>(db, 'list_topic_tracks');
const addedTracks = ['graphs', 'dynamic-programming', 'trees'];

before(async () => { db = await postgres(); });
after(async () => { await db?.close(); });

test('curates 54 questions and validates the links selected from the workbook', async () => {
  await asUser(db);
  assert.equal((await list()).reduce((total, item) => total + item.total, 0), 54);
  const track = await getTrack();
  const questions = track.sections.flatMap(section => section.questions);
  const practice = questions.filter(question => !question.locked);
  assert.equal(track.total, 18);
  assert.deepEqual(track.sections.map(section => section.questions.length), [4, 4, 5, 4, 1]);
  assert.equal(new Set(practice.map(question => question.url)).size, 17);
  const file = await readFile(new URL('../Master_CP_DSA_Sheet.xlsx', import.meta.url));
  const workbook = await readSpreadsheet(new File([new Uint8Array(file)], 'Master_CP_DSA_Sheet.xlsx'));
  const workbookLinks = new Set(previewSpreadsheet(workbook, [], true).rows.map(row => row.problem?.canonical_url));
  const fromWorkbook = practice.filter(question => question.source === 'Master workbook');
  assert.equal(fromWorkbook.length, 10);
  assert.ok(fromWorkbook.every(question => workbookLinks.has(canonicalUrl(question.url) ?? undefined)));
  assert.equal(practice.filter(question => question.source === 'USACO Guide').length, 4);
  assert.equal(practice.filter(question => question.source === 'CSES Problem Set').length, 3);

  for (const added of addedTracks) {
    const track = await getTrack(added);
    assert.equal(track.total, 12);
    assert.deepEqual(track.sections.map(section => section.questions.length), [3, 4, 4, 1]);
    const questions = track.sections.flatMap(section => section.questions).filter(question => !question.locked);
    assert.equal(new Set(questions.map(question => question.url)).size, 11);
    assert.equal(questions.filter(question => question.source === 'USACO Guide').length, 2);
    assert.equal(questions.filter(question => question.source === 'CSES Problem Set').length, 3);
    const selectedFromWorkbook = questions.filter(question => question.source === 'Master workbook');
    assert.equal(selectedFromWorkbook.length, 6);
    assert.ok(selectedFromWorkbook.every(question => workbookLinks.has(canonicalUrl(question.url) ?? undefined)));
  }
});

test('completes a private track, unlocks the final problem, and preserves the daily set', async () => {
  await asUser(db);
  await seed(db, { Easy: 0, Medium: 16, Hard: 3 });
  const url = 'https://leetcode.com/problems/binary-search/';
  await call(db, 'save_problem', JSON.stringify({ ...problem('Binary Search', 'Easy'), url, canonical_url: url.slice(0, -1) }));
  const session = await call<string>(db, 'open_today');
  const original = await call<SessionDetail>(db, 'session_detail', session);
  assert.equal(original.tasks[0].problem.url, url);
  assert.equal(original.session.required, 5);

  const questions = (await getTrack()).sections.flatMap(section => section.questions);
  const final = questions.at(-1)!;
  assert.equal(final.locked, true);
  assert.equal('url' in final, false);
  assert.equal('title' in final, false);
  await assert.rejects(record(final.key, 'solved'), /unlock/);
  await record(questions[0].key, 'attempted');
  assert.equal((await getTrack()).sections[0].questions[0].status, 'attempted');
  for (const question of questions.slice(0, -1)) await record(question.key, 'solved');
  await record(questions[0].key, 'attempted');
  const ready = await getTrack();
  assert.equal(ready.solved, 17);
  assert.equal(ready.sections.at(-1)?.questions[0].locked, false);
  await record(final.key, 'solved');
  assert.equal((await getTrack()).solved, 18);
  assert.deepEqual(await call<SessionDetail>(db, 'session_detail', session), original);
  assert.equal((await db.query('select * from public.problem_progress')).rows.length, 0);

  const backup = await call<Record<string, unknown>>(db, 'export_tracker_backup');
  assert.equal((backup.topic_practice_progress as unknown[]).length, 18);
  await asUser(db, otherOwner);
  assert.equal((await getTrack()).solved, 0);
  assert.equal((await db.query('select * from public.topic_practice_progress')).rows.length, 0);
  await assert.rejects(db.query("update public.topic_practice_progress set status='attempted'"), /permission denied/);
  await assert.rejects(db.query('select * from tracker.topic_questions'), /permission denied/);
  await call(db, 'restore_tracker_backup', JSON.stringify(backup));
  assert.equal((await getTrack()).solved, 18);
});

test('unlocks each new final independently and keeps progress outside daily practice', async () => {
  await asUser(db);
  const session = await call<string>(db, 'open_today');
  const original = await call<SessionDetail>(db, 'session_detail', session);
  for (const key of addedTracks) {
    const track = await getTrack(key);
    assert.equal(track.solved, 0);
    const final = track.sections.at(-1)?.questions[0];
    assert.ok(final?.locked);
    assert.equal('title' in final, false);
    assert.equal('url' in final, false);
    await assert.rejects(record(final.key, 'solved', key), /unlock/);
    for (const question of track.sections.slice(0, -1).flatMap(section => section.questions)) {
      await record(question.key, 'solved', key);
    }
    const unlocked = (await getTrack(key)).sections.at(-1)?.questions[0];
    assert.ok(unlocked?.is_final && !unlocked.locked);
    assert.equal(unlocked.source, 'CSES Problem Set');
    assert.equal('topics' in unlocked, false);
    await record(final.key, 'solved', key);
    assert.equal((await list()).find(summary => summary.slug === key)?.solved, 12);
  }
  assert.deepEqual(await call<SessionDetail>(db, 'session_detail', session), original);
  await asUser(db, otherOwner);
  assert.ok((await list()).filter(item => addedTracks.includes(item.slug)).every(item => item.solved === 0));
});
