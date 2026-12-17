import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getBus } from '@befreeman/mfe-contract';
import { content, mountAt, settle, text, vi } from '../../test/harness';
import { CARD_CHIP_LIMIT, TOP_TECH_LIMIT, createServerStore, parseTechs } from './store';
import type { CareerContentBundle } from '@befreeman/content';
import type { ChipPickerGroup, ChipPickerOption } from '@befreeman/ui-components/types';

beforeEach(() => vi.mocked(Element.prototype.scrollIntoView).mockClear());
afterEach(() => document.body.replaceChildren());

const cards = (el: HTMLElement) => [
  ...el.querySelectorAll('[data-testid="achievement-list"] > li[data-entity-id]'),
];
const toggleChip = async (el: HTMLElement, value: string, selected = true) => {
  const chip = [...el.querySelectorAll<HTMLElement>('bf-chip[interactive]')].find(
    (c) => (c as unknown as { value: string }).value === value,
  )!;
  chip.dispatchEvent(
    new CustomEvent('bf-toggle', { detail: { selected, value }, bubbles: true, composed: true }),
  );
  await settle();
};
/** The Technology picker, with the properties the template binds (the element itself isn't defined in jsdom). */
const picker = (el: HTMLElement) =>
  el.querySelector('bf-chip-picker') as unknown as HTMLElement & {
    options: ChipPickerOption[];
    inline: string[];
    groups: ChipPickerGroup[];
    selected: string[];
  };
/** Act as the picker does when the visitor changes the selection. */
const pick = async (el: HTMLElement, selected: string[]) => {
  picker(el).dispatchEvent(
    new CustomEvent('bf-change', { detail: { selected }, bubbles: true, composed: true }),
  );
  await settle();
};
const lastNav = (m: { bus: { published: { payload?: unknown }[] } }) =>
  (m.bus.published.at(-1)?.payload as { path: string }).path;

/** Used technologies, ordered as the filter's short list orders them (count descending, ties in skills order). */
function rankedIds(b: CareerContentBundle): string[] {
  const count = (id: string) => b.achievements.filter((a) => a.skills.includes(id)).length;
  return b.skills
    .map((s) => s.id)
    .filter((id) => count(id) > 0)
    .sort((x, y) => count(y) - count(x));
}
const topIds = (b: CareerContentBundle) => rankedIds(b).slice(0, TOP_TECH_LIMIT);

/** A used technology and a role that never used it, so filtering by both matches nothing. */
function disjoint(b: CareerContentBundle): { tech: string; role: string } {
  for (const role of b.roles)
    for (const tech of rankedIds(b))
      if (!b.achievements.some((a) => a.role === role.id && a.skills.includes(tech)))
        return { tech, role: role.id };
  throw new Error('no disjoint technology and role in the content');
}

describe('parseTechs', () => {
  it('splits on commas, trims, and drops empties and duplicates', () => {
    expect(parseTechs(null)).toEqual([]);
    expect(parseTechs('vue')).toEqual(['vue']);
    expect(parseTechs(' vue , angular,,vue ')).toEqual(['vue', 'angular']);
  });
});

