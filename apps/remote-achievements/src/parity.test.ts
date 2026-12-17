import { afterEach, describe, expect, it } from 'vitest';
import { content, mountAt, text } from '../test/harness';
import { renderBuilt } from '../test/dist';

afterEach(() => document.body.replaceChildren());

/** Where an element leads, whether it is a plain link or a shared element that renders one. */
const target = (e: Element) => e.getAttribute('href') ?? (e as Element & { href?: string }).href ?? null;

/** The facts a visitor sees in each entry: its text and where it leads, in order. */
function entries(root: ParentNode) {
  return [...root.querySelectorAll<HTMLElement>('li[data-entity-id]')].map((li) => ({
    id: li.dataset['entityId'],
    text: text(li),
    link: target(li.querySelector('a, bf-card[href]') ?? li.querySelector('bf-card')!),
  }));
}

async function bothWays(view: 'summary' | 'page', path: string, subPath = '') {
  const server = document.createElement('div');
  server.innerHTML = await renderBuilt(view, await content(), path, subPath);
  return { server, client: (await mountAt(path, subPath, '', view)).el };
}

describe('server and client agree', () => {
  it.each([
    ['summary', '/'],
    ['page', '/achievements'],
  ] as const)(
    '%s view: the same achievements in the same order, under the same header',
    async (view, path) => {
      const { server, client } = await bothWays(view, path);
      expect(entries(server).length).toBeGreaterThan(0);
      expect(entries(server)).toEqual(entries(client));
      expect(text(server.querySelector('header')!)).toBe(text(client.querySelector('header')!));
    },
  );

  it('the list’s result count', async () => {
    const { server, client } = await bothWays('page', '/achievements');
    const count = (root: ParentNode) => text(root.querySelector('[data-testid="result-count"]')!);
    expect(count(server)).toBe(count(client));
  });

  it('a detail page with a case study: the same text and link targets', async () => {
    const a = (await content()).achievements.find((x) => x.caseStudy && x.metrics?.length)!;
    const { server, client } = await bothWays('page', `/achievements/${a.id}`, a.id);
    const article = (root: ParentNode) => root.querySelector('article')!;
    expect(text(article(server))).toContain(a.title);
    expect(text(article(server))).toBe(text(article(client)));
    const links = (root: ParentNode) => [...article(root).querySelectorAll('a, bf-button')].map(target);
    expect(links(server)).toEqual(links(client));
    for (const id of ['impact', 'metrics', 'technologies', 'case-study']) {
      const part = (root: ParentNode) => text(root.querySelector(`[data-testid="${id}"]`)!);
      expect(part(server)).toBe(part(client));
    }
  });
});
