import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CareerContentBundle } from '@befreeman/content';
import { content, mountAt, text } from '../test/harness';
import { formatRange } from './format';

const items = (el: HTMLElement) => [
  ...el.querySelectorAll<HTMLElement>('[data-testid="timeline-summary"] li'),
];

async function withRoles(n: number): Promise<CareerContentBundle> {
  const b = await content();
  expect(b.roles.length).toBeGreaterThanOrEqual(n);
  return { ...b, roles: b.roles.slice(0, n) };
}

beforeEach(() => {
  vi.mocked(Element.prototype.scrollIntoView).mockClear();
  history.replaceState({}, '', '/');
});
afterEach(() => document.body.replaceChildren());

describe('timeline summary view', () => {
  it('renders its own h2 header and links to the Timeline page', async () => {
    const m = await mountAt('/', { view: 'summary' });
    const header = m.el.querySelector('header')!;
    expect(text(header.querySelector('p'))).toBe('Career');
    expect(text(header.querySelector('h2'))).toBe('Timeline');
    expect(m.el.querySelector('section')?.getAttribute('aria-labelledby')).toBe(
      header.querySelector('h2')!.id,
    );
    expect(m.el.querySelector('h1')).toBeNull();
    expect(m.el.querySelector('a[href="/timeline"]')?.textContent).toContain('See full timeline');
    // A preview: no interactive timeline, no cards, no toggles.
    expect(m.el.querySelector('[data-testid="timeline"], bf-card, button')).toBeNull();
  });

  it('shows the three most recent of five roles with dates, title, company and summary', async () => {
    const b = await withRoles(5);
    const m = await mountAt('/', { view: 'summary', content: b });
    const lis = items(m.el);
    expect(lis.map((li) => li.dataset['entityId'])).toEqual(b.roles.slice(0, 3).map((r) => r.id));
    b.roles.slice(0, 3).forEach((r, i) => {
      const li = lis[i]!;
      expect(text(li)).toContain(formatRange(r.start, r.end));
      expect(text(li.querySelector('h3'))).toBe(r.title);
      expect(li.querySelector('h3 a')?.getAttribute('href')).toBe(`/timeline#${r.id}`);
      expect(text(li)).toContain(r.company);
      expect(text(li)).toContain(r.summary);
    });
  });

  it('shows both roles when there are only two', async () => {
    const m = await mountAt('/', { view: 'summary', content: await withRoles(2) });
    expect(items(m.el)).toHaveLength(2);
  });

  it('renders no list when there are no roles, but keeps the link', async () => {
    const m = await mountAt('/', { view: 'summary', content: await withRoles(0) });
    expect(m.el.querySelector('ol')).toBeNull();
    expect(m.el.querySelector('a[href="/timeline"]')).not.toBeNull();
  });

  it('does not focus a role from the hash on the home page', async () => {
    const b = await content();
    history.replaceState({}, '', `/#${b.roles[0]!.id}`);
    await mountAt('/', { view: 'summary' });
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });
});

describe('timeline page view header', () => {
  it('renders the h1 header above the timeline', async () => {
    history.replaceState({}, '', '/timeline');
    const m = await mountAt('/timeline');
    const header = m.el.querySelector('header')!;
    expect(text(header.querySelector('p'))).toBe('Career');
    expect(header.querySelector('h1')?.id).toBe('timeline-heading');
    expect(text(header.querySelector('h1'))).toBe('Timeline');
    expect(text(header)).toContain('The roles that shaped how I build software.');
  });
});
