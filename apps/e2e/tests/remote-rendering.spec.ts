import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { patentNumber } from '@befreeman/content';
import { formatYearMonth } from '@befreeman/page-templates';
import { expect, loadBundle, test, waitForMounted, waitForShell } from './fixtures';

const bundle = loadBundle();
const newest = bundle.patents.slice(0, 3);
const external = !!process.env['E2E_BASE_URL'];
const newestRoles = bundle.roles.slice(0, 3);
const dates = (r: { start: string; end: string | null }) => `${formatYearMonth(r.start)} – ${formatYearMonth(r.end)}`;

/** Each category's top six skills by achievement count, ties in list order: the skills preview's ranking. */
const topSkills = bundle.skillCategories.map((c) => {
  const count = (id: string) => bundle.achievements.filter((a) => a.skills.includes(id)).length;
  return { category: c, ids: c.skills.map((id, i) => ({ id, i, n: count(id) })).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, 6).map((x) => x.id) };
});
const skill = (id: string) => bundle.skills.find((s) => s.id === id)!;

/** The ids a remote's client root shows, in order, once it has taken over. */
const liveIds = (page: import('@playwright/test').Page, name: string, selector: string, attr: string) =>
  page
    .locator(`[data-slot="${name}"] .bf-remote-host`)
    .locator(selector)
    .evaluateAll((els, a) => els.map((e) => e.getAttribute(a)), attr);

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

test.describe('remote-rendered timeline and skills without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the home page carries the timeline and skills previews the remotes rendered', async ({ page }) => {
    await page.goto('/');
    const timeline = page.locator('[data-slot="timeline"][data-view="summary"]');
    await expect(timeline.getByRole('heading', { level: 2, name: 'Timeline' })).toBeVisible();
    await expect(timeline.locator('[data-entity-id]')).toHaveCount(3);
    for (const r of newestRoles) {
      await expect(timeline.getByRole('link', { name: r.title, exact: true })).toHaveAttribute('href', `/timeline#${r.id}`);
      await expect(timeline.locator(`[data-entity-id="${r.id}"]`)).toContainText(dates(r));
    }
    await expect(timeline.getByRole('link', { name: 'See full timeline →' })).toHaveAttribute('href', '/timeline');

    const skills = page.locator('[data-slot="skills"][data-view="summary"]');
    await expect(skills.getByRole('heading', { level: 2, name: 'Skills' })).toBeVisible();
    for (const { category, ids } of topSkills) {
      const shown = skills.locator(`[data-category="${category.id}"] [data-entity-id]`);
      expect(await shown.evaluateAll((els) => els.map((e) => e.getAttribute('data-entity-id')))).toEqual(ids);
      for (const id of ids) await expect(skills.locator(`[data-entity-id="${id}"]`)).toContainText(`${skill(id).name}${skill(id).proficiency}/5`);
    }
    await expect(skills.getByRole('link', { name: 'Explore skills →' })).toHaveAttribute('href', '/skills');
  });

  test('/timeline carries every role with its title, company, dates and summary', async ({ page }) => {
    await page.goto('/timeline');
    const slot = page.locator('[data-slot="timeline"][data-view="page"]');
    await expect(slot.getByRole('heading', { level: 1, name: 'Timeline' })).toBeVisible();
    for (const r of bundle.roles) {
      const role = slot.locator(`li[data-entity-id="${r.id}"]`);
      for (const text of [r.title, r.company, dates(r), r.summary]) await expect(role).toContainText(text);
    }
  });

  test('/skills carries every skill with its proficiency', async ({ page }) => {
    await page.goto('/skills');
    const slot = page.locator('[data-slot="skills"][data-view="page"]');
    await expect(slot.getByRole('heading', { level: 1, name: 'Skills' })).toBeVisible();
    for (const s of bundle.skills) await expect(slot.locator(`button[data-skill="${s.id}"]`)).toContainText(`${s.name}${s.proficiency}/5`);
  });
});

