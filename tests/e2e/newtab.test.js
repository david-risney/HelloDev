import { test, expect, openDashboard, mockDevDash } from './fixtures.js';

test('default dashboard has greeting, clock, onboarding, toolbar and controls without errors', async ({ context, extensionId }, testInfo) => {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await mockDevDash(page, []);
  await openDashboard(page, extensionId);
  await expect(page.locator('.widget')).toHaveCount(3);
  const hour = await page.evaluate(() => new Date().getHours());
  const greeting = hour < 12 ? 'Morning' : hour < 18 ? 'Afternoon' : 'Evening';
  await expect(page.locator('.greeting')).toContainText(`Good ${greeting}`);
  await expect(page.locator('.time')).toContainText(/\d/);
  await expect(page.locator('.date')).toContainText(/\d/);
  await expect(page.getByText('Get Started!')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  for (const name of ['Add Widget', 'Customize Appearance', 'Manage Data', 'DevDash Setup', 'About HelloDev']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Configure', exact: true })).toHaveCount(3);
  await page.screenshot({ path: testInfo.outputPath('newtab.png'), fullPage: true });
  expect(errors).toEqual([]);
});

test('DevDash setup uses the current CLI with this extension ID', async ({ context, extensionId }, testInfo) => {
  const page = await context.newPage();
  await mockDevDash(page, []);
  await openDashboard(page, extensionId);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'DevDash Setup', exact: true }).click();
  await expect(page.locator('#setupCommand')).toHaveText(
    `devdash native install --browser both --extension-id ${extensionId}`
  );
  await expect(page.locator('#setupFlyout')).not.toContainText('install-native-host.ps1');
  await expect(page.locator('#setupFlyout')).toContainText('.\\devdash.ps1');
  await expect(page.locator('#setupFlyout')).toContainText('same computer as your browser');
  const setup = page.locator('#setupFlyout');
  const github = setup.getByRole('listitem').filter({ hasText: 'Authenticated GitHub queries' });
  await expect(github.getByText('gh auth login', { exact: true })).toBeVisible();
  await expect(github).toContainText('Anonymous GitHub queries do not need a login');
  const azure = setup.getByRole('listitem').filter({ hasText: 'Azure DevOps queries' });
  await expect(azure.getByText('az extension add --name azure-devops', { exact: true })).toBeVisible();
  await expect(azure.getByText('az login', { exact: true })).toBeVisible();
  const chromium = setup.getByRole('listitem').filter({ hasText: 'Chromium bugs' });
  await expect(chromium).toContainText('npm.cmd exec --workspace @devdash/cr -- playwright install chromium --only-shell');
  await expect(chromium).toContainText('Gerrit CLs do not need it');
  await expect(setup).toContainText('A connection check does not verify provider sign-in');
  await page.screenshot({ path: testInfo.outputPath('devdash-setup.png'), fullPage: true });
});

const row = (id, provider = 'github', kind = 'pr') => ({
  provider, kind, id, title: `Fixture ${provider} ${id}`, state: 'open',
  url: `https://example.com/items/${id}`, repository: 'sample/repo', author: 'Fixture Author',
  assignees: ['Fixture Assignee'], labels: ['test'], draft: false,
  createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-12T10:00:00Z',
  providerData: { commentCount: 2 }
});
const result = (items, nextCursor = null, total = items.length) => ({
  schemaVersion: 1, profile: 'fixture', query: 'work', fetchedAt: '2026-11-12T10:00:00Z',
  queryUrl: 'https://example.com/items', items, page: { total, nextCursor }, stale: true, truncated: true
});
const config = (data = {}) => ({
  id: 'devdash-test', type: 'devdash', x: 0, y: 0, width: 8, height: 6,
  zIndex: 2, stretchFill: false, minimized: false,
  data: { profile: 'fixture', queryName: 'work', title: '', refreshInterval: 0, pageSize: 25,
    view: 'cards', sortBy: 'updated', ...data }
});

test('a missing headless browser gives Chromium bug users a recovery command', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await mockDevDash(page, [
    { error: { code: 'BROWSER_NOT_INSTALLED', message: 'Chromium query failed', diagnosticId: 'fixture-browser' } },
    result([row('1', 'chromium', 'bug')])
  ], [config()]);
  await openDashboard(page, extensionId);
  const error = page.getByRole('alert');
  await expect(error).toContainText('PowerShell on this computer');
  await expect(error).toContainText('npm.cmd exec --workspace @devdash/cr -- playwright install chromium --only-shell');
  await error.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.locator('.devdash-item')).toHaveCount(1);
  await expect(error).toHaveCount(0);
});

