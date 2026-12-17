// @vitest-environment node
import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
// @ts-expect-error -- jsdom ships no types, and only its parser is needed here
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { content } from '../test/harness';
import { builtEntry, route } from '../test/dist';
import { TOP_TECH_LIMIT } from './app/store';

declare const __DIST_DIR__: string;

const dom = (html: string) => new JSDOM(`<body>${html}</body>`).window.document;
const squash = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('built server-render entry (dist/apps/remote-achievements/ssr/render.mjs)', () => {
  it('declares its views, stylesheet, and one sub-page per achievement', async () => {
    const b = await content();
    const entry = await builtEntry();
    expect(entry.views).toEqual({ summary: { js: 'never' }, page: { js: 'visible' } });
    expect(entry.styles).toEqual(['styles.css']);
    expect(await readFile(`${__DIST_DIR__}/styles.css`, 'utf8')).toBe(entry.css);
    expect(entry.subPaths?.(b)).toEqual(b.achievements.map((a) => a.id));
  });

  it('leaves the client build in place', async () => {
    for (const file of ['remoteEntry.js', '__federation_expose_mount.js', 'mf-manifest.json', 'main.js']) {
      expect((await readFile(`${__DIST_DIR__}/${file}`)).length).toBeGreaterThan(0);
    }
    expect(await readFile(`${__DIST_DIR__}/index.html`, 'utf8')).toContain('main.js');
  });

  it('runs alone in plain Node, with no node_modules beside it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bf-ach-ssr-'));
    try {
      await copyFile(`${__DIST_DIR__}/ssr/render.mjs`, join(dir, 'render.mjs'));
      await writeFile(join(dir, 'content.json'), JSON.stringify(await content()));
      await writeFile(
        join(dir, 'run.mjs'),
        `import entry from './render.mjs';
         import { readFileSync } from 'node:fs';
         const content = JSON.parse(readFileSync(new URL('./content.json', import.meta.url), 'utf8'));
         const html = await entry.render('page', { content, route: { path: '/achievements', subPath: '', query: new URLSearchParams() } });
         process.stdout.write(String(html.includes('<h1 id="achievements-heading"')));`,
      );
      const { stdout } = await promisify(execFile)(process.execPath, [join(dir, 'run.mjs')]);
      expect(stdout.trim()).toBe('true');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('renders only the app root, not a document', async () => {
    const html = await (
      await builtEntry()
    ).render('summary', { content: await content(), route: route('/') });
    expect(html).toMatch(/^<bf-achievements-root[ >]/);
    expect(html).toMatch(/<\/bf-achievements-root>$/);
    expect(html).not.toMatch(/<(html|head|body|script|style)\b/);
  });

  it('renders the list: a real link to every achievement, and no control that looks usable', async () => {
    const b = await content();
    const doc = dom(await (await builtEntry()).render('page', { content: b, route: route('/achievements') }));
    const cards = [...doc.querySelectorAll('li[data-entity-id]')];
    expect(cards.map((c) => c.querySelector('a[slot="heading"]')?.getAttribute('href'))).toEqual(
      b.achievements.map((a) => `/achievements/${a.id}`),
    );
    expect(
      doc.querySelectorAll('button, input, [tabindex], bf-chip-picker, bf-chip[interactive]'),
    ).toHaveLength(0);
    const held = [...doc.querySelectorAll('[data-testid="filter-placeholder"]')];
    expect(held).toHaveLength(2);
    for (const row of held) {
      expect(row.classList.contains('invisible')).toBe(true);
      expect(row.getAttribute('aria-hidden')).toBe('true');
    }
    expect(held[0]!.querySelectorAll('bf-chip')).toHaveLength(TOP_TECH_LIMIT);
    expect([...held[1]!.querySelectorAll('bf-chip')].map(squash)).toEqual(b.roles.map((r) => r.company));
    expect(squash(doc.querySelector('[data-testid="result-count"]'))).toBe(
      `Showing ${b.achievements.length} of ${b.achievements.length} achievements`,
    );
  });

  it('renders every achievement, with real links and no shared buttons', async () => {
    const b = await content();
    const entry = await builtEntry();
    for (const a of b.achievements) {
      const doc = dom(
        await entry.render('page', { content: b, route: route(`/achievements/${a.id}`, a.id) }),
      );
      expect(doc.querySelector('h1')?.textContent).toBe(a.title);
      expect(doc.querySelector('[data-testid="role-achievements"]')?.outerHTML).toMatch(/^<a /);
      expect(doc.querySelector('[data-testid="role-achievements"]')?.getAttribute('href')).toBe(
        `/achievements?role=${a.role}`,
      );
      expect(doc.querySelector('bf-button')).toBeNull();
      expect(!!doc.querySelector('[data-testid="case-study"]')).toBe(!!a.caseStudy);
    }
  });

  it('keeps the links written in an achievement’s own text', async () => {
    const b = await content();
    const id = 'data-protection-patents';
    const html = await (
      await builtEntry()
    ).render('page', { content: b, route: route(`/achievements/${id}`, id) });
    expect(html).toContain('<a href="/patents">all of my issued patents</a>');
  });

  it('copes with overlapping requests, and fails a render whose template throws', async () => {
    const b = await content();
    const entry = await builtEntry();
    const [x, y] = b.achievements as [(typeof b.achievements)[0], (typeof b.achievements)[0]];
    const [first, bad, second] = await Promise.allSettled([
      entry.render('page', { content: b, route: route(`/achievements/${x.id}`, x.id) }),
      Promise.resolve().then(() =>
        entry.render('page', { content: null as never, route: route('/achievements') }),
      ),
      entry.render('page', { content: b, route: route(`/achievements/${y.id}`, y.id) }),
    ]);
    expect(first.status === 'fulfilled' && dom(first.value).querySelector('h1')?.textContent).toBe(x.title);
    expect(second.status === 'fulfilled' && dom(second.value).querySelector('h1')?.textContent).toBe(y.title);
    expect(bad.status).toBe('rejected');
  });
});
