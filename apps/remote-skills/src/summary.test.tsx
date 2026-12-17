import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CareerContentBundle } from '@befreeman/content';
import { content, mountAt, text } from '../test/harness';
import { PREVIEW_PER_CATEGORY, summarize } from './SkillsSummary';

beforeEach(() => history.replaceState({}, '', '/'));
afterEach(() => document.body.replaceChildren());

const uses = (b: CareerContentBundle, id: string) =>
  b.achievements.filter((a) => a.skills.includes(id)).length;

describe('summarize', () => {
  it('ranks each category by achievement count, keeps skills list order on ties, and counts the rest', async () => {
    const b = await content();
    const categories = summarize(b);
    expect(categories.map((c) => c.id)).toEqual(b.skillCategories.map((c) => c.id));
    for (const [i, c] of categories.entries()) {
      const all = b.skillCategories[i]!.skills;
      expect(c.skills.length).toBe(Math.min(all.length, PREVIEW_PER_CATEGORY));
      expect(c.more).toBe(Math.max(0, all.length - PREVIEW_PER_CATEGORY));
      const counts = c.skills.map((s) => uses(b, s.id));
      expect(counts).toEqual([...counts].sort((x, y) => y - x));
      // Ties keep the skills list order.
      for (let k = 1; k < c.skills.length; k++) {
        if (counts[k] === counts[k - 1])
          expect(all.indexOf(c.skills[k]!.id)).toBeGreaterThan(all.indexOf(c.skills[k - 1]!.id));
      }
      // Nothing left out is used more than the last one shown.
      const shown = new Set(c.skills.map((s) => s.id));
      const last = counts.at(-1) ?? 0;
      for (const id of all.filter((x) => !shown.has(x))) expect(uses(b, id)).toBeLessThanOrEqual(last);
    }
  });

  it('breaks ties in skills list order', () => {
    const skill = (id: string) => ({ id, name: id.toUpperCase(), proficiency: 3, category: 'c' });
    const b = {
      skills: ['a', 'b', 'c'].map(skill),
      skillCategories: [{ id: 'c', name: 'C', skills: ['a', 'b', 'c'] }],
      achievements: [{ skills: ['c'] }],
    } as unknown as CareerContentBundle;
    expect(summarize(b)[0]!.skills.map((s) => s.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('skills summary view', () => {
  it('renders its own h2 header, every category with its top skills and proficiency, and a link to /skills', async () => {
    const b = await content();
    const m = await mountAt('/', 'light', { view: 'summary' });
    const header = m.el.querySelector('header')!;
    expect(text(header.querySelector('p'))).toBe('Toolbox');
    expect(text(header.querySelector('h2'))).toBe('Skills');
    expect(m.el.querySelector('section')?.getAttribute('aria-labelledby')).toBe(
      header.querySelector('h2')!.id,
    );
    expect(m.el.querySelector('h1, canvas, button, bf-card')).toBeNull();
    for (const c of summarize(b)) {
      const section = m.el.querySelector(`[data-category="${c.id}"]`)!;
      expect(text(section.querySelector('h3'))).toBe(c.name);
      const chips = [...section.querySelectorAll<HTMLElement>('li')];
      expect(chips.map((li) => li.dataset['entityId'])).toEqual(c.skills.map((s) => s.id));
      c.skills.forEach((s, i) =>
        expect(text(chips[i]!)).toBe(`${s.name}${s.proficiency}/5, proficiency ${s.proficiency} of 5`),
      );
      expect(text(section.querySelector('[data-testid="more-skills"]'))).toBe(
        c.more ? `+${c.more} more` : '',
      );
    }
    expect(m.el.querySelector('a[href="/skills"]')?.textContent).toContain('Explore skills');
  });

  it('page view keeps the interactive radar under an h1 header', async () => {
    history.replaceState({}, '', '/skills');
    const m = await mountAt('/skills');
    const header = m.el.querySelector('header')!;
    expect(header.querySelector('h1')?.id).toBe('skills-heading');
    expect(text(header)).toContain('What I work with, and where I have proven it.');
    expect(m.el.querySelector('canvas')).not.toBeNull();
  });

  it('ignores a skill hash on the home page', async () => {
    const b = await content();
    history.replaceState({}, '', `/#${b.skills[0]!.id}`);
    const m = await mountAt('/', 'light', { view: 'summary' });
    expect(m.el.querySelector('[aria-pressed="true"]')).toBeNull();
  });
});
