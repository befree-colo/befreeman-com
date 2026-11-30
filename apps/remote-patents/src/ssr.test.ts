// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { patentNumber, patentUrl } from '@befreeman/content';
import { content } from '../test/harness';
import { builtEntry, route } from '../test/dist';

declare const __DIST_DIR__: string;

describe('built server-render entry (dist/apps/remote-patents/ssr/render.mjs)', () => {
  it('imports in plain Node and declares its views and stylesheet', async () => {
    const entry = await builtEntry();
    expect(entry.views).toEqual({ summary: { js: 'never' }, page: { js: 'visible' } });
    expect(entry.styles).toEqual(['styles.css']);
    expect(existsSync(`${__DIST_DIR__}/styles.css`)).toBe(true);
    expect(readFileSync(`${__DIST_DIR__}/styles.css`, 'utf8')).toBe(entry.css);
  });

  it('renders the page view with every patent, number and Google Patents link', async () => {
    const b = await content();
    const html = await (await builtEntry()).render('page', { content: b, route: route('/patents') });
    expect(html).toContain('<h1 id="patents-heading"');
    for (const p of b.patents) {
      expect(html).toContain(patentNumber(p.number));
      expect(html).toContain(`href="${patentUrl(p.number)}"`);
    }
  });

  it('renders the summary view with the three newest patents', async () => {
    const b = await content();
    const html = await (await builtEntry()).render('summary', { content: b, route: route('/') });
    expect(html).toContain(`${b.patents.length} issued U.S. patents`);
    for (const p of b.patents.slice(0, 3)) expect(html).toContain(`href="/patents#${p.id}"`);
    expect(html).not.toContain(`href="/patents#${b.patents[3]!.id}"`);
  });
});
