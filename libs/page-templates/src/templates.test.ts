import { fileURLToPath } from 'node:url';
import { buildBundle } from '@befreeman/content/node';
import type { CareerContentBundle } from '@befreeman/content';
import { beforeAll, describe, expect, it } from 'vitest';
import { esc, formatDate, formatYearMonth, html, raw } from './html';
import { matchRoute, normalizePath, prerenderPaths, remoteRenderedSlots } from './routes';
import { CARD_CHIP_LIMIT, achievementsList, routeView } from './views';
import { pageTitle } from './chrome';

let bundle: CareerContentBundle;
beforeAll(async () => {
  bundle = await buildBundle(fileURLToPath(new URL('../../content/content', import.meta.url)));
});

describe('routes', () => {
  it.each([
    ['/', 'home', null, ''],
    ['/achievements', 'achievements', 'achievements', ''],
    ['/achievements/', 'achievements', 'achievements', ''],
    ['/achievements/cloud-migration', 'achievements', 'achievements', 'cloud-migration'],
    ['/timeline', 'timeline', 'timeline', ''],
    ['/skills?x=1#y', 'skills', 'skills', ''],
    ['/timeline/extra', 'not-found', null, ''],
    ['/achievements/a/b', 'not-found', null, ''],
    ['/nope', 'not-found', null, ''],
    ['/achievementsx', 'not-found', null, ''],
    ['/patents', 'patents', 'patents', ''],
    ['/patents/', 'patents', 'patents', ''],
    ['/patents/x', 'not-found', null, ''],
    ['/patentsx', 'not-found', null, ''],
  ])('%s → %s', (path, kind, owner, subPath) => {
    const m = matchRoute(path);
    expect([m.kind, m.owner, m.subPath]).toEqual([kind, owner, subPath]);
  });

  it('home hosts every remote as a summary; owned routes host their page', () => {
    expect(matchRoute('/').slots).toEqual([
      { name: 'achievements', view: 'summary' },
      { name: 'timeline', view: 'summary' },
      { name: 'skills', view: 'summary' },
      { name: 'patents', view: 'summary' },
    ]);
    expect(matchRoute('/skills').slots).toEqual([{ name: 'skills', view: 'page' }]);
    expect(matchRoute('/x').slots).toEqual([]);
    expect(matchRoute('/patents').slots).toEqual([{ name: 'patents', view: 'page' }]);
  });

  it('lists the remote-rendered slots of a route', () => {
    expect(remoteRenderedSlots(matchRoute('/'))).toEqual(['timeline:summary', 'skills:summary', 'patents:summary']);
    expect(remoteRenderedSlots(matchRoute('/patents'))).toEqual(['patents:page']);
    expect(remoteRenderedSlots(matchRoute('/timeline'))).toEqual(['timeline:page']);
    expect(remoteRenderedSlots(matchRoute('/skills'))).toEqual(['skills:page']);
    expect(remoteRenderedSlots(matchRoute('/achievements'))).toEqual([]);
  });

  it('normalizes paths and lists pre-render paths', () => {
    expect(normalizePath('/skills/')).toBe('/skills');
    expect(normalizePath('')).toBe('/');
    expect(prerenderPaths(['a', 'b'])).toEqual(['/', '/achievements', '/achievements/a', '/achievements/b', '/timeline', '/skills', '/patents']);
  });
});

describe('html helpers', () => {
  it('escapes interpolations unless raw', () => {
    expect(html`<p>${'<script>"x"</script>'}</p>`.__html).toBe('<p>&lt;script&gt;&quot;x&quot;&lt;/script&gt;</p>');
    expect(html`<p>${raw('<b>ok</b>')}</p>`.__html).toBe('<p><b>ok</b></p>');
    expect(html`<ul>${['a', 'b'].map((x) => html`<li>${x}</li>`)}</ul>`.__html).toBe('<ul><li>a</li><li>b</li></ul>');
    expect(esc("it's")).toBe('it&#39;s');
  });
  it('formats full dates', () => {
    expect(formatDate('2026-01-20')).toBe('Jan 20, 2026');
    expect(formatDate('2012-07-10')).toBe('Jul 10, 2012');
  });

  it('formats year-months', () => {
    expect(formatYearMonth('2021-06')).toBe('Jun 2021');
    expect(formatYearMonth(null)).toBe('Present');
  });
});

