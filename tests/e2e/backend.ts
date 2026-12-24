import { createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { asUser, owner, postgres, seed } from '../database';

const signatures: Record<string, string[]> = {
  tracker_context: [], open_today: ['p_fill'], session_detail: ['p_session'],
  replace_daily_task: ['p_session', 'p_task', 'p_hard'],
  record_activity: ['p_problem', 'p_status', 'p_session', 'p_task', 'p_details'],
  add_extra_practice: ['p_session', 'p_problem'], library_facets: [],
  find_problems: ['p_filter', 'p_page', 'p_mode'], import_problems: ['p_rows', 'p_policy'],
  save_problem: ['p_input', 'p_problem'], schedule_revisit: ['p_problem', 'p_date'],
  complete_revisit: ['p_problem', 'p_scheduled', 'p_details', 'p_next'],
  tracker_statistics: [], save_tracker_settings: ['p_timezone', 'p_theme'],
  list_topic_tracks: [], get_topic_track: ['p_track'], record_topic_practice: ['p_track', 'p_question', 'p_status'],
  shared_workbook_status: [], use_shared_workbook: [],
};

const user = { id: owner, email: 'learner@example.test', aud: 'authenticated', role: 'authenticated',
  app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const codec = (input: unknown) => Buffer.from(JSON.stringify(input)).toString('base64url');
const payload = codec({ alg: 'HS256', typ: 'JWT' }) + '.' + codec({
  sub: owner, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 7200,
});
const token = payload + '.' + createHmac('sha256', 'isolated-browser-fixture').update(payload).digest('base64url');
const auth = { user, access_token: token, refresh_token: 'local-test-refresh-token', expires_in: 7200, token_type: 'bearer' };

async function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  let input = '';
  for await (const piece of request) input += piece;
  return input ? JSON.parse(input) : {};
}

function json(response: ServerResponse, payload: unknown, status = 200) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(payload));
}

async function main() {
  const db = await postgres();
  await asUser(db);
  createServer(async (request, response) => {
    response.setHeader('access-control-allow-origin', 'http://127.0.0.1:3210');
    response.setHeader('access-control-allow-headers', 'authorization, apikey, x-client-info, content-type, prefer, range, range-unit, accept-profile, content-profile, x-supabase-api-version');
    response.setHeader('access-control-allow-methods', 'GET,HEAD,POST,OPTIONS');
    response.setHeader('access-control-expose-headers', 'content-range');
    if (request.method === 'OPTIONS') { response.writeHead(204).end(); return; }
    const url = new URL(request.url!, 'http://127.0.0.1:3211');
    try {
      if (url.pathname === '/health') { json(response, { ok: true }); return; }
      if (url.pathname === '/__reset' && request.method === 'POST') {
        await db.exec('reset role; truncate public.problems, public.tracker_settings, public.daily_sessions, public.topic_practice_progress, public.workbook_accounts cascade;');
        await asUser(db);
        if (url.searchParams.has('seed')) await seed(db);
        json(response, { ok: true });
        return;
      }
      if (url.pathname === '/auth/v1/token') {
        const fields = await body(request);
        if (fields.email !== user.email || fields.password !== 'test-password') {
          json(response, { message: 'Invalid credentials', code: 'invalid_credentials' }, 400);
        } else {
          json(response, auth);
        }
        return;
      }
      if (request.headers.authorization !== 'Bearer ' + token) {
        json(response, { message: 'Test authentication required' }, 401);
        return;
      }
      if (url.pathname === '/auth/v1/logout') { response.writeHead(204).end(); return; }
      if (url.pathname === '/auth/v1/user') { json(response, user); return; }
      const name = url.pathname.split('/').at(-1)!;
      if (url.pathname.startsWith('/rest/v1/rpc/') && Object.hasOwn(signatures, name)) {
        const fields = await body(request);
        const args = signatures[name].filter(arg => Object.hasOwn(fields, arg));
        const params = args.map(arg => fields[arg] !== null && typeof fields[arg] === 'object' ? JSON.stringify(fields[arg]) : fields[arg]);
        const sql = args.map((arg, index) => arg + ' => $' + (index + 1)).join(', ');
        const { rows } = await db.query<{ result: unknown }>('select public.' + name + '(' + sql + ') as result', params);
        json(response, rows[0].result ?? null);
        return;
      }
      if (['problem_catalog', 'problem_library', 'daily_results', 'daily_sessions', 'problem_attempts', 'revisit_log'].includes(name)) {
        const safeColumns = ['id', 'local_date', 'problem_id', 'completed_at'];
        const values: string[] = [];
        const conditions: string[] = [];
        for (const [key, value] of url.searchParams) {
          const [operator, ...rest] = value.split('.');
          const op = ({ eq: '=', gt: '>', gte: '>=', lt: '<' } as Record<string, string>)[operator];
          if (safeColumns.includes(key) && op) {
            values.push(rest.join('.'));
            conditions.push('r.' + key + ' ' + op + ' $' + values.length);
          }
        }
        const order = (url.searchParams.get('order') ?? '').split(',').flatMap(value => {
          const [column, direction] = value.split('.');
          return safeColumns.includes(column) ? ['r.' + column + (direction === 'desc' ? ' desc' : ' asc')] : [];
        });
        const where = conditions.length ? ' where ' + conditions.join(' and ') : '';
        const range = request.headers.range?.match(/^(\d+)-(\d+)$/);
        const offset = Number(url.searchParams.get('offset') ?? range?.[1] ?? 0);
        const limit = Number(url.searchParams.get('limit') ?? (range ? Number(range[2]) - Number(range[1]) + 1 : 500));
        const { rows } = await db.query<{ result: unknown }>('select to_jsonb(entry) as result from (select r.* from public.' + name + ' r' + where +
          (order.length ? ' order by ' + order.join(',') : '') + ' limit ' + Math.max(0, limit) + ' offset ' + Math.max(0, offset) + ') entry', values);
        if (request.headers.prefer?.includes('count=exact')) {
          const count = await db.query<{ count: number }>('select count(*)::integer as count from public.' + name + ' r' + where, values);
          response.setHeader('content-range', offset + '-' + (offset + rows.length - 1) + '/' + count.rows[0].count);
        }
        json(response, request.headers.accept?.includes('object+json') ? rows[0]?.result ?? null : rows.map(row => row.result));
        return;
      }
      json(response, { message: 'Unexpected fixture route ' + url.pathname }, 404);
    } catch (error) {
      json(response, { message: error instanceof Error ? error.message : String(error) }, 400);
    }
  }).listen(3211, '127.0.0.1');
}

void main();
