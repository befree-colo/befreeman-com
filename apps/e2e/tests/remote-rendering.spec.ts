import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { patentNumber } from '@befreeman/content';
import { formatYearMonth } from '@befreeman/page-templates';
import {
  expect,
  layoutShift,
  loadBundle,
  test,
  trackLayoutShift,
  waitForMounted,
  waitForRemotes,
  waitForShell,
} from './fixtures';

const bundle = loadBundle();
const newest = bundle.patents.slice(0, 3);
const external = !!process.env['E2E_BASE_URL'];
const newestRoles = bundle.roles.slice(0, 3);
const dates = (r: { start: string; end: string | null }) =>
  `${formatYearMonth(r.start)} – ${formatYearMonth(r.end)}`;

/** Each category's top six skills by achievement count, ties in list order: the skills preview's ranking. */
const topSkills = bundle.skillCategories.map((c) => {
  const count = (id: string) => bundle.achievements.filter((a) => a.skills.includes(id)).length;
  return {
    category: c,
    ids: c.skills
      .map((id, i) => ({ id, i, n: count(id) }))
      .sort((a, b) => b.n - a.n || a.i - b.i)
      .slice(0, 6)
      .map((x) => x.id),
  };
});
const skill = (id: string) => bundle.skills.find((s) => s.id === id)!;

/** An achievement with a case study, so its page has everything a detail page can show. */
const detailed = bundle.achievements.find((a) => a.caseStudy)!;

/** Every script requested from a remote, from now on. */
const remoteScripts = (page: import('@playwright/test').Page) => {
  const urls: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/remotes/') && r.resourceType() === 'script') urls.push(r.url());
  });
  return urls;
};

/** Go to the home page inside the app, so its summaries are fetched rather than already in the response. */
const goHome = async (page: import('@playwright/test').Page) => {
  await page.getByRole('navigation', { name: 'Primary' }).locator('a[href="/"]').first().click(); // the brand link
  await expect(page).toHaveURL('/');
};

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
      await expect(preview.getByRole('link', { name: p.title, exact: true })).toHaveAttribute(
        'href',
        `/patents#${p.id}`,
      );
      await expect(preview).toContainText(patentNumber(p.number));
    }
    await expect(preview.getByRole('link', { name: 'See all patents →' })).toHaveAttribute(
      'href',
      '/patents',
    );
  });
});

test.describe('remote-rendered patents with JavaScript', () => {
  test('the home page loads none of the patents remote’s scripts', async ({ page, consoleErrors }) => {
    const patentsScripts: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/remotes/patents/') && r.resourceType() === 'script')
        patentsScripts.push(r.url());
    });
    await page.goto('/');
    await waitForShell(page);
    const slot = page.locator('[data-slot="patents"]');
    await slot.scrollIntoViewIfNeeded();
    await expect(slot).toHaveAttribute('data-remote-state', 'summary');
    await page.waitForTimeout(500);
    expect(patentsScripts).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('/patents takes over with the same facts the server rendered', async ({
    page,
    request,
    consoleErrors,
  }) => {
    const html = await (await request.get('/patents')).text();
    for (const p of bundle.patents) expect(html).toContain(`id="${p.id}"`);
    await page.goto('/patents');
    await waitForShell(page);
    const slot = page.locator('[data-slot="patents"]');
    await expect(slot).toHaveAttribute('data-remote-state', 'mounted', { timeout: 15_000 });
    const host = slot.locator('.bf-remote-host');
    await expect(host).toHaveCount(1);
    expect(await host.evaluate((el) => !!el.shadowRoot?.querySelector('[data-ssr]'))).toBe(false);
    const ids = await host
      .locator('[data-entity-id]')
      .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['entityId']));
    expect(ids).toEqual(bundle.patents.map((p) => p.id));
    expect(consoleErrors).toEqual([]);
  });

  test('navigating /patents → / shows the server-rendered preview without mounting patents', async ({
    page,
    consoleErrors,
  }) => {
    await page.goto('/patents');
    await waitForShell(page);
    await expect(page.locator('[data-slot="patents"]')).toHaveAttribute('data-remote-state', 'mounted', {
      timeout: 15_000,
    });
    const before = await page.evaluate(() => performance.getEntriesByType('navigation').length);
    await page.getByRole('navigation', { name: 'Primary' }).locator('a[href="/"]').first().click(); // the brand link
    await expect(page).toHaveURL('/');
    const slot = page.locator('[data-slot="patents"][data-view="summary"]');
    await slot.scrollIntoViewIfNeeded();
    await expect(slot).toHaveAttribute('data-remote-state', 'summary');
    expect(
      await slot.locator('.bf-remote-host').evaluate((el) => !!el.shadowRoot?.querySelector('[data-ssr]')),
    ).toBe(true);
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
      await expect(timeline.getByRole('link', { name: r.title, exact: true })).toHaveAttribute(
        'href',
        `/timeline#${r.id}`,
      );
      await expect(timeline.locator(`[data-entity-id="${r.id}"]`)).toContainText(dates(r));
    }
    await expect(timeline.getByRole('link', { name: 'See full timeline →' })).toHaveAttribute(
      'href',
      '/timeline',
    );

    const skills = page.locator('[data-slot="skills"][data-view="summary"]');
    await expect(skills.getByRole('heading', { level: 2, name: 'Skills' })).toBeVisible();
    for (const { category, ids } of topSkills) {
      const shown = skills.locator(`[data-category="${category.id}"] [data-entity-id]`);
      expect(await shown.evaluateAll((els) => els.map((e) => e.getAttribute('data-entity-id')))).toEqual(ids);
      for (const id of ids)
        await expect(skills.locator(`[data-entity-id="${id}"]`)).toContainText(
          `${skill(id).name}${skill(id).proficiency}/5`,
        );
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
    for (const s of bundle.skills)
      await expect(slot.locator(`button[data-skill="${s.id}"]`)).toContainText(`${s.name}${s.proficiency}/5`);
  });
});

