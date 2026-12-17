import { afterEach, describe, expect, it } from 'vitest';
import type { ViewName } from '@befreeman/mfe-contract';
import { content, mountAt, text } from '../test/harness';
import { builtEntry, route } from '../test/dist';

/** The facts a visitor sees: each role's id, text, and link targets, in order. */
function facts(root: ParentNode) {
  return [...root.querySelectorAll<HTMLElement>('[data-entity-id]')].map((li) => ({
    id: li.dataset['entityId'],
    text: text(li),
    links: [...li.querySelectorAll('a')].map((a) => a.getAttribute('href')),
  }));
}

afterEach(() => document.body.replaceChildren());

describe.each<[ViewName, string]>([
  ['page', '/timeline'],
  ['summary', '/'],
])('server and client agree: %s view', (view, path) => {
  it('show the same roles in the same order, under the same header', async () => {
    history.replaceState({}, '', path);
    const b = await content();
    const server = document.createElement('div');
    server.innerHTML = await (await builtEntry()).render(view, { content: b, route: route(path) });
    const client = await mountAt(path, { view });
    expect(facts(server).length).toBeGreaterThan(0);
    expect(facts(server)).toEqual(facts(client.el));
    expect(text(server.querySelector('header'))).toBe(text(client.el.querySelector('header')));
    const links = (root: ParentNode) =>
      [...root.querySelectorAll(':scope a:not([data-entity-id] a)')].map((a) => a.getAttribute('href'));
    expect(links(server)).toEqual(links(client.el));
  });
});
