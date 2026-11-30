import { afterEach, describe, expect, it } from 'vitest';
import type { ViewName } from '@befreeman/mfe-contract';
import { content, mountAt, text } from '../test/harness';
import { builtEntry, route } from '../test/dist';

/** The facts a visitor sees: each entry's id, text, and link targets, in order. */
function facts(root: ParentNode) {
  return [...root.querySelectorAll<HTMLElement>('[data-entity-id]')].map((li) => ({
    id: li.dataset['entityId'],
    text: text(li),
    links: [...li.querySelectorAll('a')].map((a) => a.getAttribute('href')),
  }));
}

afterEach(() => document.body.replaceChildren());

describe.each<[ViewName, string]>([
  ['page', '/patents'],
  ['summary', '/'],
])('server and client agree: %s view', (view, path) => {
  it('show the same facts in the same order', async () => {
    const b = await content();
    const server = document.createElement('div');
    server.innerHTML = await (await builtEntry()).render(view, { content: b, route: route(path) });
    const client = await mountAt(path, { view });
    expect(facts(server).length).toBeGreaterThan(0);
    expect(facts(server)).toEqual(facts(client.el));
    expect(text(server.querySelector('header'))).toBe(text(client.el.querySelector('header')));
  });
});