test.describe('remote-rendered timeline and skills with JavaScript', () => {
  test('the home page loads none of the timeline or skills remotes’ scripts', async ({
    page,
    consoleErrors,
  }) => {
    const scripts: string[] = [];
    page.on('request', (r) => {
      if (/\/remotes\/(timeline|skills)\//.test(r.url()) && r.resourceType() === 'script')
        scripts.push(r.url());
    });
    await page.goto('/');
    await waitForShell(page);
    for (const name of ['timeline', 'skills']) {
      const slot = page.locator(`[data-slot="${name}"]`);
      await slot.scrollIntoViewIfNeeded();
      await expect(slot).toHaveAttribute('data-remote-state', 'summary');
    }
    await page.waitForTimeout(500);
    expect(scripts).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('/timeline takes over with the same roles the server rendered', async ({
    page,
    request,
    consoleErrors,
  }) => {
    const html = await (await request.get('/timeline')).text();
    for (const r of bundle.roles) expect(html).toContain(`data-entity-id="${r.id}"`);
    await page.goto('/timeline');
    await waitForShell(page);
    await waitForMounted(page, 'timeline');
    const host = page.locator('[data-slot="timeline"] .bf-remote-host');
    await expect(host).toHaveCount(1);
    expect(await host.evaluate((el) => !!el.shadowRoot?.querySelector('[data-ssr]'))).toBe(false);
    expect(await liveIds(page, 'timeline', 'li[data-entity-id]', 'data-entity-id')).toEqual(
      bundle.roles.map((r) => r.id),
    );
    expect(consoleErrors).toEqual([]);
  });

  test('/skills takes over with the same skills the server rendered', async ({
    page,
    request,
    consoleErrors,
  }) => {
    const html = await (await request.get('/skills')).text();
    for (const s of bundle.skills) expect(html).toContain(`data-skill="${s.id}"`);
    await page.goto('/skills');
    await waitForShell(page);
    await waitForMounted(page, 'skills');
    const host = page.locator('[data-slot="skills"] .bf-remote-host');
    await expect(host).toHaveCount(1);
    expect(await host.evaluate((el) => !!el.shadowRoot?.querySelector('[data-ssr]'))).toBe(false);
    expect(await liveIds(page, 'skills', 'button[data-skill]', 'data-skill')).toEqual(
      bundle.skillCategories.flatMap((c) => c.skills),
    );
    expect(consoleErrors).toEqual([]);
  });

  test('navigating /timeline → / shows the server-rendered previews without mounting timeline or skills', async ({
    page,
    consoleErrors,
  }) => {
    await page.goto('/timeline');
    await waitForShell(page);
    await waitForMounted(page, 'timeline');
    const before = await page.evaluate(() => performance.getEntriesByType('navigation').length);
    await page.getByRole('navigation', { name: 'Primary' }).locator('a[href="/"]').first().click(); // the brand link
    await expect(page).toHaveURL('/');
    for (const [name, heading] of [
      ['timeline', 'Timeline'],
      ['skills', 'Skills'],
    ] as const) {
      const slot = page.locator(`[data-slot="${name}"][data-view="summary"]`);
      await slot.scrollIntoViewIfNeeded();
      await expect(slot).toHaveAttribute('data-remote-state', 'summary');
      expect(
        await slot.locator('.bf-remote-host').evaluate((el) => !!el.shadowRoot?.querySelector('[data-ssr]')),
      ).toBe(true);
      await expect(slot.getByRole('heading', { level: 2, name: heading })).toBeVisible();
    }
    expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(before);
    expect(consoleErrors).toEqual([]);
  });

  test('a server-rendered card is the same height before and after the shared elements are defined', async ({
    browser,
  }) => {
    const role = bundle.roles[0]!;
    const card = (page: import('@playwright/test').Page) =>
      page.locator(`[data-slot="timeline"] li[data-entity-id="${role.id}"] bf-card`);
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

test.describe('remote-rendered achievements without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the home page carries every featured achievement with its link', async ({ page }) => {
    await page.goto('/');
    const summary = page.locator('[data-slot="achievements"][data-view="summary"]');
    await expect(summary.getByRole('heading', { level: 2, name: 'Achievements' })).toBeVisible();
    const featured = bundle.achievements.filter((a) => a.featured);
    await expect(summary.locator('[data-entity-id]')).toHaveCount(featured.length);
    for (const a of featured) {
      const card = summary.locator(`[data-entity-id="${a.id}"]`);
      await expect(card.getByRole('link')).toHaveAttribute('href', `/achievements/${a.id}`);
      await expect(card.getByRole('heading', { level: 3, name: a.title, exact: true })).toBeVisible();
      await expect(card).toContainText(a.summary);
    }
    await expect(summary.getByRole('link', { name: 'See all achievements →' })).toHaveAttribute(
      'href',
      '/achievements',
    );
  });

  test('/achievements lists and links every achievement, with no filters that can’t work', async ({
    page,
  }) => {
    await page.goto('/achievements');
    const slot = page.locator('[data-slot="achievements"][data-view="page"]');
    await expect(slot.getByRole('heading', { level: 1, name: 'Achievements' })).toBeVisible();
    await expect(slot.locator('li[data-entity-id]')).toHaveCount(bundle.achievements.length);
    for (const a of bundle.achievements) {
      await expect(slot.getByRole('link', { name: a.title, exact: true })).toHaveAttribute(
        'href',
        `/achievements/${a.id}`,
      );
    }
    await expect(slot.getByRole('group', { name: 'Filter achievements' })).toHaveCount(0);
    for (const held of await slot.getByTestId('filter-placeholder').all()) await expect(held).toBeHidden();
  });

  test('/achievements/<id> carries the summary, impact and case study', async ({ page }) => {
    await page.goto(`/achievements/${detailed.id}`);
    const slot = page.locator('[data-slot="achievements"][data-view="page"]');
    await expect(slot.getByRole('heading', { level: 1, name: detailed.title })).toBeVisible();
    await expect(slot.getByText(detailed.summary, { exact: true })).toBeVisible();
    for (const i of detailed.impact) await expect(slot.getByText(i, { exact: true })).toBeVisible();
    const study = bundle.caseStudies.find((c) => c.id === detailed.caseStudy)!;
    await expect(slot.getByTestId('case-study')).toContainText(study.title);
    await expect(slot.getByTestId('case-study')).toContainText(study.summary);
  });

  test('an empty section shows no placeholder that would never resolve', async ({ page }) => {
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() !== 'document') return route.continue();
      const res = await route.fetch();
      // Drop the timeline's fragment from the response, as the Worker leaves it when storage has none.
      const html = (await res.text()).replace(
        /(<div[^>]*data-slot="timeline"[^>]*>)[\s\S]*?<\/template>\s*<\/div>/,
        '$1',
      );
      await route.fulfill({ response: res, body: html });
    });
    await page.goto('/');
    const slot = page.locator('[data-slot="timeline"]');
    await expect(slot.locator('.bf-remote-host')).toHaveCount(0);
    expect(await slot.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('none');
  });
});

test.describe('the home page is composed of published summaries', () => {
  const SECTIONS = ['achievements', 'timeline', 'skills', 'patents'] as const;

  test('a direct visit loads no remote script and no content bundle', async ({ page, consoleErrors }) => {
    const scripts = remoteScripts(page);
    const content: string[] = [];
    page.on('request', (r) => {
      if (new URL(r.url()).pathname.startsWith('/content/')) content.push(r.url());
    });
    await page.goto('/');
    await waitForShell(page);
    for (const name of SECTIONS) {
      const slot = page.locator(`[data-slot="${name}"]`);
      await slot.scrollIntoViewIfNeeded();
      await expect(slot).toHaveAttribute('data-remote-state', 'summary');
    }
    await page.waitForTimeout(500);
    expect(scripts).toEqual([]);
    expect(content).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  for (const width of [1280, 390]) {
    test(`a slow summary shows its placeholder while the others appear, without moving the page (${width}px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await trackLayoutShift(page);
      let answer = () => {};
      const held = new Promise<void>((r) => (answer = r));
      await page.route('**/fragments/achievements/**/summary.html', async (route) => {
        await held;
        await route.continue();
      });
      await page.goto('/skills');
      await waitForShell(page);
      await waitForMounted(page, 'skills');
      await page.waitForTimeout(500);
      const before = await layoutShift(page);

      await goHome(page);
      const slow = page.locator('[data-slot="achievements"]');
      for (const name of ['timeline', 'skills', 'patents']) {
        await expect(page.locator(`[data-slot="${name}"]`)).toHaveAttribute('data-remote-state', 'summary');
      }
      await expect(slow).toHaveAttribute('aria-busy', 'true');
      expect(await slow.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('""');
      await expect(page.locator('[data-page-status]')).toHaveText('Loading…');
      // Past the 500ms in which the browser excuses shifts after a click, so one here would count.
      await page.waitForTimeout(600);

      answer();
      await expect(slow).toHaveAttribute('data-remote-state', 'summary');
      await expect(slow.getByRole('heading', { level: 2, name: 'Achievements' })).toBeVisible();
      await expect(slow).not.toHaveAttribute('aria-busy');
      await expect(page.locator('[data-page-status]')).toHaveText('');
      await page.waitForTimeout(300);
      expect((await layoutShift(page)) - before).toBeLessThanOrEqual(0.1);
    });
  }

  test('a failed summary shows an error in its section only, and “Try again” brings it back', async ({
    page,
  }) => {
    const blocked = '**/fragments/achievements/**/summary.html';
    await page.route(blocked, (route) => route.abort());
    await page.goto('/skills');
    await waitForShell(page);
    await waitForMounted(page, 'skills');
    const scripts = remoteScripts(page);
    await goHome(page);

    const slot = page.locator('[data-slot="achievements"]');
    await expect(slot).toHaveAttribute('data-remote-state', 'failed');
    await expect(slot).toContainText('Achievements couldn’t be loaded.');
    for (const name of ['timeline', 'skills', 'patents']) {
      await expect(page.locator(`[data-slot="${name}"]`)).toHaveAttribute('data-remote-state', 'summary');
    }
    await expect(page.locator('.bf-slot-error')).toHaveCount(1);
    const retry = slot.getByRole('button', { name: 'Try again to load Achievements' });

    await retry.click(); // still blocked: the error comes back, with focus on its button
    await expect(slot).toHaveAttribute('data-remote-state', 'failed');
    await expect(retry).toBeFocused();

    await page.unroute(blocked);
    await retry.click();
    await expect(slot).toHaveAttribute('data-remote-state', 'summary');
    await expect(slot).toBeFocused();
    await expect(slot.getByRole('heading', { level: 2, name: 'Achievements' })).toBeVisible();
    await expect(page.locator('.bf-slot-error')).toHaveCount(0);
    expect(scripts).toEqual([]);
  });

  test('a failed summary’s link opens the section’s own page', async ({ page }) => {
    await page.route('**/fragments/achievements/**/summary.html', (route) => route.abort());
    await page.goto('/skills');
    await waitForShell(page);
    await goHome(page);
    await page
      .locator('[data-slot="achievements"]')
      .getByRole('link', { name: 'Open the Achievements page' })
      .click();
    await expect(page).toHaveURL('/achievements');
    await waitForMounted(page, 'achievements');
    await expect(page.locator('[data-slot="achievements"] li[data-entity-id]')).toHaveCount(
      bundle.achievements.length,
    );
  });
});

test.describe('remote-rendered achievements with JavaScript', () => {
  for (const width of [1280, 390]) {
    test(`the list and a detail page take over with the same facts and no visible jump (${width}px)`, async ({
      page,
      request,
      consoleErrors,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await trackLayoutShift(page);
      const html = await (await request.get('/achievements')).text();
      for (const a of bundle.achievements) expect(html).toContain(`data-entity-id="${a.id}"`);
      for (const path of ['/achievements', `/achievements/${detailed.id}`]) {
        await page.goto(path);
        await waitForShell(page);
        await waitForMounted(page, 'achievements');
        const host = page.locator('[data-slot="achievements"] .bf-remote-host');
        await expect(host).toHaveCount(1);
        expect(await host.evaluate((el) => !!el.shadowRoot?.querySelector('[data-ssr]'))).toBe(false);
        await page.waitForTimeout(800); // let late shifts settle
        expect(await layoutShift(page), path).toBeLessThanOrEqual(0.1);
        if (path === '/achievements') {
          expect(await liveIds(page, 'achievements', 'li[data-entity-id]', 'data-entity-id')).toEqual(
            bundle.achievements.map((a) => a.id),
          );
        } else {
          for (const fact of [detailed.summary, ...detailed.impact])
            await expect(host.getByText(fact, { exact: true })).toBeVisible();
        }
      }
      expect(consoleErrors).toEqual([]);
    });
  }

  test('navigating list → detail → home shows each page’s own fragment', async ({ page, consoleErrors }) => {
    const fragments: string[] = [];
    page.on('request', (r) => {
      const m = /\/fragments\/achievements\/[^/]+\/[^/]+\/(.+)\.html$/.exec(new URL(r.url()).pathname);
      if (m) fragments.push(m[1]!);
    });
    await page.goto('/achievements');
    await waitForShell(page);
    await waitForMounted(page, 'achievements');
    const slot = page.locator('[data-slot="achievements"]');
    await slot
      .locator(`li[data-entity-id="${detailed.id}"]`)
      .getByRole('link', { name: detailed.title })
      .click();
    await expect(page).toHaveURL(`/achievements/${detailed.id}`);
    await waitForMounted(page, 'achievements');
    await expect(slot.getByRole('heading', { level: 1, name: detailed.title })).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(`^${detailed.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    await goHome(page);
    await expect(slot).toHaveAttribute('data-remote-state', 'summary');
    await expect(slot.getByRole('heading', { level: 2, name: 'Achievements' })).toBeVisible();
    expect(fragments).toEqual([`page/${detailed.id}`, 'summary']);
    expect(consoleErrors).toEqual([]);
  });

  test('an unknown achievement says so, and is not reported as a remote failure', async ({ page }) => {
    const failures: string[] = [];
    page.on('console', (m) => {
      if (m.text().includes('[shell] remote')) failures.push(m.text());
    });
    await page.goto('/achievements');
    await waitForShell(page);
    await waitForMounted(page, 'achievements');
    await page.evaluate(() => {
      const t = (window as unknown as { __befreemanBus__: { target: EventTarget } }).__befreemanBus__.target;
      t.dispatchEvent(
        new CustomEvent('bf:nav:request', {
          detail: { v: 1, name: 'nav:request', payload: { path: '/achievements/no-such-thing' } },
        }),
      );
    });
    await expect(page).toHaveURL('/achievements/no-such-thing');
    await waitForMounted(page, 'achievements');
    await expect(
      page
        .locator('[data-slot="achievements"]')
        .getByRole('heading', { level: 1, name: 'Achievement not found' }),
    ).toBeVisible();
    expect(failures).toEqual([]);
  });

  for (const width of [1280, 390]) {
    test(`cards and chips keep their size when the shared elements are defined (${width}px)`, async ({
      browser,
    }) => {
      const id = detailed.id;
      const measure = async (path: string, selector: string, ui: boolean) => {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        if (!ui) await page.route('**/ui/**', (r) => r.abort());
        await page.goto(path);
        if (ui) await waitForRemotes(page);
        await page.evaluate(() => document.fonts.ready);
        const sizes = await page.locator(`[data-slot="achievements"] ${selector}`).evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return [r.width, r.height];
          }),
        );
        await page.close();
        return sizes;
      };
      for (const [path, selector] of [
        ['/achievements', 'li[data-entity-id] > bf-card'],
        ['/achievements', 'li[data-entity-id] bf-chip'],
        // On a detail page the chips are inline in a link, so compare the items they size.
        [`/achievements/${id}`, '[data-testid="technologies"] > li'],
        [`/achievements/${id}`, '[data-testid="case-study"] > bf-card'],
      ] as const) {
        const before = await measure(path, selector, false);
        const after = await measure(path, selector, true);
        expect(before.length, selector).toBeGreaterThan(0);
        expect(after.length, selector).toBe(before.length);
        before.forEach(([w, h], i) => {
          expect(Math.abs(w! - after[i]![0]!), `${selector} ${i} width`).toBeLessThanOrEqual(2);
          expect(Math.abs(h! - after[i]![1]!), `${selector} ${i} height`).toBeLessThanOrEqual(2);
        });
      }
    });
  }
});

test.describe('a missing fragment', () => {
  test.skip(external, 'needs a local compose server with an override');
  const PORT = 4311;
  let server: ChildProcess;

  test.beforeAll(async () => {
    const overrides = {
      achievements: {
        version: 'nofrag',
        entry: '/remotes/achievements/nofrag/remoteEntry.js',
        type: 'module',
        scope: 'bf_achievements',
        framework: 'angular',
      },
      patents: {
        version: 'nofrag',
        entry: '/remotes/patents/nofrag/remoteEntry.js',
        type: 'module',
        scope: 'bf_patents',
        framework: 'svelte',
      },
      timeline: {
        version: 'nofrag',
        entry: '/remotes/timeline/nofrag/remoteEntry.js',
        type: 'module',
        scope: 'bf_timeline',
        framework: 'vue',
      },
      skills: {
        version: 'nofrag',
        entry: '/remotes/skills/nofrag/remoteEntry.js',
        type: 'script',
        scope: 'bf_skills',
        framework: 'react',
      },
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

  test('still shows an achievement by mounting the remote client-side', async ({ page }) => {
    const res = await page.goto(`http://localhost:${PORT}/achievements/${detailed.id}`);
    expect(res?.headers()['x-bf-fragment-missing']).toBe(`achievements/page/${detailed.id}`);
    await waitForShell(page);
    await waitForMounted(page, 'achievements');
    await expect(
      page.locator('[data-slot="achievements"]').getByRole('heading', { level: 1, name: detailed.title }),
    ).toBeVisible();
  });

  test('a home page missing its summaries shows an error in each section and loads no remote', async ({
    page,
  }) => {
    const scripts = remoteScripts(page);
    const res = await page.goto(`http://localhost:${PORT}/`);
    expect(res?.headers()['x-bf-fragment-missing']).toBe(
      'achievements/summary,timeline/summary,skills/summary,patents/summary',
    );
    await waitForShell(page);
    for (const name of ['Achievements', 'Timeline', 'Skills', 'Patents']) {
      const slot = page.locator(`[data-slot="${name.toLowerCase()}"]`);
      await expect(slot).toHaveAttribute('data-remote-state', 'failed');
      await expect(slot.getByRole('button', { name: `Try again to load ${name}` })).toBeVisible();
      await expect(slot.getByRole('link', { name: `Open the ${name} page` })).toHaveAttribute(
        'href',
        `/${name.toLowerCase()}`,
      );
    }
    await page.waitForTimeout(500);
    expect(scripts).toEqual([]);
  });
});
