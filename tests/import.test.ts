import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { addDays, localDate, monthGrid } from '../src/lib/dates';
import { canonicalUrl, normalizeDifficulty, validateProblem } from '../src/lib/problems';
import { previewSpreadsheet, problemCsv, readSpreadsheet } from '../src/lib/spreadsheet';

test('CSV aliases, URL normalization, duplicates, and invalid rows stay visible', async () => {
  const csv = [
    'Problem Name,Link,Level,Tags,Website',
    '"Product, Except Self",https://leetcode.com/problems/product-of-array-except-self/description/?utm_source=sheet,M,"Array, Prefix Sum",LeetCode',
    'Alternate title,https://www.leetcode.com/problems/product-of-array-except-self/,Medium,Arrays,LeetCode',
    'Registration System,https://codeforces.com/contest/4/problem/C,1300,Map,Codeforces',
    'Blank link,,E,,',
    'Unsafe link,javascript:alert(1),Medium,,',
  ].join('\n');
  const preview = previewSpreadsheet(await readSpreadsheet(new File([csv], 'problems.csv')), [], true);
  assert.equal(preview.rows.length, 5);
  assert.equal(preview.rows[0].problem?.title, 'Product, Except Self');
  assert.deepEqual(preview.rows[0].problem?.topics, ['Array', 'Prefix Sum']);
  assert.equal(preview.rows[1].duplicate, 'file');
  assert.equal(preview.rows[2].problem?.external_id, '4C');
  assert.equal(preview.rows[2].problem?.difficulty, 'Medium');
  assert.equal(preview.rows[3].missing, true);
  assert.match(preview.rows[4].issue ?? '', /HTTP/);
  assert.equal(canonicalUrl('https://example.com/problem?id=42&utm_medium=sheet#hint'), 'https://example.com/problem?id=42');
  assert.equal(canonicalUrl('https://example.com/problem?id=43'), 'https://example.com/problem?id=43');
  assert.equal(normalizeDifficulty('1300', 'Codeforces'), undefined);
  assert.equal(normalizeDifficulty('-450', 'AtCoder', true), 'Easy');
  assert.equal(validateProblem({ title: 'Test', url: 'https://name:secret@example.com/test', difficulty: 'E' }).problem, undefined);
  assert.match(problemCsv([{ ...preview.rows[0].problem!, title: '=SUM(2,3)' }]), /'=SUM/);
});

test('the supplied XLSX workbook parses, shows invalid entries, and has inventory in all tiers', async () => {
  const workbook = await readFile(new URL('../Master_CP_DSA_Sheet.xlsx', import.meta.url));
  const file = new File([new Uint8Array(workbook)], 'Master_CP_DSA_Sheet.xlsx');
  const sheets = await readSpreadsheet(file);
  assert.equal(sheets.length, 9);
  const preview = previewSpreadsheet(sheets, [], true);
  assert.ok(preview.rows.some(row => row.row.includes('match 2') && row.problem?.platform === 'Codeforces'));
  assert.ok(preview.rows.some(row => row.issue));
  const usable = preview.rows.filter(row => row.problem && !row.duplicate);
  assert.ok(usable.filter(row => row.problem?.difficulty === 'Easy').length > 1);
  assert.ok(usable.filter(row => row.problem?.difficulty === 'Medium').length > 6);
  assert.ok(usable.filter(row => row.problem?.difficulty === 'Hard').length > 1);
  assert.equal(new Set(usable.map(row => row.problem?.canonical_url)).size, usable.length);
});

test('local dates and calendars honor the configured timezone and leap days', () => {
  const instant = new Date('2026-01-10T20:00:00Z');
  assert.equal(localDate('Asia/Kolkata', instant), '2026-01-11');
  assert.equal(localDate('America/Los_Angeles', instant), '2026-01-10');
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.ok(monthGrid('2024-02').includes('2024-02-29'));
});
