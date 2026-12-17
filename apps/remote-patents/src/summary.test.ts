import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CareerContentBundle } from '@befreeman/content';
import { formatDate } from '@befreeman/page-templates';
import { patentNumber } from '@befreeman/content';
import { content, mountAt, text } from '../test/harness';

const items = (el: HTMLElement) => [
  ...el.querySelectorAll<HTMLElement>('[data-testid="patents-summary"] li'),
];

async function withPatents(n: number): Promise<CareerContentBundle> {
  const b = await content();
  expect(b.patents.length).toBeGreaterThanOrEqual(n);
  return { ...b, patents: b.patents.slice(0, n) };
}

beforeEach(() => {
  vi.mocked(Element.prototype.scrollIntoView).mockClear();
  history.replaceState({}, '', '/');
});
afterEach(() => document.body.replaceChildren());

describe('patents summary view', () => {
  it('renders its own heading and links to the Patents page', async () => {
    const m = await mountAt('/', { view: 'summary' });
    expect(text(m.el.querySelector('h2'))).toBe('Patents');
    expect(m.el.querySelector('a[href="/patents"]')).not.toBeNull();
    expect(m.el.querySelector('[data-testid="patents"]')).toBeNull();
  });

  it('shows the three newest of five patents with title, number and issue date', async () => {
    const b = await withPatents(5);
    const m = await mountAt('/', { view: 'summary', content: b });
    expect(text(m.el.querySelector('[data-testid="patents-count"]'))).toContain('5 issued U.S. patents');
    const lis = items(m.el);
    expect(lis.map((li) => li.dataset['entityId'])).toEqual(b.patents.slice(0, 3).map((p) => p.id));
    b.patents.slice(0, 3).forEach((p, i) => {
      const li = lis[i]!;
      expect(li.querySelector('h3 a')?.getAttribute('href')).toBe(`/patents#${p.id}`);
      expect(text(li.querySelector('h3'))).toBe(p.title);
      expect(text(li)).toContain(`${patentNumber(p.number)} · ${formatDate(p.issued)}`);
    });
  });

  it('shows both patents when there are only two', async () => {
    const m = await mountAt('/', { view: 'summary', content: await withPatents(2) });
    expect(items(m.el)).toHaveLength(2);
    expect(text(m.el.querySelector('[data-testid="patents-count"]'))).toContain('2 issued U.S. patents');
  });

  it('renders an empty preview without a list when there are no patents', async () => {
    const m = await mountAt('/', { view: 'summary', content: await withPatents(0) });
    expect(items(m.el)).toHaveLength(0);
    expect(m.el.querySelector('ol')).toBeNull();
    expect(text(m.el.querySelector('[data-testid="patents-count"]'))).toContain('0 issued U.S. patents');
    expect(m.el.querySelector('a[href="/patents"]')).not.toBeNull();
  });

  it('does not scroll on the home page even with a hash', async () => {
    history.replaceState({}, '', '/#patents');
    await mountAt('/', { view: 'summary' });
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });
});
