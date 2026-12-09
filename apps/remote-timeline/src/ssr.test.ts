// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { content } from '../test/harness';
import { builtEntry, route } from '../test/dist';
import { formatRange } from './format';

declare const __DIST_DIR__: string;

describe('built server-render entry (dist/apps/remote-timeline/ssr/render.mjs)', () => {
  it('imports in plain Node and declares its views and stylesheet', async () => {
    const entry = await builtEntry();
    expect(entry.views).toEqual({ summary: { js: 'never' }, page: { js: 'visible' } });
    expect(entry.styles).toEqual(['styles.css']);
    expect(existsSync(`${__DIST_DIR__}/styles.css`)).toBe(true);
    expect(readFileSync(`${__DIST_DIR__}/styles.css`, 'utf8')).toBe(entry.css);
  });

  it('renders the page view: header, then every role in a card, collapsed', async () => {
    const b = await content();
    const html = await (await builtEntry()).render('page', { content: b, route: route('/timeline') });
    expect(html).toContain('<h1 id="timeline-heading"');
    expect(html.match(/<bf-card/g)).toHaveLength(b.roles.length);
    for (const r of b.roles) {
      expect(html).toContain(`data-entity-id="${r.id}"`);
      expect(html).toContain(formatRange(r.start, r.end));
    }
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('data-testid="panel"');
  });

  it('renders the summary view with the three most recent roles and no cards', async () => {
    const b = await content();
    const html = await (await builtEntry()).render('summary', { content: b, route: route('/') });
    expect(html).toContain('<h2 id="timeline-summary-heading"');
    for (const r of b.roles.slice(0, 3)) expect(html).toContain(`href="/timeline#${r.id}"`);
    expect(html).not.toContain(`href="/timeline#${b.roles[3]!.id}"`);
    expect(html).toContain('href="/timeline"');
    expect(html).not.toContain('<bf-');
  });
});
