import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { expect, test, waitForMounted, waitForRemotes, waitForShell } from './fixtures';

/**
 * The career agent: a launcher on every page that loads nothing until it is used, a panel that survives navigation,
 * and `/ask`. Answers come from the compose server's stand-in (a fake model), so these run only locally.
 */

const LAUNCHER = 'Ask about my career';
const ANSWER = 'From the site: first fact, second fact.';

/** Turnstile, stubbed: renders nothing and passes at once, like the always-passing test site key. */
const TURNSTILE_STUB = `window.turnstile = {
  render(el, options) { setTimeout(() => options.callback('XXXX.DUMMY.TOKEN.XXXX'), 0); return 'stub'; },
  remove() {},
};`;

/** Record every request for the agent's API, its code, or Turnstile, and serve the Turnstile stub. */
async function watchAgent(page: Page) {
  const seen = { api: [] as string[], code: [] as string[], turnstile: [] as string[] };
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.pathname.startsWith('/api/agent/')) seen.api.push(url.pathname);
    // The launcher's fragment carries its own few rules, so until it is used, nothing of the remote loads.
    else if (url.pathname.startsWith('/remotes/agent/')) seen.code.push(url.pathname);
  });
  await page.route('https://challenges.cloudflare.com/**', (route) => {
    seen.turnstile.push(route.request().url());
    return route.fulfill({ contentType: 'text/javascript', body: TURNSTILE_STUB });
  });
  return seen;
}

/** Simulate the agent's state in the stand-in (see `agent-standin.ts`). */
async function simulate(page: Page, state: 'off' | 'resting' | 'rate-limited' | 'error') {
  // One statement per step: Prettier formats a chained call with this argument differently on each run.
  const url = page.url() === 'about:blank' ? 'http://localhost' : page.url();
  await page.context().addCookies([{ name: 'bf-agent-sim', value: state, url }]);
}

/** The answer in the conversation (the live region repeats it, once complete). */
const answer = (scope: Page | Locator) => scope.getByRole('list', { name: 'Conversation' }).getByText(ANSWER);

const launcher = (page: Page) => page.locator('[data-slot="agent"] [data-agent-launcher]');
const panel = (page: Page) => page.getByRole('dialog', { name: LAUNCHER });

