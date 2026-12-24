import Papa from 'papaparse';
import { platformKey, validateProblem } from './problems';
import type { ProblemInput } from './types';

export const columns = ['Title', 'URL', 'Difficulty', 'Platform', 'Problem ID', 'Topics', 'Source', 'Notes', 'Archived'];

const aliases: Record<string, string[]> = {
  title: ['title', 'problem', 'problem name', 'problem title', 'recommended problem', 'sde problem title'],
  url: ['link', 'url', 'problem url', 'external url', 'original url', 'original link'],
  difficulty: ['difficulty', 'level', 'rating', 'diff rating', 'difficulty rating', 'diff'],
  topics: ['tags', 'topics', 'topic', 'tags topics', 'source tags', 'tags concepts', 'sub concepts', 'sub concepts patterns', 'primary concept'],
  platform: ['platform', 'website'],
  external_id: ['problem id', 'external id', 'platform problem id', 'source id'],
  source: ['source'],
  notes: ['notes', 'comments', 'why it matches'],
  archived: ['archived', 'archive'],
};

type Sheet = { name: string; rows: string[][]; parseIssues?: string[] };
type Match = Pick<ProblemInput, 'canonical_url' | 'external_id' | 'platform'> & { id: string; manual_metadata: boolean; workbook_slot?: number | null };
export type PreviewRow = {
  row: string;
  title: string;
  problem?: ProblemInput;
  issue?: string;
  duplicate?: 'file' | 'existing' | 'manual' | 'shared';
  missing?: boolean;
};

const header = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export async function readSpreadsheet(file: File): Promise<Sheet[]> {
  if (file.size > 10 * 1024 * 1024) throw new Error('Choose a spreadsheet smaller than 10 MB.');
  if (/\.csv$/i.test(file.name)) {
    const result = Papa.parse<string[]>(await file.text(), { skipEmptyLines: false });
    const errors = result.errors.map(error => 'Row ' + ((error.row ?? 0) + 1) + ' · ' + error.message);
    return [{ name: file.name, rows: result.data, parseIssues: errors }];
  }
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Choose a CSV or XLSX file.');
  const { default: readExcelFile } = await import('read-excel-file/universal-single-thread');
  const sheets = await readExcelFile(await file.arrayBuffer(), { detailed: true });
  return sheets.map(({ sheet, cells }) => {
    if (cells.length > 30000 || cells.some(row => row.length > 200)) throw new Error('A worksheet exceeds the 30,000-row or 200-column limit.');
    const rows = cells.map(row => row.map(cell => {
      const target = cell?.formula?.match(/^HYPERLINK\(\s*"(https?:\/\/[^"]+)"/i)?.[1];
      return target ?? String(cell?.value ?? '');
    }));
    return { name: sheet, rows };
  });
}

function layout(labels: string[]) {
  const fields = Object.fromEntries(Object.entries(aliases)
    .map(([key, names]) => [key, labels.findIndex(label => names.includes(label))]));
  const topics = labels.flatMap((label, index) => aliases.topics.includes(label) ? [index] : []);
  const groups = ['match 1', 'match 2', 'relevant 1', 'relevant 2'].flatMap(prefix => {
    const title = labels.indexOf(prefix + ' problem');
    const url = labels.indexOf(prefix + ' url');
    const difficulty = labels.findIndex(label => ['diff', 'diff rating', 'rating', 'difficulty'].some(suffix => label === prefix + ' ' + suffix));
    if (title < 0 || url < 0) return [];
    return [{ name: prefix, fields: { title, url, difficulty, platform: labels.indexOf(prefix + ' platform'), notes: labels.indexOf(prefix + ' why') } }];
  });
  if (fields.title >= 0 || fields.url >= 0) {
    if (fields.title >= 0 || !groups.length) groups.unshift({ name: '', fields: fields as typeof groups[number]['fields'] });
  }
  return { topics, groups };
}

export function previewSpreadsheet(sheets: Sheet[], existing: Match[], useRatings: boolean) {
  const rows: PreviewRow[] = [];
  const warnings: string[] = [];
  const seenUrls = new Set<string>();
  const seenIds = new Set<string>();
  const byUrl = new Map(existing.map(problem => [problem.canonical_url, problem]));
  const byId = new Map(existing.filter(platformKey).map(problem => [platformKey(problem), problem]));
  for (const sheet of sheets) {
    warnings.push(...(sheet.parseIssues ?? []).map(issue => sheet.name + ' · ' + issue));
    const headings = sheet.rows.slice(0, 20).findIndex(row => {
      const { groups } = layout(row.map(header));
      return groups.some(group => group.fields.title >= 0 || group.fields.url >= 0);
    });
    if (headings < 0) {
      warnings.push(sheet.name + ' · No problem columns detected.');
      continue;
    }
    const { groups, topics } = layout(sheet.rows[headings].map(header));
    sheet.rows.slice(headings + 1).forEach((row, index) => {
      if (!row.some(value => value?.trim())) return;
      for (const group of groups) {
        const values = Object.fromEntries(Object.entries(group.fields).map(([key, position]) => [key, row[position] ?? '']));
        if (group.name && !values.title && !values.url && !values.difficulty) continue;
        values.topics = topics.map(position => row[position]).filter(Boolean).join(', ');
        values.source ||= sheet.name;
        const info = { row: sheet.name + ' · ' + (headings + index + 2) + (group.name ? ' · ' + group.name : ''), title: values.title };
        const parsed = validateProblem(values, useRatings);
        if (!parsed.problem) {
          rows.push({ ...info, issue: parsed.error, missing: !values.title?.trim() || !values.url?.trim() || !values.difficulty?.trim() });
          continue;
        }
        const problem = parsed.problem;
        const key = platformKey(problem);
        const urlMatch = byUrl.get(problem.canonical_url);
        const idMatch = key ? byId.get(key) : undefined;
        if (urlMatch && idMatch && urlMatch.id !== idMatch.id) {
          rows.push({ ...info, issue: 'The URL and platform ID match different library problems.' });
          continue;
        }
        const matched = urlMatch ?? idMatch;
        const duplicate = seenUrls.has(problem.canonical_url) || (key && seenIds.has(key)) ||
          (matched && (seenUrls.has(matched.canonical_url) || (platformKey(matched) && seenIds.has(platformKey(matched)!))));
        if (duplicate) {
          rows.push({ ...info, problem, duplicate: 'file' });
          continue;
        }
        seenUrls.add(problem.canonical_url);
        if (key) seenIds.add(key);
        if (matched) {
          seenUrls.add(matched.canonical_url);
          const originalKey = platformKey(matched);
          if (originalKey) seenIds.add(originalKey);
        }
        const matchType = matched?.workbook_slot != null ? 'shared' : matched?.manual_metadata ? 'manual' : matched ? 'existing' : undefined;
        rows.push({ ...info, problem, duplicate: matchType });
      }
    });
  }
  return { rows, warnings };
}

export function problemCsv(problems: ProblemInput[]) {
  return Papa.unparse({
    fields: columns,
    data: problems.map(p => [p.title, p.url, p.difficulty, p.platform, p.external_id, p.topics.join(', '), p.source, p.notes, Boolean(p.archived)]),
  }, { escapeFormulae: true });
}
