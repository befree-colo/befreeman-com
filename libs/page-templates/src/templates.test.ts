import { fileURLToPath } from 'node:url';
import { buildBundle } from '@befreeman/content/node';
import type { CareerContentBundle } from '@befreeman/content';
import { beforeAll, describe, expect, it } from 'vitest';
import { esc, formatDate, formatYearMonth, html, raw } from './html';
import { fragmentSlots, matchRoute, normalizePath, prerenderPaths } from './routes';
import { panelSlot, routeView } from './views';
import { pageTitle, sectionTitle } from './chrome';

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
    ['/ask', 'ask', 'agent', ''],
    ['/ask/', 'ask', 'agent', ''],
    ['/ask/x', 'not-found', null, ''],
  ])('%s → %s', (path, kind, owner, subPath) => {
    const m = matchRoute(path);
    expect([m.kind, m.owner, m.subPath]).toEqual([kind, owner, subPath]);
  });

  it('home hosts every section remote as a summary; owned routes host their page; every page has the agent panel', () => {
    const panel = { name: 'agent', view: 'panel' };
    expect(matchRoute('/').slots).toEqual([
      { name: 'achievements', view: 'summary' },
      { name: 'timeline', view: 'summary' },
      { name: 'skills', view: 'summary' },
      { name: 'patents', view: 'summary' },
      panel,
    ]);
    expect(matchRoute('/skills').slots).toEqual([{ name: 'skills', view: 'page' }, panel]);
    expect(matchRoute('/x').slots).toEqual([panel]);
    expect(matchRoute('/patents').slots).toEqual([{ name: 'patents', view: 'page' }, panel]);
    expect(matchRoute('/ask').slots).toEqual([{ name: 'agent', view: 'page' }, panel]);
  });

  it('lists the remote-rendered slots of a route', () => {
    expect(fragmentSlots(matchRoute('/'))).toEqual([
      'achievements:summary',
      'timeline:summary',
      'skills:summary',
      'patents:summary',
      'agent:panel',
    ]);
    expect(fragmentSlots(matchRoute('/patents'))).toEqual(['patents:page', 'agent:panel']);
    expect(fragmentSlots(matchRoute('/timeline'))).toEqual(['timeline:page', 'agent:panel']);
    expect(fragmentSlots(matchRoute('/skills'))).toEqual(['skills:page', 'agent:panel']);
    expect(fragmentSlots(matchRoute('/achievements'))).toEqual(['achievements:page', 'agent:panel']);
    expect(fragmentSlots(matchRoute('/achievements/cloud-move'))).toEqual([
      'achievements:page/cloud-move',
      'agent:panel',
    ]);
    // An id that can't name a fragment is never declared as one.
    expect(fragmentSlots(matchRoute('/achievements/Not_An_Id'))).toEqual([
      'achievements:page',
      'agent:panel',
    ]);
    expect(fragmentSlots(matchRoute('/ask'))).toEqual(['agent:page', 'agent:panel']);
    expect(fragmentSlots(matchRoute('/nope'))).toEqual(['agent:panel']);
  });

  it.each(['/', '/achievements/cloud-move', '/skills', '/ask', '/nope'])(
    '%s has exactly one agent panel slot, outside <main>',
    (path) => {
      const route = matchRoute(path);
      expect(fragmentSlots(route).filter((s) => s === 'agent:panel')).toHaveLength(1);
      expect(routeView(route, bundle).__html).not.toContain('data-view="panel"');
      expect(panelSlot().__html).toBe('<div class="bf-slot" data-slot="agent" data-view="panel"></div>');
      expect(panelSlot({ hidden: true }).__html).toBe(
        '<div class="bf-slot" data-slot="agent" data-view="panel" hidden></div>',
      );
    },
  );

  it('normalizes paths and lists pre-render paths', () => {
    expect(normalizePath('/skills/')).toBe('/skills');
    expect(normalizePath('')).toBe('/');
    expect(prerenderPaths(['a', 'b'])).toEqual([
      '/',
      '/achievements',
      '/achievements/a',
      '/achievements/b',
      '/timeline',
      '/skills',
      '/patents',
      '/ask',
    ]);
  });
});

