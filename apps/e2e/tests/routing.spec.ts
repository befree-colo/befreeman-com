import { expect, loadBundle, test, topTechs, waitForShell } from './fixtures';

const bundle = loadBundle();
const achievement = bundle.achievements.find((a) => a.caseStudy) ?? bundle.achievements[0]!;

/** Pre-create the page bus so we can record every event the shell publishes from the start. */
const recordBus = () => {
  const target = new EventTarget();
  const w = window as unknown as {
    __befreemanBus__: unknown;
    __events: { name: string; payload: unknown }[];
  };
  w.__events = [];
  w.__befreemanBus__ = { target, diagnostics: true };
  for (const name of ['route:changed', 'remote:error', 'nav:request']) {
    target.addEventListener(`bf:${name}`, (e) =>
      w.__events.push({ name, payload: (e as CustomEvent).detail.payload }),
    );
  }
};
const events = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { __events: { name: string; payload: unknown }[] }).__events);

test.describe('shell routing', () => {
  test('deep link to an achievement hands the sub-path to the achievements remote', async ({
    page,
    request,
    consoleErrors,
  }) => {
    // The page arrives with the remote's own render of this achievement, not the list.
    const html = await (await request.get(`/achievements/${achievement.id}`)).text();
    expect(html).toContain(`data-entity-id="${achievement.id}"`);
    expect(html).not.toContain('data-testid="achievement-list"');
    await page.addInitScript(recordBus);
    await page.goto(`/achievements/${achievement.id}`);
    await waitForShell(page);
    await expect(page.locator('[data-slot="achievements"]')).toHaveAttribute('data-remote-state', 'mounted');
    await expect(page.locator('[data-slot="achievements"] h1')).toHaveText(achievement.title);
    await expect(page.locator('main [data-slot]')).toHaveCount(1);
    expect(await events(page)).toContainEqual({
      name: 'route:changed',
      payload: { path: `/achievements/${achievement.id}`, subPath: achievement.id, owner: 'achievements' },
    });
    expect(consoleErrors).toEqual([]);
  });

  test('the Patents nav link mounts the Svelte patents remote client-side', async ({
    page,
    consoleErrors,
  }) => {
    await page.addInitScript(recordBus);
    await page.goto('/');
    await waitForShell(page);
    const before = await page.evaluate(() => performance.getEntriesByType('navigation').length);
    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Patents' }).click();
    await expect(page).toHaveURL('/patents');
    await expect(page.getByRole('heading', { level: 1, name: 'Patents' })).toBeVisible();
    await expect(page).toHaveTitle(/^Patents · /);
    const slot = page.locator('[data-slot="patents"]');
    await expect(slot).toHaveAttribute('data-remote-state', 'mounted');
    await expect(slot).toHaveAttribute('data-remote-framework', 'svelte');
    await expect(page.locator('main [data-slot]')).toHaveCount(1);
    // The live list (inside the remote's shadow root) shows every patent.
    await expect(slot.locator('[data-testid="patents"] > li')).toHaveCount(bundle.patents.length);
    expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(before); // no reload
    expect(await events(page)).toContainEqual({
      name: 'route:changed',
      payload: { path: '/patents', subPath: '', owner: 'patents' },
    });
    expect(consoleErrors).toEqual([]);
  });

  test('React → Svelte → React navigation mounts and unmounts cleanly', async ({ page, consoleErrors }) => {
    await page.goto('/skills');
    await waitForShell(page);
    const nav = page.getByRole('navigation', { name: 'Primary' });
    const hosts = () => page.locator('main .bf-remote-host');
    await expect(page.locator('[data-slot="skills"]')).toHaveAttribute('data-remote-state', 'mounted');

    await nav.getByRole('link', { name: 'Patents' }).click();
    await expect(page.locator('[data-slot="patents"]')).toHaveAttribute('data-remote-state', 'mounted');
    await expect(page.locator('[data-slot="skills"]')).toHaveCount(0);
    await expect(hosts()).toHaveCount(1);

    await nav.getByRole('link', { name: 'Skills' }).click();
    await expect(page.locator('[data-slot="skills"]')).toHaveAttribute('data-remote-state', 'mounted');
    await expect(page.locator('[data-slot="patents"]')).toHaveCount(0);
    await expect(hosts()).toHaveCount(1);
    // The skills remote still renders its own content after the Svelte remote left.
    await expect(page.locator('[data-slot="skills"] .bf-remote-host')).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test('no remote mounts before the shared ui components are defined', async ({ page }) => {
    await page.route('**/ui/**', async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    // Sample from the first byte: by the load event the delayed ui.js may already be defined.
    await page.goto('/skills', { waitUntil: 'commit' });
    const samples: { defined: boolean; hosts: number }[] = [];
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      samples.push(
        await page.evaluate(() => ({
          defined: !!customElements.get('bf-button'),
          // The server root ([data-ssr]) arrives with the page; a client root appears only once the remote mounts.
          hosts: [...document.querySelectorAll('main .bf-remote-host')].filter((h) =>
            h.shadowRoot?.querySelector('.bf-remote-root:not([data-ssr])'),
          ).length,
        })),
      );
      if (samples.at(-1)!.hosts > 0) break;
      await page.waitForTimeout(100);
    }
    expect(samples.some((s) => !s.defined)).toBe(true); // we really observed the gap
    expect(samples.every((s) => s.defined || s.hosts === 0)).toBe(true);
    await expect(page.locator('[data-slot="skills"]')).toHaveAttribute('data-remote-state', 'mounted');
  });

  test('navigating before the first page finished mounting mounts each remote once', async ({
    page,
    consoleErrors,
  }) => {
    await page.addInitScript(recordBus);
    await page.route('**/ui/**', async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await page.goto('/');
    // The router is live once the first route:changed is published, while the shell still waits for the ui components.
    await expect.poll(async () => (await events(page)).some((e) => e.name === 'route:changed')).toBe(true);
    expect(await page.evaluate(() => !!customElements.get('bf-button'))).toBe(false);
    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Patents' }).click();
    await expect(page).toHaveURL('/patents');
    await waitForShell(page);
    await expect(page.locator('[data-slot="patents"]')).toHaveAttribute('data-remote-state', 'mounted');
    await page.waitForTimeout(500); // let any superseded navigation finish what it would do
    await expect(page.locator('main .bf-remote-host')).toHaveCount(1);
    expect(consoleErrors).toEqual([]);
  });

  test('client-side navigation re-renders the view and publishes route:changed', async ({ page }) => {
    await page.addInitScript(recordBus);
    await page.goto('/');
    await waitForShell(page);
    const before = await page.evaluate(() => performance.getEntriesByType('navigation').length);
    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Timeline' }).click();
    await expect(page).toHaveURL('/timeline');
    await expect(page.getByRole('heading', { level: 1, name: 'Timeline' })).toBeVisible();
    await expect(page).toHaveTitle(/Career timeline/);
    await expect(page.locator('[data-slot="timeline"]')).toHaveAttribute('data-remote-state', 'mounted');
    expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(before); // no reload
    expect(await events(page)).toContainEqual({
      name: 'route:changed',
      payload: { path: '/timeline', subPath: '', owner: 'timeline' },
    });

    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { level: 1, name: bundle.profile.name })).toBeVisible();
  });

  test('a remote can request navigation through the bus; the shell performs it', async ({ page }) => {
    await page.goto('/');
    await waitForShell(page);
    await page.evaluate(() => {
      const t = (window as unknown as { __befreemanBus__: { target: EventTarget } }).__befreemanBus__.target;
      t.dispatchEvent(
        new CustomEvent('bf:nav:request', {
          detail: { v: 1, name: 'nav:request', payload: { path: '/skills' } },
        }),
      );
    });
    await expect(page).toHaveURL('/skills');
    await expect(page.locator('[data-slot="skills"]')).toHaveAttribute('data-remote-state', 'mounted');
  });
});

test.describe('achievements remote (Angular) in the composed site', () => {
  test('a deep link renders the achievement in the live remote, styled inside its shadow root', async ({
    page,
    consoleErrors,
  }) => {
    await page.goto(`/achievements/${achievement.id}`);
    await waitForShell(page);
    const live = page.locator('.bf-remote-host[data-remote="achievements"]');
    await expect(live.getByRole('heading', { level: 1, name: achievement.title })).toBeVisible();
    await expect(live.getByTestId('impact')).toContainText(achievement.impact[0]!);
    // Tailwind utility from the adopted sheet applies inside the shadow root.
    const h1Font = await live
      .getByRole('heading', { level: 1 })
      .evaluate((el) => getComputedStyle(el).fontFamily);
    expect(h1Font).toContain('Space Grotesk');
    expect(consoleErrors).toEqual([]);
  });

  test('technology filters update the list and the URL without a reload', async ({ page }) => {
    await page.goto('/achievements');
    await waitForShell(page);
    const live = page.locator('.bf-remote-host[data-remote="achievements"]');
    const top = topTechs(bundle);
    const tech = top[0]!;
    const other = top[1]!;
    const chip = live.getByRole('button', { name: tech.label, exact: true });
    await chip.click();
    await expect(page).toHaveURL(`/achievements?tech=${tech.id}`);
    const count = bundle.achievements.filter((a) => a.skills.includes(tech.id)).length;
    await expect(live.getByTestId('result-count')).toHaveText(
      `Showing ${count} of ${bundle.achievements.length} achievements`,
    );
    await expect(chip).toHaveAttribute('aria-pressed', 'true');

    // A second technology widens the list to achievements with either, kept in the URL with a literal comma.
    await live.getByRole('button', { name: other.label, exact: true }).click();
    await expect(page).toHaveURL(`/achievements?tech=${tech.id},${other.id}`);
    const either = bundle.achievements.filter(
      (a) => a.skills.includes(tech.id) || a.skills.includes(other.id),
    ).length;
    await expect(live.getByTestId('result-count')).toHaveText(
      `Showing ${either} of ${bundle.achievements.length} achievements`,
    );
  });

  test('the More technologies panel opens, searches, and closes with Escape', async ({ page }) => {
    await page.goto('/achievements');
    await waitForShell(page);
    const live = page.locator('.bf-remote-host[data-remote="achievements"]');
    const more = live.getByRole('button', { name: 'More technologies', exact: true });
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    const search = live.getByRole('searchbox', { name: 'Search technologies' });
    await expect(search).toBeFocused();
    const top = new Set(topTechs(bundle).map((t) => t.id));
    const used = bundle.skills.filter(
      (s) => !top.has(s.id) && bundle.achievements.some((a) => a.skills.includes(s.id)),
    );
    const outside = used[0]!;
    await search.fill(outside.name);
    const outsideCount = bundle.achievements.filter((a) => a.skills.includes(outside.id)).length;
    const outsideLabel = `${outside.name}, ${outsideCount} ${outsideCount === 1 ? 'achievement' : 'achievements'}`;
    // The picker's panel is in its shadow root; Playwright's locators pierce it.
    await live
      .locator('bf-chip-picker #panel')
      .getByRole('button', { name: outsideLabel, exact: true })
      .click();
    await expect(page).toHaveURL(`/achievements?tech=${outside.id}`);
    await page.keyboard.press('Escape');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(more).toBeFocused();
    await expect(live.locator('bf-chip-picker #panel')).toHaveCount(0);
    await expect(live.getByRole('button', { name: `Remove ${outside.name}`, exact: true })).toBeVisible();
  });
});