describe('views', () => {
  it('home contains hero and featured achievements, with remote-rendered summary slots for timeline, skills and patents', () => {
    const out = routeView(matchRoute('/'), bundle).__html;
    expect(out).toContain(esc(bundle.profile.name));
    expect(out).toContain(esc(bundle.profile.headline));
    for (const a of bundle.achievements.filter((x) => x.featured)) expect(out).toContain(`/achievements/${a.id}`);
    expect(out.match(/data-slot="[a-z]+"/g)).toEqual([
      'data-slot="achievements"',
      'data-slot="timeline"',
      'data-slot="skills"',
      'data-slot="patents"',
    ]);
    // Each preview is an empty summary slot inside its own section, with no shell heading or copy.
    for (const name of ['timeline', 'skills', 'patents']) {
      expect(out).toContain(`<section id="${name}" class="py-10"><div class="bf-slot relative min-h-[18rem]" data-slot="${name}" data-view="summary"></div></section>`);
      expect(out).not.toContain(`${name}-heading`);
    }
    for (const r of bundle.roles) for (const x of r.responsibilities) expect(out).not.toContain(esc(x));
    for (const c of bundle.skillCategories) expect(out).not.toContain(esc(c.name));
    for (const p of bundle.patents) expect(out).not.toContain(esc(p.title));
  });

  it('achievement cards show at most CARD_CHIP_LIMIT technologies, then "+N more"', () => {
    const chips = (out: string, id: string) => {
      const card = out.slice(out.indexOf(`href="/achievements/${id}"`));
      const list = card.slice(card.indexOf('aria-label="Technologies"'), card.indexOf('</ul>'));
      return [...list.matchAll(/<li[^>]*>([^<]*)<\/li>/g)].map((m) => m[1]!);
    };
    const many = bundle.achievements.find((a) => a.skills.length > CARD_CHIP_LIMIT + 1)!;
    // At most one over the limit shows them all. Prefer the exact edge case; the content may not have one.
    const few =
      bundle.achievements.find((a) => a.skills.length === CARD_CHIP_LIMIT + 1) ??
      bundle.achievements.find((a) => a.skills.length <= CARD_CHIP_LIMIT)!;
    const out = achievementsList(bundle).__html;
    const name = (id: string) => esc(bundle.skills.find((s) => s.id === id)!.name);
    expect(chips(out, many.id)).toEqual([
      ...many.skills.slice(0, CARD_CHIP_LIMIT).map(name),
      `+${many.skills.length - CARD_CHIP_LIMIT} more`,
    ]);
    expect(chips(out, few.id)).toEqual(few.skills.map(name));
  });

  it('achievement detail shows title, summary, impact, metrics, and the case study', () => {
    const a = bundle.achievements.find((x) => x.caseStudy && x.metrics?.length)!;
    const out = routeView(matchRoute(`/achievements/${a.id}`), bundle).__html;
    expect(out).toContain(esc(a.title));
    expect(out).toContain(esc(a.summary));
    for (const i of a.impact) expect(out).toContain(esc(i));
    for (const m of a.metrics!) expect(out).toContain(esc(m.value));
    expect(out).toContain('id="case-study"');
    expect(out).toContain(`href="/timeline#${a.role}"`);
  });

  it('unknown achievement id renders an in-slot not-found message', () => {
    expect(routeView(matchRoute('/achievements/ghost'), bundle).__html).toContain('Achievement not found');
  });

  it.each([
    ['patents', '/patents', 'min-h-[40rem]', 'Patents'],
    ['timeline', '/timeline', 'min-h-[32rem]', 'Career timeline'],
    ['skills', '/skills', 'min-h-[30rem]', 'Skills'],
  ])('%s page is an empty remote-rendered slot: the shell renders no section markup', (name, path, height, title) => {
    const out = routeView(matchRoute(path), bundle).__html;
    expect(out.match(/data-slot="[a-z]+"/g)).toEqual([`data-slot="${name}"`]);
    expect(out).toBe(`<div class="py-16"><div class="bf-slot relative ${height}" data-slot="${name}" data-view="page"></div></div>`);
    expect(pageTitle(matchRoute(path), bundle)).toBe(`${title} · ${bundle.profile.name}`);
  });

  it('not-found page links home', () => {
    expect(routeView(matchRoute('/nope'), bundle).__html).toMatch(/Page not found[\s\S]*href="\/"/);
  });

  it('never contains the contact email or token', () => {
    for (const p of prerenderPaths(bundle.achievements.map((a) => a.id))) {
      const out = routeView(matchRoute(p), bundle).__html;
      expect(out).not.toContain('@example.com');
      if (bundle.profile.contactToken) expect(out).not.toContain(bundle.profile.contactToken);
    }
  });
});
