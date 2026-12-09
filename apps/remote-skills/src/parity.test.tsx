import { afterEach, describe, expect, it } from 'vitest';
import type { ViewName } from '@befreeman/mfe-contract';
import { content, mountAt, text } from '../test/harness';
import { builtEntry, route } from '../test/dist';

/** The facts a visitor sees: each category's heading and its skills (id, text) in order, and the links. */
function facts(root: ParentNode) {
  return {
    headings: [...root.querySelectorAll('h3')].map((h) => text(h)),
    skills: [...root.querySelectorAll<HTMLElement>('[data-entity-id], [data-skill]')].map((n) => ({
      id: n.dataset['entityId'] ?? n.dataset['skill'],
      text: text(n),
    })),
    links: [...root.querySelectorAll('a')].map((a) => a.getAttribute('href')),
  };
}

afterEach(() => document.body.replaceChildren());

describe.each<[ViewName, string]>([
  ['page', '/skills'],
  ['summary', '/'],
])('server and client agree: %s view', (view, path) => {
  it('show the same skills per category in the same order, under the same header', async () => {
    history.replaceState({}, '', path);
    const b = await content();
    const server = document.createElement('div');
    server.innerHTML = await (await builtEntry()).render(view, { content: b, route: route(path) });
    const client = await mountAt(path, 'light', { view });
    expect(facts(server).skills.length).toBeGreaterThan(0);
    expect(facts(server)).toEqual(facts(client.el));
    expect(text(server.querySelector('header'))).toBe(text(client.el.querySelector('header')));
  });
});