test.describe('remote-rendered timeline and skills with JavaScript', () => {
  test('the home page loads none of the timeline or skills remotes’ scripts', async ({ page, consoleErrors }) => {
    const scripts: string[] = [];
    page.on('request', (r) => {
      if (/\/remotes\/(timeline|skills)\//.test(r.url()) && r.resourceType() === 'script') scripts.push(r.url());
    });
    await page.goto('/');
    await waitForShell(page);
    for (const name of ['timeline', 'skills']) {
      const slot = page.locator(`[data-slot="${name}"]`);
      await slot.scrollIntoViewIfNeeded();
      await expect(slot).toHaveAttribute('data-remote-state', 'static');
    }
    await page.waitForTimeout(500);
    expect(scripts).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('/timeline takes over with the same roles the server rendered', async ({ page, request, consoleErrors }) => {
    const html = await (await request.get('/timeline')).text();
    for (const r of bundle.roles) expect(html).toContain(`data-entity-id="${r.id}"`);
    await page.goto('/timeline');
    await waitForShell(page);
    await waitForMounted(page, 'timeline');
    const host = page.locator('[data-slot="timeline"] .bf-remote-host');
    await expect(host).toHaveCount(1);
    expect(await host.evaluate((el) => !!el.shadowRoot?.querySelector('[data-ssr]'))).toBe(false);
    expect(await liveIds(page, 'timeline', 'li[data-entity-id]', 'data-entity-id')).toEqual(bundle.roles.map((r) => r.id));
    expect(consoleErrors).toEqual([]);
  });

  test('/skills takes over with the same skills the server rendered', async ({ page, request, consoleErrors }) => {
    const html = await (await request.get('/skills')).text();
    for (const s of bundle.skills) expect(html).toContain(`data-skill="${s.id}"`);
    await page.goto('/skills');
    await waitForShell(page);
    await waitForMounted(page, 'skills');
    const host = page.locator('[data-slot="skills"] .bf-remote-host');
    await expect(host).toHaveCount(1);
    expect(await host.evaluate((el) => !!el.shadowRoot?.querySelector('[data-ssr]'))).toBe(false);
    expect(await liveIds(page, 'skills', 'button[data-skill]', 'data-skill')).toEqual(bundle.skillCategories.flatMap((c) => c.skills));
    expect(consoleErrors).toEqual([]);
  });

  test('navigating /timeline → / shows the server-rendered previews without mounting timeline or skills', async ({ page, consoleErrors }) => {
    await page.goto('/timeline');
    await waitForShell(page);
    await waitForMounted(page, 'timeline');
    const before = await page.evaluate(() => performance.getEntriesByType('navigation').length);
    await page.getByRole('navigation', { name: 'Primary' }).locator('a[href="/"]').first().click(); // the brand link
    await expect(page).toHaveURL('/');
    for (const [name, heading] of [['timeline', 'Timeline'], ['skills', 'Skills']] as const) {
      const slot = page.locator(`[data-slot="${name}"][data-view="summary"]`);
      await slot.scrollIntoViewIfNeeded();
      await expect(slot).toHaveAttribute('data-remote-state', 'static');
      expect(await slot.locator('.bf-remote-host').evaluate((el) => !!el.shadowRoot?.querySelector('[data-ssr]'))).toBe(true);
      await expect(slot.getByRole('heading', { level: 2, name: heading })).toBeVisible();
    }
    expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(before);
    expect(consoleErrors).toEqual([]);
  });

  test('a server-rendered card is the same height before and after the shared elements are defined', async ({ browser }) => {
    const role = bundle.roles[0]!;
    const card = (page: import('@playwright/test').Page) => page.locator(`[data-slot="timeline"] li[data-entity-id="${role.id}"] bf-card`);
    // Without ui.js, bf-card stays undefined and the remote's placeholder rule styles it.
    const plain = await browser.newPage();
    await plain.route('**/ui/**', (r) => r.abort());
    await plain.goto('/timeline');
    expect(await card(plain).evaluate((el) => el.matches(':not(:defined)'))).toBe(true);
    const undefinedHeight = (await card(plain).boundingBox())!.height;
    await plain.close();

    const live = await browser.newPage();
    await live.goto('/timeline');
    await waitForMounted(live, 'timeline');
    expect(await card(live).evaluate((el) => el.matches(':defined'))).toBe(true);
    const definedHeight = (await card(live).boundingBox())!.height;
    await live.close();
    expect(Math.abs(undefinedHeight - definedHeight)).toBeLessThanOrEqual(2);
  });
});

test.describe('a missing fragment', () => {
  test.skip(external, 'needs a local compose server with an override');
  const PORT = 4311;
  let server: ChildProcess;

  test.beforeAll(async () => {
    const overrides = {
      patents: { version: 'nofrag', entry: '/remotes/patents/nofrag/remoteEntry.js', type: 'module', scope: 'bf_patents', framework: 'svelte' },
      timeline: { version: 'nofrag', entry: '/remotes/timeline/nofrag/remoteEntry.js', type: 'module', scope: 'bf_timeline', framework: 'vue' },
      skills: { version: 'nofrag', entry: '/remotes/skills/nofrag/remoteEntry.js', type: 'script', scope: 'bf_skills', framework: 'react' },
    };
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

  for (const [name, path, selector, count] of [
    ['timeline', '/timeline', 'li[data-entity-id]', bundle.roles.length],
    ['skills', '/skills', 'button[data-skill]', bundle.skills.length],
  ] as const) {
    test(`still shows ${name} by mounting the remote client-side`, async ({ page }) => {
      const res = await page.goto(`http://localhost:${PORT}${path}`);
      expect(res?.headers()['x-bf-fragment-missing']).toBe(`${name}/page`);
      await waitForShell(page);
      const slot = page.locator(`[data-slot="${name}"]`);
      await expect(slot).toHaveAttribute('data-remote-state', 'mounted', { timeout: 15_000 });
      await expect(slot.locator(`.bf-remote-host ${selector}`)).toHaveCount(count);
    });
  }

  test('a home page missing its previews mounts them client-side', async ({ page }) => {
    const res = await page.goto(`http://localhost:${PORT}/`);
    expect(res?.headers()['x-bf-fragment-missing']).toContain('timeline/summary');
    await waitForShell(page);
    for (const name of ['timeline', 'skills']) {
      const slot = page.locator(`[data-slot="${name}"]`);
      await slot.scrollIntoViewIfNeeded();
      await expect(slot).toHaveAttribute('data-remote-state', 'mounted', { timeout: 15_000 });
      await expect(slot.getByRole('heading', { level: 2 })).toBeVisible();
    }
  });
});
