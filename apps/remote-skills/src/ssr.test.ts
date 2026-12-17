// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { content } from '../test/harness';
import { builtEntry, route } from '../test/dist';
import { summarize } from './SkillsSummary';

declare const __DIST_DIR__: string;

describe('built server-render entry (dist/apps/remote-skills/ssr/render.mjs)', () => {
  it('imports in plain Node and declares its views and stylesheet', async () => {
    const entry = await builtEntry();
    expect(entry.views).toEqual({ summary: { js: 'never' }, page: { js: 'visible' } });
    expect(entry.styles).toEqual(['styles.css']);
    expect(existsSync(`${__DIST_DIR__}/styles.css`)).toBe(true);
    expect(readFileSync(`${__DIST_DIR__}/styles.css`, 'utf8')).toBe(entry.css);
  });

  it('renders the page view: header, an empty radar canvas, and every skill with its proficiency', async () => {
    const b = await content();
    const html = await (await builtEntry()).render('page', { content: b, route: route('/skills') });
    expect(html).toContain('<h1 id="skills-heading"');
    expect(html).toContain('data-testid="radar-canvas"');
    for (const s of b.skills) expect(html).toContain(`data-skill="${s.id}"`);
    for (const c of b.skillCategories) expect(html).toContain(`>${c.name.replace(/&/g, '&amp;')}</h3>`);
    // Static markup: no hydration markers, no selection.
    expect(html).not.toMatch(/<!--\$|data-reactroot/);
    expect(html).not.toMatch(/data-skill="[^"]+"[^>]*aria-pressed="true"/);
  });

  it('renders the summary view: each category’s top skills and a link to /skills, with no interactive parts', async () => {
    const b = await content();
    const html = await (await builtEntry()).render('summary', { content: b, route: route('/') });
    expect(html).toContain('<h2 id="skills-summary-heading"');
    for (const c of summarize(b))
      for (const s of c.skills) expect(html).toContain(`data-entity-id="${s.id}"`);
    expect(html).toContain('href="/skills"');
    expect(html).not.toMatch(/<canvas|<button|<bf-/);
  });
});
