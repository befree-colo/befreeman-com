import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test as base, expect } from '@playwright/test';
import type { CareerContentBundle } from '@befreeman/content';

const dist = fileURLToPath(new URL('../../../dist/', import.meta.url));

export function loadBundle(): CareerContentBundle {
  const latest = JSON.parse(readFileSync(`${dist}libs/content/content.latest.json`, 'utf8')) as {
    file: string;
  };
  return JSON.parse(readFileSync(`${dist}libs/content/${latest.file}`, 'utf8')) as CareerContentBundle;
}

/**
 * The achievements filter's short list: used technologies by achievement count (descending), ties in skills
 * list order, the first 8. Each chip's accessible name is `<name>, <count> achievements` (`achievement` for one).
 */
export function topTechs(
  bundle: CareerContentBundle,
): { id: string; name: string; count: number; label: string }[] {
  const count = (id: string) => bundle.achievements.filter((a) => a.skills.includes(id)).length;
  return bundle.skills
    .map((s) => ({ id: s.id, name: s.name, count: count(s.id) }))
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((t) => ({ ...t, label: `${t.name}, ${t.count} ${t.count === 1 ? 'achievement' : 'achievements'}` }));
}

/** Collects console errors and page errors; tests assert it stays empty. */
export const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(String(e)));
    await use(errors);
  },
});

export async function waitForShell(page: import('@playwright/test').Page): Promise<void> {
  await expect(page.locator('html')).toHaveAttribute('data-shell-ready', 'true', { timeout: 15_000 });
}

export { expect, dist };

/** Add up layout shifts from the first paint on. Call before navigating; read the total with `layoutShift`. */
export async function trackLayoutShift(page: import('@playwright/test').Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
      })[]) {
        if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
}
export const layoutShift = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { __cls: number }).__cls);

/** Every section slot: the site-wide agent panel takes no space, and loads only when used. */
export const SECTION_SLOTS = '[data-slot]:not([data-view="panel"])';

/**
 * Scroll every section slot into view (they mount lazily) and wait until each is mounted,
 * or showing its summary (a remote-rendered view that loads no JavaScript).
 */
export async function waitForRemotes(page: import('@playwright/test').Page): Promise<void> {
  const slots = await page.locator(SECTION_SLOTS).all();
  for (const slot of slots) {
    await slot.scrollIntoViewIfNeeded();
    await expect(slot).toHaveAttribute('data-remote-state', /^(mounted|summary)$/, { timeout: 15_000 });
  }
}

/**
 * Scroll a remote's slot into view and wait until its client remote has mounted. A remote-rendered
 * page arrives with the server's markup in the host, so wait for the swap before interacting.
 */
export async function waitForMounted(page: import('@playwright/test').Page, name: string): Promise<void> {
  const slot = page.locator(`[data-slot="${name}"]`);
  await slot.scrollIntoViewIfNeeded();
  await expect(slot).toHaveAttribute('data-remote-state', 'mounted', { timeout: 15_000 });
}