describe('achievement list', () => {
  const chipTexts = (card: Element) =>
    [...card.querySelectorAll('[slot="footer"] bf-chip')].map((c) => (c.textContent ?? '').trim());

  it('cards show at most CARD_CHIP_LIMIT technologies, then "+N more"', async () => {
    const b = await content();
    const m = await mountAt('/achievements');
    const name = (id: string) => b.skills.find((s) => s.id === id)!.name;
    const many = b.achievements.find((a) => a.skills.length > CARD_CHIP_LIMIT + 1)!;
    // At most one over the limit shows them all ("+1 more" would take the chip's room). Prefer the exact edge case.
    const few =
      b.achievements.find((a) => a.skills.length === CARD_CHIP_LIMIT + 1) ??
      b.achievements.find((a) => a.skills.length <= CARD_CHIP_LIMIT)!;
    const card = (id: string) => m.el.querySelector(`li[data-entity-id="${id}"]`)!;
    expect(chipTexts(card(many.id))).toEqual([
      ...many.skills.slice(0, CARD_CHIP_LIMIT).map(name),
      `+${many.skills.length - CARD_CHIP_LIMIT} more`,
    ]);
    expect(chipTexts(card(few.id))).toEqual(few.skills.map(name));
  });

  it('a technology filter puts the filtered technology first on each card', async () => {
    const b = await content();
    const many = b.achievements.find((a) => a.skills.length > CARD_CHIP_LIMIT + 1)!;
    const tech = many.skills.at(-1)!;
    const m = await mountAt('/achievements', '', `tech=${tech}`);
    const shown = chipTexts(m.el.querySelector(`li[data-entity-id="${many.id}"]`)!);
    expect(shown[0]).toBe(b.skills.find((s) => s.id === tech)!.name);
    expect(shown).toHaveLength(CARD_CHIP_LIMIT + 1);
  });

  it("every selected technology a card has comes first, in the card's own order", async () => {
    const b = await content();
    const many = b.achievements.find((a) => a.skills.length > CARD_CHIP_LIMIT + 2)!;
    const [first, second] = [many.skills.at(-1)!, many.skills.at(-2)!];
    const m = await mountAt('/achievements', '', `tech=${first},${second}`);
    const shown = chipTexts(m.el.querySelector(`li[data-entity-id="${many.id}"]`)!);
    const name = (id: string) => b.skills.find((s) => s.id === id)!.name;
    expect(shown.slice(0, 2)).toEqual([name(second), name(first)]);
  });

  it('has the page heading, and no extra filter placeholder or card links in the browser', async () => {
    const m = await mountAt('/achievements');
    expect(m.el.querySelector('h1#achievements-heading')?.textContent).toBe('Achievements');
    expect(m.el.querySelector('[data-testid="filter-placeholder"]')).toBeNull();
    // The card itself is the link, so its heading must not be one too.
    expect(m.el.querySelector('bf-card a')).toBeNull();
  });

  it('/achievements lists everything with technology and role filters', async () => {
    const b = await content();
    const m = await mountAt('/achievements');
    expect(cards(m.el)).toHaveLength(b.achievements.length);
    expect(m.el.querySelector('[aria-label="Filter achievements"]')).not.toBeNull();
    expect(text(m.el.querySelector('[data-testid="result-count"]')!)).toBe(
      `Showing ${b.achievements.length} of ${b.achievements.length} achievements`,
    );
  });

  it('filters by technology and reflects it in the URL via nav:request (replace)', async () => {
    const b = await content();
    const tech = topIds(b)[0]!;
    const m = await mountAt('/achievements');
    await pick(m.el, [tech]);
    const expected = b.achievements.filter((a) => a.skills.includes(tech));
    expect(cards(m.el).map((c) => c.getAttribute('data-entity-id'))).toEqual(expected.map((a) => a.id));
    expect(m.bus.published.at(-1)).toEqual({
      name: 'nav:request',
      payload: { path: `/achievements?tech=${tech}`, replace: true },
    });
  });

  it('filters by role, combines with technology, and clears', async () => {
    const b = await content();
    const role = b.roles[0]!;
    const m = await mountAt('/achievements', '', 'tech=typescript');
    await toggleChip(m.el, role.id);
    const expected = b.achievements.filter((a) => a.role === role.id && a.skills.includes('typescript'));
    expect(cards(m.el)).toHaveLength(expected.length);
    expect(m.bus.published.at(-1)?.payload).toEqual({
      path: `/achievements?tech=typescript&role=${role.id}`,
      replace: true,
    });
    await toggleChip(m.el, role.id, false);
    expect(cards(m.el)).toHaveLength(b.achievements.filter((a) => a.skills.includes('typescript')).length);
  });

  it('restores filters from the URL query on mount', async () => {
    const b = await content();
    const m = await mountAt('/achievements', '', 'tech=vue');
    expect(cards(m.el)).toHaveLength(b.achievements.filter((a) => a.skills.includes('vue')).length);
    expect(picker(m.el).selected).toEqual(['vue']);
  });

  it('shows an empty state with a clear action when nothing matches', async () => {
    const b = await content();
    const { tech, role } = disjoint(b);
    const m = await mountAt('/achievements', '', `tech=${tech}&role=${role}`);
    expect(text(m.el)).toContain('No achievements match these filters.');
    m.el.querySelector<HTMLButtonElement>('li button')!.click();
    await settle();
    expect(cards(m.el)).toHaveLength(b.achievements.length);
    // "Clear filters" removes the technologies and the role.
    expect(lastNav(m)).toBe('/achievements');
    expect(picker(m.el).selected).toEqual([]);
  });

  it('opening a card asks the shell to navigate', async () => {
    const b = await content();
    const m = await mountAt('/achievements');
    const card = m.el.querySelector<HTMLElement>(`li[data-entity-id="${b.achievements[0]!.id}"] bf-card`)!;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    card.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(m.bus.published.at(-1)).toEqual({
      name: 'nav:request',
      payload: { path: `/achievements/${b.achievements[0]!.id}` },
    });
  });
});