describe('html helpers', () => {
  it('escapes interpolations unless raw', () => {
    expect(html`<p>${'<script>"x"</script>'}</p>`.__html).toBe(
      '<p>&lt;script&gt;&quot;x&quot;&lt;/script&gt;</p>',
    );
    expect(html`<p>${raw('<b>ok</b>')}</p>`.__html).toBe('<p><b>ok</b></p>');
    expect(html`<ul>${['a', 'b'].map((x) => html`<li>${x}</li>`)}</ul>`.__html).toBe(
      '<ul><li>a</li><li>b</li></ul>',
    );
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
  it('home contains the hero and an empty summary slot per remote', () => {
    const out = routeView(matchRoute('/'), bundle).__html;
    expect(out).toContain(esc(bundle.profile.name));
    expect(out).toContain(esc(bundle.profile.headline));
    expect(out.match(/data-slot="[a-z]+"/g)).toEqual([
      'data-slot="achievements"',
      'data-slot="timeline"',
      'data-slot="skills"',
      'data-slot="patents"',
    ]);
    // Each preview is an empty summary slot inside its own section, with no shell heading or copy.
    for (const name of ['achievements', 'timeline', 'skills', 'patents']) {
      expect(out).toMatch(
        new RegExp(
          `<section id="${name}" class="py-10"><div class="bf-slot relative [^"]*min-h-[^"]+" data-slot="${name}" data-view="summary"></div></section>`,
        ),
      );
      expect(out).not.toContain(`${name}-heading`);
    }
    for (const a of bundle.achievements) expect(out).not.toContain(esc(a.title));
    expect(out).not.toContain('See all achievements');
    for (const r of bundle.roles) for (const x of r.responsibilities) expect(out).not.toContain(esc(x));
    for (const c of bundle.skillCategories) expect(out).not.toContain(esc(c.name));
    for (const p of bundle.patents) expect(out).not.toContain(esc(p.title));
  });

  it('an achievement page is an empty page slot for that achievement: the shell renders none of it', () => {
    const a = bundle.achievements.find((x) => x.caseStudy && x.metrics?.length)!;
    const route = matchRoute(`/achievements/${a.id}`);
    expect(routeView(route, null).__html).toBe(
      '<div class="py-16"><div class="bf-slot relative min-h-[28rem]" data-slot="achievements" data-view="page"></div></div>',
    );
    expect(pageTitle(route, bundle)).toBe(`${a.title} · ${bundle.profile.name}`);
    expect(pageTitle(matchRoute('/achievements/ghost'), bundle)).toBe(
      `Achievement not found · ${bundle.profile.name}`,
    );
  });

  it.each([
    ['patents', '/patents', 'min-h-[40rem]', 'Patents'],
    ['timeline', '/timeline', 'min-h-[32rem]', 'Career timeline'],
    ['skills', '/skills', 'min-h-[30rem]', 'Skills'],
    ['achievements', '/achievements', 'min-h-[28rem]', 'Achievements'],
    ['agent', '/ask', 'min-h-[24rem]', 'Ask about my career'],
  ])(
    '%s page is an empty remote-rendered slot: the shell renders no section markup',
    (name, path, height, title) => {
      const out = routeView(matchRoute(path), null).__html;
      expect(out.match(/data-slot="[a-z]+"/g)).toEqual([`data-slot="${name}"`]);
      expect(out).toBe(
        `<div class="py-16"><div class="bf-slot relative ${height}" data-slot="${name}" data-view="page"></div></div>`,
      );
      expect(pageTitle(matchRoute(path), bundle)).toBe(`${title} · ${bundle.profile.name}`);
      expect(sectionTitle(name === 'agent' ? 'ask' : (name as 'skills'), 'X')).toBe(`${title} · X`);
    },
  );

  it('the home page cannot be rendered without the profile', () => {
    expect(() => routeView(matchRoute('/'), null)).toThrow(/needs the profile/);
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
