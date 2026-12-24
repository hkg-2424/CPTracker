import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

async function prepare(request: APIRequestContext, seed = false) {
  const response = await request.post('http://127.0.0.1:3211/__reset' + (seed ? '?seed' : ''));
  expect(response.ok()).toBe(true);
}

async function login(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill('learner@example.test');
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Daily quota', exact: true })).toBeVisible();
}

test('sign in, solve, reload, sign out and back in', async ({ page, request }) => {
  await prepare(request, true);
  await login(page);
  const easy = page.getByRole('region', { name: 'Easy challenge', exact: true });
  const title = await easy.locator('.title-button').innerText();
  await easy.getByRole('button', { name: 'Mark solved', exact: true }).click();
  await expect(easy.getByText('1/1 solved')).toBeVisible();
  await page.reload();
  await expect(easy.getByRole('button', { name: title })).toBeVisible();
  await expect(easy.getByText('1/1 solved')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to Practice Log' })).toBeVisible();
  await login(page);
  await expect(easy.getByText('1/1 solved')).toBeVisible();
});

test('one-for-one Medium, confirmed Hard replacement, then extra practice and historical detail', async ({ page, request }, testInfo) => {
  await prepare(request, true);
  await login(page);
  const medium = page.getByRole('region', { name: 'Medium challenges', exact: true });
  await expect(medium.getByText('0/3 solved')).toBeVisible();
  if (process.env.TRACKER_TEST_SCREENSHOT) await page.screenshot({ path: testInfo.outputPath('today.png'), fullPage: true });
  const original = await medium.locator('.title-button').first().innerText();
  await medium.getByRole('button', { name: 'Skip / Replace' }).first().click();
  await expect(medium.getByRole('button', { name: original, exact: true })).toHaveCount(0);
  await expect(medium.getByText('0/3 solved')).toBeVisible();
  await page.getByRole('button', { name: 'Replace Hard with 3 Medium Problems', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('seven-problem quota');
  await page.getByRole('button', { name: 'Replace with 3 Medium', exact: true }).click();
  const exchange = page.getByRole('region', { name: 'Medium challenges replacing Hard' });
  await expect(exchange.getByText('0/3 solved')).toBeVisible();
  for (let solved = 0; solved < 7; solved++) {
    await page.getByRole('button', { name: 'Mark solved', exact: true }).first().click();
    await expect(page.locator('.quota-number')).toHaveText((solved + 1) + ' / 7');
  }
  await expect(page.getByRole('heading', { name: 'Daily quota complete' })).toBeVisible();
  await page.getByRole('button', { name: 'Add a problem', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Search by title or problem ID' }).fill(original);
  await dialog.locator('.library-row').filter({ has: page.getByRole('button', { name: original, exact: true }) })
    .getByRole('button', { name: 'Add', exact: true }).click();
  const extras = page.getByRole('region', { name: 'Extra Practice' });
  await extras.getByRole('button', { name: 'Mark solved', exact: true }).click();
  await expect(extras.getByText('1 extra solved today')).toBeVisible();
  await expect(page.locator('.quota-number')).toHaveText('7 / 7');
  await page.getByRole('link', { name: 'History', exact: true }).click();
  await expect(page.getByText('7/7 required · 1 extra solved')).toBeVisible();
  await expect(page.locator('.history-task').filter({ hasText: 'Deferred' })).toHaveCount(2);
});

test('import into a shortage, fill the open slots, and complete a revisit on mobile', async ({ page, request }) => {
  await prepare(request);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await expect(page.getByText('More problems needed', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Import spreadsheet', exact: true }).click();
  const rows = ['Title,URL,Difficulty,Tags', 'Warmup,https://example.com/a,E,Arrays',
    'Combinatorics,https://example.com/b,M,Math', 'Tangles,https://example.com/c,M,Graphs',
    'Cuts,https://example.com/d,Medium,Graphs', 'Challenge,https://example.com/e,Hard,DP',
    'Duplicate,https://example.com/b,M,Math', 'Broken,https://example.com/f,,Math'];
  await page.getByLabel('Spreadsheet file').setInputFiles({
    name: 'master.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n')),
  });
  await expect(page.getByRole('heading', { name: 'Import preview' })).toBeVisible();
  await page.getByRole('button', { name: 'Import 5 valid rows' }).click();
  await expect(page.getByText(/5 added.*1 skipped.*1 rejected/)).toBeVisible();
  await page.getByRole('link', { name: 'Open Today to fill available slots' }).click();
  await page.getByRole('button', { name: 'Fill open slots' }).click();
  const easy = page.getByRole('region', { name: 'Easy challenge', exact: true });
  await expect(easy.getByRole('button', { name: 'Warmup' })).toBeVisible();
  await easy.getByRole('button', { name: 'Mark solved', exact: true }).click();
  await expect(easy.getByText('1/1 solved')).toBeVisible();
  await easy.getByRole('button', { name: 'Revisit', exact: true }).click();
  await page.getByRole('button', { name: 'Save schedule' }).click();
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('link', { name: 'Revisit', exact: true }).click();
  await page.getByRole('button', { name: 'Complete revisit', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Complete revisit', exact: true }).click();
  await page.getByRole('button', { name: 'Completed history' }).click();
  await expect(page.getByRole('heading', { name: 'Warmup' })).toBeVisible();
});

test('preview the full multi-worksheet XLSX in the browser', async ({ page, request }) => {
  await prepare(request);
  await login(page);
  await page.getByRole('link', { name: 'Import Problems', exact: true }).first().click();
  await page.getByLabel('Spreadsheet file').setInputFiles('Master_CP_DSA_Sheet.xlsx');
  await expect(page.getByRole('heading', { name: 'Import preview' })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Worksheets (9/9 selected)')).toBeVisible();
  await expect(page.getByRole('button', { name: /Import \d+ valid rows/ })).toBeEnabled();
});

test('continue the Binary Search track, save progress and preserve the daily quota', async ({ page, request }) => {
  await prepare(request, true);
  await login(page);
  const assigned = await page.locator('.practice-card .title-button').allTextContents();
  await page.getByRole('link', { name: 'Topic Practice' }).click();
  await expect(page.getByText('0 of 18 questions solved')).toBeVisible();
  await expect(page.getByText('Final problem locked')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  const first = page.getByRole('article', { name: 'Binary Search', exact: true });
  await expect(first).toBeFocused();
  await first.getByRole('button', { name: 'Mark attempted' }).click();
  await expect(first.getByText('Attempted', { exact: true })).toBeVisible();
  await first.getByRole('button', { name: 'Mark solved' }).click();
  await expect(page.getByText('1 of 18 questions solved')).toBeVisible();
  await page.reload();
  await expect(page.getByText('1 of 18 questions solved')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('article', { name: 'Search Insert Position' })).toBeFocused();

  const picker = page.getByRole('navigation', { name: 'Practice tracks' });
  for (const [track, firstQuestion] of [
    ['Graphs', 'Number of Islands'],
    ['Dynamic Programming', 'Climbing Stairs'],
    ['Trees', 'Maximum Depth of Binary Tree'],
  ]) {
    const link = picker.getByRole('link', { name: new RegExp('^' + track) });
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(page.getByText('0 of 12 questions solved')).toBeVisible();
    await expect(page.getByText('Final problem locked')).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('article', { name: firstQuestion })).toBeFocused();
  }
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Trees', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page.locator('.quota-number')).toHaveText('0 / 5');
  await expect(page.locator('.practice-card .title-button')).toHaveText(assigned);
});

test('link the shared workbook and fill today without uploading a file', async ({ page, request }) => {
  await prepare(request);
  await login(page);
  await page.getByRole('link', { name: 'Problem Library', exact: true }).click();
  const workbook = page.getByRole('region', { name: 'Shared workbook' });
  await workbook.getByRole('button', { name: 'Use shared workbook' }).click();
  await expect(workbook.getByText('Linked', { exact: true })).toBeVisible();
  await expect(page.getByText('2697 problems')).toBeVisible();
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page.locator('.practice-card .title-button')).toHaveCount(5);
  await page.getByRole('region', { name: 'Easy challenge', exact: true }).getByRole('button', { name: 'Mark solved', exact: true }).click();
  await expect(page.locator('.quota-number')).toHaveText('1 / 5');
});