async function openPanel(page: Page) {
  await launcher(page).click();
  await expect(panel(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-slot="agent"]')).toHaveAttribute('data-remote-state', 'mounted');
}

async function ask(page: Page, question = 'What has Brian built?') {
  await panel(page).getByRole('textbox', { name: 'Your question' }).fill(question);
  await panel(page).getByRole('button', { name: 'Ask', exact: true }).click();
}

const navigations = (page: Page) => page.evaluate(() => performance.getEntriesByType('navigation').length);

test.describe('career agent', () => {
  test.skip(!!process.env['E2E_BASE_URL'], 'answers come from the local stand-in');
  test.use({ reducedMotion: 'reduce' });

  test('makes no agent or Turnstile request until the launcher is used', async ({ page, consoleErrors }) => {
    const seen = await watchAgent(page);
    await page.goto('/');
    await waitForShell(page);
    await waitForRemotes(page);
    await expect(launcher(page)).toHaveAttribute('href', '/ask');
    await page.waitForTimeout(500);
    expect(seen).toEqual({ api: [], code: [], turnstile: [] });

    await openPanel(page);
    expect(seen.code.length).toBeGreaterThan(0);
    // Opening reads the agent's state; the human check waits for a question.
    expect(seen.api).toEqual(['/api/agent/status']);
    expect(seen.turnstile).toEqual([]);

    await ask(page);
    await expect(answer(panel(page))).toBeVisible();
    expect(seen.turnstile).toHaveLength(1);
    expect(seen.api).toEqual(expect.arrayContaining(['/api/agent/session', '/api/agent/chat']));
    expect(consoleErrors).toEqual([]);
  });

  test('opens on /timeline beside the page, with focus in the question field', async ({
    page,
    consoleErrors,
  }) => {
    await watchAgent(page);
    await page.goto('/timeline');
    await waitForShell(page);
    await waitForMounted(page, 'timeline');
    await openPanel(page);
    await expect(panel(page).getByRole('textbox', { name: 'Your question' })).toBeFocused();
    await expect(panel(page).getByTestId('privacy-notice')).toBeVisible();
    await expect(page.locator('[data-slot="timeline"]')).toHaveAttribute('data-remote-state', 'mounted');
    expect(consoleErrors).toEqual([]);
  });

  test('a cited answer; its citation opens the achievement, focused, and the panel stays open', async ({
    page,
    consoleErrors,
  }) => {
    await watchAgent(page);
    await page.goto('/timeline');
    await waitForShell(page);
    await openPanel(page);
    await ask(page);
    await expect(answer(panel(page))).toBeVisible();
    const sources = panel(page).getByRole('list', { name: 'Sources' }).getByRole('link');
    await expect(sources).toHaveCount(2);
    await expect(page.locator('[data-testid="announcer"]')).toHaveText(ANSWER);

    const citation = panel(page).locator('[data-citation^="achievement:"]');
    const id = (await citation.getAttribute('data-citation'))!.slice('achievement:'.length);
    const before = await navigations(page);
    await citation.click();
    await expect(page).toHaveURL(`/achievements/${id}`);
    await waitForMounted(page, 'achievements');
    await expect(page.locator('[data-slot="achievements"] h1')).toHaveClass(/text-accent/);
    expect(await navigations(page)).toBe(before);
    await expect(panel(page)).toBeVisible();
    await expect(answer(panel(page))).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test('the conversation survives navigation and a reload', async ({ page, consoleErrors }) => {
    await watchAgent(page);
    await page.goto('/');
    await waitForShell(page);
    await openPanel(page);
    await ask(page);
    await expect(answer(panel(page))).toBeVisible();

    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Skills' }).click();
    await expect(page).toHaveURL('/skills');
    await expect(answer(panel(page))).toBeVisible();

    await page.reload();
    await waitForShell(page);
    await openPanel(page);
    await expect(answer(panel(page))).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test('/ask is the conversation, with no launcher', async ({ page, consoleErrors }) => {
    await watchAgent(page);
    await page.goto('/ask');
    await waitForShell(page);
    await expect(page.locator('main [data-slot="agent"]')).toHaveAttribute('data-remote-state', 'mounted', {
      timeout: 15_000,
    });
    await expect(page.getByRole('heading', { level: 1, name: LAUNCHER })).toBeVisible();
    await expect(launcher(page)).toBeHidden();
    await page.getByRole('textbox', { name: 'Your question' }).fill('What has Brian built?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(answer(page.getByTestId('ask-page'))).toBeVisible();

    // Leaving /ask brings the launcher back.
    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Skills' }).click();
    await expect(launcher(page)).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test('Escape closes the panel and returns focus to the launcher', async ({ page }) => {
    await watchAgent(page);
    await page.goto('/');
    await waitForShell(page);
    await launcher(page).focus();
    await page.keyboard.press('Enter');
    await expect(panel(page)).toBeVisible({ timeout: 15_000 });
    await expect(panel(page).getByRole('textbox', { name: 'Your question' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
    await expect(launcher(page)).toBeFocused();
    await expect(launcher(page)).toHaveAttribute('aria-expanded', 'false');
  });

  test('when the agent is off, says so and offers the contact path', async ({ page }) => {
    await watchAgent(page);
    await page.goto('/');
    await simulate(page, 'off');
    await waitForShell(page);
    await openPanel(page);
    await expect(panel(page).getByText('The agent is unavailable right now.')).toBeVisible();
    await expect(panel(page).getByRole('textbox', { name: 'Your question' })).toBeDisabled();
    await expect(panel(page).locator('a[href="#contact"]')).toBeVisible();
  });

  test('when the agent is resting, says until when', async ({ page }) => {
    await watchAgent(page);
    await page.goto('/');
    await simulate(page, 'resting');
    await waitForShell(page);
    await openPanel(page);
    await expect(panel(page).getByText(/^The agent is resting until /)).toBeVisible();
  });

  test('when rate-limited, asks the visitor to wait', async ({ page }) => {
    await watchAgent(page);
    await page.goto('/');
    await simulate(page, 'rate-limited');
    await waitForShell(page);
    await openPanel(page);
    await ask(page);
    await expect(panel(page).getByRole('alert')).toContainText('Please wait a minute, then ask again.');
  });

  test('when the answer fails, offers to try again', async ({ page }) => {
    await watchAgent(page);
    await page.goto('/');
    await simulate(page, 'error');
    await waitForShell(page);
    await openPanel(page);
    await ask(page);
    const alert = panel(page).getByRole('alert');
    await expect(alert).toContainText('Sorry, the answer failed.');
    await expect(alert.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  for (const mode of ['light', 'dark'] as const) {
    test(`the open panel with an answer has no axe violations in ${mode} mode`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await watchAgent(page);
      await page.goto('/');
      await waitForShell(page);
      await openPanel(page);
      await ask(page);
      await expect(answer(panel(page))).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(
        results.violations.map(
          (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`,
        ),
      ).toEqual([]);
    });
  }
});

test.describe('career agent without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('/ask says the agent needs JavaScript and offers the contact path', async ({ page }) => {
    await page.goto('/ask');
    await expect(page.getByRole('heading', { level: 1, name: LAUNCHER })).toBeVisible();
    await expect(page.getByText('The agent needs JavaScript to run.')).toBeVisible();
    await expect(page.getByTestId('needs-js').getByRole('link').first()).toBeVisible();
    await expect(launcher(page)).toBeHidden();
  });

  test('elsewhere, the launcher is a link to /ask', async ({ page }) => {
    await page.goto('/timeline');
    await expect(launcher(page)).toHaveAttribute('href', '/ask');
    await expect(launcher(page)).toBeVisible();
  });
});
