import { chromium } from '@playwright/test';
import { signPreview } from '@befreeman/mfe-contract/preview';
import { REMOTE_REGISTRY, isRegisteredRemote } from '@befreeman/mfe-contract/registry';
import type { SmokeCheck } from './release';

/**
 * Pre-promotion smoke check against a deployed site (staging or `wrangler dev`):
 * load each affected remote's page with a signed preview override, and require
 * that the override applied, the remote mounted, and nothing logged an error.
 * Each remote's page must also arrive with its page fragment filled in.
 */
export function fragmentFailures(name: string, headers: Record<string, string>): string[] {
  if (!isRegisteredRemote(name)) return [];
  // The header lists every empty slot as `name/view`; another remote's (such as the
  // site-wide agent panel, before the agent is promoted) is not this remote's failure.
  const missing = (headers['x-bf-fragment-missing'] ?? '')
    .split(',')
    .filter((key) => key.startsWith(`${name}/`));
  return missing.length ? [`${name}: page served without its fragment (${missing.join(',')})`] : [];
}

export function playwrightSmoke(baseUrl: string, secret: string, timeoutMs = 20_000): SmokeCheck {
  return async (overrides, remotes) => {
    const query = new URLSearchParams(await signPreview(overrides, secret, 900)).toString();
    const failures: string[] = [];
    const browser = await chromium.launch();
    try {
      for (const name of remotes) {
        if (!isRegisteredRemote(name)) {
          failures.push(`${name}: not a registered remote`);
          continue;
        }
        const context = await browser.newContext();
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
        page.on('pageerror', (e) => errors.push(String(e)));
        try {
          const res = await page.goto(`${baseUrl}${REMOTE_REGISTRY[name].page}?${query}`, {
            waitUntil: 'domcontentloaded',
          });
          failures.push(...fragmentFailures(name, res?.headers() ?? {}));
          const preview = await page.evaluate(async () =>
            (await fetch('/mfe-manifest.json', { cache: 'no-store' })).headers.get('x-bf-preview'),
          );
          if (preview !== 'applied')
            failures.push(`${name}: preview override not applied (${preview ?? 'no header'})`);
          // The page view only: a remote with a site-wide slot (the agent's panel) has two.
          const selector = `[data-slot="${name}"][data-view="page"]`;
          const slot = page.locator(selector);
          await slot.waitFor({ timeout: timeoutMs });
          await page.waitForFunction(
            (sel) =>
              ['mounted', 'failed'].includes(
                document.querySelector(sel)?.getAttribute('data-remote-state') ?? '',
              ),
            selector,
            { timeout: timeoutMs },
          );
          const state = await slot.getAttribute('data-remote-state');
          if (state !== 'mounted') failures.push(`${name}: remote state is "${state}"`);
          for (const e of errors) failures.push(`${name}: console error: ${e}`);
        } catch (error) {
          failures.push(`${name}: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
        } finally {
          await context.close();
        }
      }
    } finally {
      await browser.close();
    }
    return failures;
  };
}