test('DevDash lists scroll, page and keep results when a refresh fails', async ({ context, extensionId }, testInfo) => {
  const page = await context.newPage();
  const longTitle = 'A longer work item title that wraps and is limited to two lines even when it contains an unusually long unbroken identifier '.repeat(3);
  const items = Array.from({ length: 16 }, (_, i) => ({
    ...row(String(i + 1), 'ado', i === 0 ? 'bug' : 'pr'),
    ...(i === 0 ? { title: longTitle } : {}),
  }));
  await mockDevDash(page, [
    result(items, 'next-page', 17),
    result([row('17', 'chromium', 'cl')], null, 17),
    { error: { code: 'AUTH_REQUIRED', message: 'Fixture sign-in required', diagnosticId: 'fixture-request' } }
  ], [{ ...config({ title: 'My review queue' }), width: 6, height: 3 }]);
  await openDashboard(page, extensionId);
  const widget = page.locator('.devdash-widget');
  const region = page.getByRole('region', { name: 'Query results' });
  const refresh = page.getByRole('button', { name: 'Refresh shared query' });
  await expect(widget.locator('.devdash-item')).toHaveCount(16);
  await expect(widget.locator('header time')).toHaveAttribute('datetime', '2026-11-12T10:00:00Z');
  await expect(widget).not.toContainText(/fixture \/ work|STALE|sample\/repo/);
  await expect(widget.getByRole('button', { name: 'Read', exact: true })).toHaveCount(0);
  await expect(widget.locator('details')).toHaveCount(0);
  const first = widget.locator('.devdash-item').first();
  const link = first.locator('a');
  await expect(link).toHaveAttribute('href', 'https://example.com/items/1');
  await expect(link).toContainText('Fixture Assignee');
  expect(await first.evaluate(el => {
    const a = el.querySelector('a');
    const person = a.querySelector('.devdash-person').getBoundingClientRect();
    return a.getBoundingClientRect().width === el.getBoundingClientRect().width
      && document.elementFromPoint(person.left + 1, person.top + 1)?.closest('a') === a
      && getComputedStyle(el).backgroundColor !== getComputedStyle(el.nextElementSibling).backgroundColor;
  })).toBe(true);
  for (const [index, lines] of [[0, 2], [1, 1]]) {
    expect(await widget.locator('.devdash-title').nth(index).evaluate(el =>
      Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight))
    )).toBe(lines);
  }
  await page.screenshot({ path: testInfo.outputPath('devdash-compact.png') });
  const headerTop = (await refresh.boundingBox()).y;
  await region.focus();
  await page.keyboard.press('End');
  await expect.poll(() => region.evaluate(el => Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop))).toBeLessThan(2);
  expect(await region.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollWidth === el.clientWidth)).toBe(true);
  expect((await refresh.boundingBox()).y).toBe(headerTop);
  const top = await region.evaluate(el => el.scrollTop);
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(widget.locator('.devdash-item')).toHaveCount(17);
  await expect(widget.locator('.devdash-status')).toHaveText('17 of 17 cached matches loaded');
  expect(await region.evaluate((el, previousTop) =>
    Math.abs(el.scrollTop - Math.min(previousTop, el.scrollHeight - el.clientHeight)), top
  )).toBeLessThan(2);
  await expect(region).toBeFocused();
  await refresh.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Fixture sign-in required');
  await expect(widget.locator('.devdash-item')).toHaveCount(17);
  await expect(refresh).toBeFocused();
  const requests = await page.evaluate(() => window.devdashRequests);
  expect(requests[0]).toMatchObject({ command: 'get', cacheMode: 'adaptive', profile: 'fixture', query: 'work' });
  expect(requests[1].cursor).toBe('next-page');
  expect(requests[2]).toMatchObject({ command: 'refresh-start', profile: 'fixture', query: 'work' });
});

test('DevDash table remains usable in a narrow widget and layout persists', async ({ context, extensionId }, testInfo) => {
  const page = await context.newPage();
  await mockDevDash(page, [result([row('1'), row('2', 'ado', 'bug')])], [config({ view: 'table' })]);
  await openDashboard(page, extensionId);
  await expect(page.getByRole('columnheader')).toHaveCount(4);
  await page.setViewportSize({ width: 480, height: 800 });
  await expect(page.getByRole('region', { name: 'Query results' })).toBeVisible();
  const titleCell = page.getByRole('cell', { name: 'Fixture ado 2' });
  await expect.poll(() => titleCell.evaluate(el => {
    const box = el.getBoundingClientRect();
    return document.elementFromPoint(box.left + 5, box.top + 5)?.closest('a')?.getAttribute('href');
  })).toBe('https://example.com/items/2');
  await page.screenshot({ path: testInfo.outputPath('devdash-table-narrow.png'), fullPage: true });
  await page.reload();
  await expect(page.locator('.widget-devdash')).toHaveCount(1);
  await expect(page.getByRole('columnheader')).toHaveCount(4);
});

test('legacy work widgets retain identity and persist a credential-free migration', async ({ context, extensionId }) => {
  const page = await context.newPage();
  const widgets = ['adopr', 'adobugs', 'githubpr', 'githubissues', 'gerritcl', 'chromiumbug'].map((type, index) => ({
    id: `old-${type}`, type, x: index % 2 * 4, y: Math.floor(index / 2) * 3, width: 4, height: 3,
    data: { title: `Saved ${type}`, token: 'test-secret', gitcookieToken: 'test-cookie', query: 'old provider query' }
  }));
  await mockDevDash(page, [], widgets);
  await openDashboard(page, extensionId);
  await expect(page.locator('.widget')).toHaveCount(6);
  await expect(page.getByText('This widget now uses DevDash.', { exact: false })).toHaveCount(6);
  const stored = await page.evaluate(async () => ({
    local: JSON.parse(localStorage.getItem('hellodev-widgets')),
    sync: (await chrome.storage.sync.get('hellodev-widgets'))['hellodev-widgets']
  }));
  for (const layout of [stored.local, stored.sync]) {
    expect(layout.widgets.map(widget => widget.id)).toEqual(widgets.map(widget => widget.id));
    expect(JSON.stringify(layout)).not.toContain('test-secret');
    expect(JSON.stringify(layout)).not.toContain('test-cookie');
    expect(JSON.stringify(layout)).not.toContain('old provider query');
  }
});
