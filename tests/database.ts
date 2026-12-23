import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';

export const owner = '10000000-0000-0000-0000-000000000001';
export const otherOwner = '10000000-0000-0000-0000-000000000002';

export async function postgres() {
  const db = await PGlite.create();
  await db.exec(`
    create role authenticated;
    create role anon;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    grant usage on schema auth to authenticated, anon;
    insert into auth.users values ('${owner}'), ('${otherOwner}');
  `);
  const folder = new URL('../supabase/migrations/', import.meta.url);
  for (const filename of (await readdir(folder)).filter(name => name.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(filename, folder), 'utf8'));
  }
  await db.exec(`
    create or replace function tracker.local_day(owner uuid, instant timestamptz default now())
    returns date language sql stable set search_path = '' as $$
      select coalesce(nullif(current_setting('tracker.test_date',true),'')::date,
        (instant at time zone tracker.account_zone(owner))::date)
    $$;
  `);
  return db;
}

export function asUser(db: PGlite, user = owner) {
  return db.exec(`reset role; set request.jwt.claim.sub = '${user}'; set role authenticated;`);
}

export async function call<T>(db: PGlite, name: string, ...args: unknown[]) {
  const placeholders = args.map((_, index) => '$' + (index + 1)).join(',');
  const { rows } = await db.query<{ result: T }>(`select public.${name}(${placeholders}) as result`, args);
  return rows[0].result;
}

export function problem(title: string, difficulty: string) {
  const url = 'https://example.com/problems/' + title.toLowerCase().replaceAll(' ', '-');
  return { title, url, canonical_url: url, difficulty, platform: 'Test Platform', external_id: title, topics: ['Arrays'] };
}

export async function seed(db: PGlite, counts = { Easy: 3, Medium: 16, Hard: 3 }) {
  const rows = Object.entries(counts).flatMap(([difficulty, count]) =>
    Array.from({ length: count }, (_, index) => problem(difficulty + ' ' + (index + 1), difficulty)));
  await call(db, 'import_problems', JSON.stringify(rows));
}