describe('technology filter', () => {
  it('feeds the picker every used technology with its count and category, the top technologies inline, and the categories', async () => {
    const b = await content();
    const m = await mountAt('/achievements');
    const p = picker(m.el);
    const used = rankedIds(b);
    const count = (id: string) => b.achievements.filter((a) => a.skills.includes(id)).length;
    expect(p.options).toEqual(
      b.skills
        .filter((s) => used.includes(s.id))
        .map((s) => ({ value: s.id, label: s.name, count: count(s.id), group: s.category })),
    );
    expect(p.inline).toEqual(topIds(b));
    expect(p.inline).toHaveLength(TOP_TECH_LIMIT);
    expect(p.groups).toEqual(
      b.skillCategories
        .filter((c) => c.skills.some((id) => used.includes(id)))
        .map((c) => ({ id: c.id, label: c.name })),
    );
    expect(p.selected).toEqual([]);
    expect(p.getAttribute('label')).toBe('Technology');
    expect(p.getAttribute('more-label')).toBe('More technologies');
    expect(p.getAttribute('count-noun')).toBe('achievements');
    expect(p.getAttribute('count-noun-one')).toBe('achievement');
  });

  it('selects from ?tech=a,b, reading an encoded comma, de-duplicating, and ignoring unknown ids', async () => {
    const b = await content();
    const [x, y] = topIds(b) as [string, string];
    const m = await mountAt('/achievements', '', `tech=${x}%2C${y},${x},not-a-skill`);
    expect(picker(m.el).selected).toEqual([x, y]);
    const either = b.achievements.filter((a) => a.skills.includes(x) || a.skills.includes(y));
    expect(cards(m.el)).toHaveLength(either.length);
    const unknown = await mountAt('/achievements', '', 'tech=not-a-skill');
    expect(cards(unknown.el)).toHaveLength(b.achievements.length);
    expect(picker(unknown.el).selected).toEqual([]);
  });

  it('a change to two technologies lists achievements with either and writes ?tech=a,b; a role narrows it', async () => {
    const b = await content();
    const [x, y] = topIds(b) as [string, string];
    const m = await mountAt('/achievements');
    await pick(m.el, [x, y]);
    const either = b.achievements.filter((a) => a.skills.includes(x) || a.skills.includes(y));
    expect(cards(m.el).map((c) => c.getAttribute('data-entity-id'))).toEqual(either.map((a) => a.id));
    expect(m.bus.published.at(-1)).toEqual({
      name: 'nav:request',
      payload: { path: `/achievements?tech=${x},${y}`, replace: true },
    });
    expect(picker(m.el).selected).toEqual([x, y]);
    const role = b.roles.find((r) => either.some((a) => a.role === r.id))!;
    await toggleChip(m.el, role.id);
    expect(cards(m.el)).toHaveLength(either.filter((a) => a.role === role.id).length);
    expect(lastNav(m)).toBe(`/achievements?tech=${x},${y}&role=${role.id}`);
  });

  it('an empty change removes tech and keeps the role', async () => {
    const b = await content();
    const role = b.roles[0]!;
    const m = await mountAt('/achievements', '', `tech=${topIds(b)[0]}&role=${role.id}`);
    await pick(m.el, []);
    expect(lastNav(m)).toBe(`/achievements?role=${role.id}`);
    expect(cards(m.el)).toHaveLength(b.achievements.filter((a) => a.role === role.id).length);
  });

  it('leaves the panel, search and focus to the shared picker', async () => {
    const m = await mountAt('/achievements');
    expect(m.el.querySelectorAll('bf-chip-picker')).toHaveLength(1);
    expect(
      m.el.querySelector('[data-testid="tech-panel"], input[type="search"], [data-testid="more-techs"]'),
    ).toBeNull();
  });
});

describe('achievement detail', () => {
  it('shows impact, metrics, technologies, role link, and the linked case study', async () => {
    const b = await content();
    const a = b.achievements.find((x) => x.caseStudy && x.metrics?.length)!;
    const m = await mountAt(`/achievements/${a.id}`, a.id);
    const detail = m.el.querySelector('[data-testid="achievement-detail"]')!;
    expect(detail.querySelector('h1')?.textContent).toBe(a.title);
    for (const i of a.impact) expect(text(detail.querySelector('[data-testid="impact"]')!)).toContain(i);
    for (const metric of a.metrics!)
      expect(text(detail.querySelector('[data-testid="metrics"]')!)).toContain(metric.value);
    const tech = text(detail.querySelector('[data-testid="technologies"]')!);
    for (const id of a.skills) expect(tech).toContain(b.skills.find((s) => s.id === id)!.name);
    const caseStudy = b.caseStudies.find((c) => c.id === a.caseStudy)!;
    expect(text(detail.querySelector('[data-testid="case-study"]')!)).toContain(caseStudy.title);
  });

  it('the role link navigates to the timeline through the bus', async () => {
    const b = await content();
    const a = b.achievements[0]!;
    const m = await mountAt(`/achievements/${a.id}`, a.id);
    const link = m.el.querySelector<HTMLAnchorElement>('[data-testid="role-link"]')!;
    expect(link.getAttribute('href')).toBe(`/timeline#${a.role}`);
    link.click();
    expect(m.bus.published.at(-1)).toEqual({ name: 'nav:request', payload: { path: `/timeline#${a.role}` } });
  });

  it('renders a not-found state for an unknown id', async () => {
    const m = await mountAt('/achievements/ghost', 'ghost');
    expect(text(m.el.querySelector('[data-testid="not-found"]')!)).toContain(
      'There is no achievement called “ghost”',
    );
  });
});

