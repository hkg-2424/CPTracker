import { createClient } from '@supabase/supabase-js';
import type { Context, Problem, ProblemInput, SessionDetail } from './types';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const db = url && key ? createClient(url, key) : null;

export function client() {
  if (!db) throw new Error('Set the Supabase URL and publishable key to continue.');
  return db;
}

export async function rpc<T>(name: string, params?: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().rpc(name, params);
  if (error) throw new Error(error.message);
  return data as T;
}

export function getContext() {
  return rpc<Context>('tracker_context');
}

export async function getToday(fill = false) {
  const session = await rpc<string>('open_today', { p_fill: fill });
  return rpc<SessionDetail>('session_detail', { p_session: session });
}

export async function allMetadata() {
  const problems: (ProblemInput & Pick<Problem, 'id' | 'manual_metadata' | 'workbook_slot'>)[] = [];
  let after: string | undefined;
  while (true) {
    let query = client().from('problem_catalog').select('*').order('id').limit(500);
    if (after) query = query.gt('id', after);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    if (!data?.length) return problems;
    problems.push(...data as typeof problems);
    if (data.length < 500) return problems;
    after = data.at(-1)?.id;
  }
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

export function download(name: string, content: string, type: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  const url = link.href;
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
