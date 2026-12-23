import { z } from 'zod';
import { difficulties, type Difficulty } from './types';

export function safeUrl(raw: string) {
  try {
    const url = new URL(raw.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !url.hostname) return null;
    return url;
  } catch {
    return null;
  }
}

export function canonicalUrl(raw: string) {
  const url = safeUrl(raw);
  if (!url) return null;
  url.hash = '';
  const host = url.hostname.replace(/^www\./, '');
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (host === 'leetcode.com') {
    const slug = path.match(/^\/problems\/([^/]+)/i)?.[1];
    if (slug) return 'https://leetcode.com/problems/' + slug.toLowerCase();
  }
  if (host === 'codeforces.com') {
    const match = path.match(/^\/(?:problemset\/problem\/(\d+)|contest\/(\d+)\/problem)\/([a-z]\d*)$/i);
    if (match) return 'https://codeforces.com/problemset/problem/' + (match[1] || match[2]) + '/' + match[3].toUpperCase();
  }
  if (host === 'atcoder.jp' && /^\/contests\/[^/]+\/tasks\/[^/]+$/.test(path)) return 'https://atcoder.jp' + path;
  if (host === 'codechef.com' && /^\/problems\/[^/]+$/i.test(path)) return 'https://www.codechef.com/problems/' + path.split('/').at(-1)?.toUpperCase();
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_|^(fbclid|gclid|ref|source)$/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url.origin + path + url.search;
}

export function platformFromUrl(url: string) {
  const host = safeUrl(url)?.hostname.replace(/^www\./, '');
  return ({ 'leetcode.com': 'LeetCode', 'codeforces.com': 'Codeforces', 'atcoder.jp': 'AtCoder',
    'codechef.com': 'CodeChef', 'cses.fi': 'CSES', 'hackerrank.com': 'HackerRank',
    'spoj.com': 'SPOJ', 'kattis.com': 'Kattis' } as Record<string, string>)[host ?? ''];
}

function identifierFromUrl(url: string, title: string, platform: string) {
  if (platform === 'Codeforces') return (url.match(/\/problemset\/problem\/(\d+)\/([A-Z]\d*)$/)?.slice(1).join('') ??
    url.match(/\/gym\/(\d+)\/problem\/([a-z]\d*)/i)?.slice(1).join(''))?.toUpperCase();
  if (platform === 'AtCoder') return url.match(/\/tasks\/([^/?]+)/)?.[1];
  if (platform === 'LeetCode') return title.match(/^(\d+)\s*[.\-—]\s+/)?.[1];
  if (platform === 'CodeChef') return url.match(/\/problems\/([^/?]+)/)?.[1];
  return undefined;
}

export function normalizeDifficulty(input: string, platform = '', useRatings = false): Difficulty | undefined {
  const raw = input.trim().toLowerCase();
  if (['easy', 'e'].includes(raw)) return 'Easy';
  if (['medium', 'm'].includes(raw)) return 'Medium';
  if (['hard', 'h'].includes(raw)) return 'Hard';
  if (!useRatings || !/^-?\d{1,4}$/.test(raw)) return undefined;
  const rating = Number(raw);
  if (platform.toLowerCase() === 'codeforces' && rating >= 800 && rating <= 4000) {
    return rating <= 1200 ? 'Easy' : rating <= 1800 ? 'Medium' : 'Hard';
  }
  if (platform.toLowerCase() === 'atcoder' && rating >= -5000 && rating <= 5000) {
    return rating < 800 ? 'Easy' : rating < 1600 ? 'Medium' : 'Hard';
  }
  if (platform.toLowerCase() === 'codechef' && rating >= 1 && rating <= 5000) {
    return rating < 1200 ? 'Easy' : rating < 1800 ? 'Medium' : 'Hard';
  }
  return undefined;
}

export function splitTopics(raw: string) {
  const topics = raw.split(/[,;|\n]/).map(topic => topic.trim()).filter(Boolean);
  return [...new Map(topics.map(topic => [topic.toLowerCase(), topic])).values()];
}

const metadata = z.object({
  title: z.string().trim().min(1, 'Title is required').max(300),
  url: z.string().max(2000).refine(value => Boolean(safeUrl(value)), 'A valid HTTP(S) link is required'),
  difficulty: z.enum(difficulties, { error: 'Difficulty must be Easy, Medium or Hard' }),
  platform: z.string().max(80).optional(),
  external_id: z.string().max(100).optional(),
  topics: z.array(z.string().min(1).max(100)).max(40),
  source: z.string().max(300).optional(),
  notes: z.string().max(10000).optional(),
  archived: z.boolean().optional(),
});

export function validateProblem(input: Record<string, string>, useRatings = false) {
  const url = input.url?.trim() ?? '';
  const canonical = canonicalUrl(url);
  const platform = platformFromUrl(url) || input.platform?.trim() || undefined;
  const title = input.title?.trim() ?? '';
  const externalId = input.external_id?.trim() || (canonical && platform ? identifierFromUrl(canonical, title, platform) : undefined);
  const parsed = metadata.safeParse({
    title, url: safeUrl(url)?.href ?? url, platform, external_id: externalId,
    difficulty: normalizeDifficulty(input.difficulty ?? '', platform, useRatings),
    topics: splitTopics(input.topics ?? ''), source: input.source?.trim() || undefined,
    notes: input.notes?.trim() || undefined, archived: /^(yes|true|1|archived)$/i.test(input.archived?.trim() ?? ''),
  });
  if (!parsed.success) return { error: parsed.error.issues.map(issue => issue.message).join('. ') } as const;
  if (!canonical) return { error: 'A valid HTTP(S) link is required' } as const;
  return { problem: { ...parsed.data, canonical_url: canonical } } as const;
}

export function platformKey(problem: { platform?: string | null; external_id?: string | null }) {
  return problem.platform && problem.external_id ? JSON.stringify([problem.platform.toLowerCase(), problem.external_id.toLowerCase()]) : null;
}