describe('entity:focus', () => {
  it('highlights and scrolls to the focused achievement', async () => {
    const b = await content();
    const target = b.achievements[2]!;
    const m = await mountAt('/achievements');
    getBus('agent').publish('entity:focus', { type: 'achievement', id: target.id });
    await settle();
    const li = m.el.querySelector<HTMLElement>(`li[data-entity-id="${target.id}"]`)!;
    expect(li.dataset['focused']).toBe('true');
    expect((li.querySelector('bf-card') as unknown as { highlighted: boolean }).highlighted).toBe(true);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(m.el.querySelectorAll('li[data-focused="true"]')).toHaveLength(1);
  });

  it('focusing a role highlights every achievement linked to that role', async () => {
    const b = await content();
    const role = b.roles[0]!;
    const m = await mountAt('/achievements');
    getBus('timeline').publish('entity:focus', { type: 'role', id: role.id });
    await settle();
    const focused = [...m.el.querySelectorAll('li[data-focused="true"]')].map((li) =>
      li.getAttribute('data-entity-id'),
    );
    expect(focused).toEqual(b.achievements.filter((a) => a.role === role.id).map((a) => a.id));
  });

  it('ignores focus on entities it does not display, without errors', async () => {
    const m = await mountAt('/achievements');
    getBus('x').publish('entity:focus', { type: 'achievement', id: 'not-here' });
    await settle();
    expect(m.el.querySelectorAll('li[data-focused="true"]')).toHaveLength(0);
  });
});

describe('home page summary', () => {
  const mountSummary = () => mountAt('/', '', '', 'summary');

  it('shows the featured achievements as plain links under an h2, with no shared elements or filters', async () => {
    const b = await content();
    const m = await mountSummary();
    const featured = b.achievements.filter((a) => a.featured);
    expect(m.el.querySelector('h1')).toBeNull();
    const section = m.el.querySelector('section')!;
    expect(m.el.querySelector(`h2#${section.getAttribute('aria-labelledby')}`)?.textContent).toBe(
      'Achievements',
    );
    const items = [...m.el.querySelectorAll('li[data-entity-id]')];
    expect(items.map((li) => li.querySelector('a')!.getAttribute('href'))).toEqual(
      featured.map((a) => `/achievements/${a.id}`),
    );
    expect(items.map((li) => li.querySelector('h3')!.textContent)).toEqual(featured.map((a) => a.title));
    expect(m.el.querySelector('[role="group"]')).toBeNull();
    const shared = [...m.el.querySelectorAll('*')]
      .map((e) => e.localName)
      .filter((n) => n.startsWith('bf-') && !n.startsWith('bf-achievement'));
    expect(shared).toEqual([]);
    expect([...m.el.querySelectorAll('a')].at(-1)?.getAttribute('href')).toBe('/achievements');
    expect(text([...m.el.querySelectorAll('a')].at(-1)!)).toBe('See all achievements →');
  });

  it('shows at most CARD_CHIP_LIMIT technologies per card, then "+N more"', async () => {
    const b = await content();
    const m = await mountSummary();
    const many = b.achievements.find((a) => a.featured && a.skills.length > CARD_CHIP_LIMIT + 1)!;
    const chips = [
      ...m.el.querySelectorAll(`li[data-entity-id="${many.id}"] ul[aria-label="Technologies"] > li`),
    ].map(text);
    expect(chips).toHaveLength(CARD_CHIP_LIMIT + 1);
    expect(chips.at(-1)).toBe(`+${many.skills.length - CARD_CHIP_LIMIT} more`);
  });
});

describe('server store', () => {
  const at = async (view: 'summary' | 'page', path: string, subPath = '') =>
    createServerStore(await content(), view, { path, subPath, query: new URLSearchParams() });

  it('picks the view from the mounted view and the sub-path, not from the URL', async () => {
    const b = await content();
    expect((await at('summary', '/')).view()).toBe('summary');
    expect((await at('page', '/achievements')).view()).toBe('list');
    const detail = await at('page', `/achievements/${b.achievements[0]!.id}`, b.achievements[0]!.id);
    expect(detail.view()).toBe('detail');
    expect(detail.current()).toBe(b.achievements[0]);
  });

  it('is marked as the server, and its bus does nothing', async () => {
    const store = await at('page', '/achievements');
    expect(store.server).toBe(true);
    expect(() => store.setRole('x')).not.toThrow();
    expect(store.bus.publish('nav:request', { path: '/' })).toBe(false);
  });
});
