import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { patentNumber } from '@befreeman/content';
import { expect, loadBundle, test, waitForShell } from './fixtures';

const bundle = loadBundle();
const newest = bundle.patents.slice(0, 3);
const external = !!process.env['E2E_BASE_URL'];

test.describe('remote-rendered patents without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the home page carries the patents preview the remote rendered', async ({ page }) => {
    await page.goto('/');
    const preview = page.locator('[data-slot="patents"][data-view="summary"]');
    await expect(preview.getByRole('heading', { level: 2, name: 'Patents' })).toBeVisible();
    await expect(preview).toContainText(`${bundle.patents.length} issued U.S. patents`);
    for (const p of newest) {
      await expect(preview.getByRole('link', { name: p.title, exact: true })).toHaveAttribute('href', `/patents#${p.id}`);
      await expect(preview).toContainText(patentNumber(p.number));
    }
    await expect(preview.getByRole('link', { name: 'See all patents →' })).toHaveAttribute('href', '/patents');
  });
});

test.describe('remote-rendered patents with JavaScript', () => {
  test('the home page loads none of the patents remote’s scripts', async ({ page, consoleErrors }) => {
    const patentsScripts: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/remotes/patents/') && r.resourceType() === 'script') patentsScripts.push(r.url());
    });
    await page.goto('/');
    await waitForShell(page);
    const slot = page.locator('[data-slot="patents"]');
    await slot.scrollIntoViewIfNeeded();
    await expect(slot).toHaveAttribute('data-remote-state', 'static');
    await page.waitForTimeout(500);
    expect(patentsScripts).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('/patents takes over with the same facts the server rendered', async ({ page, request, consoleErrors }) => {
    const html = await (await request.get('/patents')).text();
    for (const p of bundle.patents) expect(html).toContain(`id="${p.id}"`);
    await page.goto('/patents');
    await waitForShell(page);
    const slot = page.locator('[data-slot="patents"]');
    await expect(slot).toHaveAttribute('data-remote-state', 'mounted', { timeout: 15_000 });
    const host = slot.locator('.bf-remote-host');
    await expect(host).toHaveCount(1);
    expect(await host.evaluate((el) => !!el.shadowRoot?.querySelector('[data-ssr]'))).toBe(false);
    const ids = await host.locator('[data-entity-id]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['entityId']));
    expect(ids).toEqual(bundle.patents.map((p) => p.id));
    expect(consoleErrors).toEqual([]);
  });

  test('navigating /patents → / shows the server-rendered preview without mounting patents', async ({ page, consoleErrors }) => {
    await page.goto('/patents');
    await waitForShell(page);
    await expect(page.locator('[data-slot="patents"]')).toHaveAttribute('data-remote-state', 'mounted', { timeout: 15_000 });
    const before = await page.evaluate(() => performance.getEntriesByType('navigation').length);
    await page.getByRole('navigation', { name: 'Primary' }).locator('a[href="/"]').first().click(); // the brand link
    await expect(page).toHaveURL('/');
    const slot = page.locator('[data-slot="patents"][data-view="summary"]');
    await slot.scrollIntoViewIfNeeded();
    await expect(slot).toHaveAttribute('data-remote-state', 'static');
    expect(await slot.locator('.bf-remote-host').evaluate((el) => !!el.shadowRoot?.querySelector('[data-ssr]'))).toBe(true);
    await expect(slot.getByRole('heading', { level: 2, name: 'Patents' })).toBeVisible();
    expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(before);
    expect(consoleErrors).toEqual([]);
  });
});

test.describe('a missing fragment', () => {
  test.skip(external, 'needs a local compose server with an override');
  const PORT = 4311;
  let server: ChildProcess;

  test.beforeAll(async () => {
    const overrides = { patents: { version: 'nofrag', entry: '/remotes/patents/nofrag/remoteEntry.js', type: 'module', scope: 'bf_patents', framework: 'svelte' } };
    server = spawn('pnpm', ['exec', 'tsx', 'src/compose-server.ts'], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: { ...process.env, PORT: String(PORT), BF_REMOTE_OVERRIDES: JSON.stringify(overrides) },
      stdio: 'ignore',
    });
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(`http://localhost:${PORT}/mfe-manifest.json`)).ok) return;
      } catch {
        // not up yet
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('override compose server did not start');
  });
  test.afterAll(() => {
    server?.kill();
  });

  test('still shows patents by mounting the remote client-side', async ({ page }) => {
    const res = await page.goto(`http://localhost:${PORT}/patents`);
    expect(res?.headers()['x-bf-fragment-missing']).toBe('patents/page');
    await waitForShell(page);
    const slot = page.locator('[data-slot="patents"]');
    await expect(slot).toHaveAttribute('data-remote-state', 'mounted', { timeout: 15_000 });
    await expect(slot.locator('.bf-remote-host [data-entity-id]')).toHaveCount(bundle.patents.length);
  });
});
