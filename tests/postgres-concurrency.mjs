import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';

const port = process.env.TRACKER_TEST_DB_PORT ?? '5432';
const username = process.env.TRACKER_TEST_DB_USER ?? 'postgres';
const database = 'practice_log_test_' + randomUUID().replaceAll('-', '');
const owner = '10000000-0000-0000-0000-000000000001';

function psql(target, sql) {
  return new Promise((resolve, reject) => {
    const flags = ['-X', '-qAt', '--no-password', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', port, '-U', username, '-d', target];
    const child = spawn('psql', flags);
    let output = '';
    let failure = '';
    child.stdout.on('data', data => { output += data; });
    child.stderr.on('data', data => { failure += data; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(output.trim()) : reject(new Error(failure.trim())));
    child.stdin.on('error', reject);
    child.stdin.end(sql);
  });
}

const auth = "set request.jwt.claim.sub = '" + owner + "'; set role authenticated; ";
const query = sql => psql(database, auth + sql);

await psql('postgres', 'create database ' + database + ';');
try {
  await psql(database, `
    select 'create role authenticated' where not exists (select 1 from pg_roles where rolname='authenticated') \\gexec
    select 'create role anon' where not exists (select 1 from pg_roles where rolname='anon') \\gexec
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    grant usage on schema auth to authenticated, anon;
    insert into auth.users values ('${owner}');
  `);
  const folder = new URL('../supabase/migrations/', import.meta.url);
  for (const filename of (await readdir(folder)).filter(name => name.endsWith('.sql')).sort()) {
    await psql(database, await readFile(new URL(filename, folder), 'utf8'));
  }
  const inventory = ['Easy', 'Medium', 'Hard'].flatMap(difficulty =>
    Array.from({ length: difficulty === 'Medium' ? 12 : 2 }, (_, index) => {
      const title = difficulty + ' ' + (index + 1);
      const url = 'https://example.com/' + difficulty + index;
      return { title, url, canonical_url: url, difficulty };
    }));
  await query("select public.import_problems('" + JSON.stringify(inventory) + "'::jsonb);");

  const open = 'begin; select public.open_today(); select pg_sleep(0.4); commit;';
  const [first, second] = await Promise.all([query(open), query(open)]);
  assert.equal(first, second);
  assert.equal(await query('select count(*) from public.daily_sessions;'), '1');
  assert.equal(await query('select count(*) from public.daily_tasks;'), '5');

  async function raceReplacement(slot, hard) {
    const task = await query('select id from public.daily_tasks where slot=' + slot + ' and status<>\'deferred\';');
    const replace = `begin; select public.replace_daily_task('${first}', '${task}', ${hard}); select pg_sleep(0.4); commit;`;
    const results = await Promise.allSettled([query(replace), query(replace)]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.match(results.find(result => result.status === 'rejected').reason.message, /already changed/);
  }

  await raceReplacement(2, false);
  assert.equal(await query('select count(*) from public.daily_tasks where slot=2;'), '2');
  assert.equal(await query('select required from public.daily_results;'), '5');
  await raceReplacement(5, true);
  assert.equal(await query('select required from public.daily_results;'), '7');
  assert.equal(await query("select count(*) from public.daily_tasks where slot between 6 and 8 and status='pending';"), '3');
  assert.equal(await query('select count(*)-count(distinct problem_id) from public.daily_tasks;'), '0');
  console.log('Independent PostgreSQL connections passed session creation, Medium replacement, and Hard replacement races.');
} finally {
  await psql('postgres', 'drop database ' + database + ';');
}
