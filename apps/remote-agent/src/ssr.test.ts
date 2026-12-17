// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { content } from '../test/harness';
import { builtEntry, route } from '../test/dist';

declare const __DIST_DIR__: string;

describe('built server-render entry (dist/apps/remote-agent/ssr/render.mjs)', () => {
  it('declares a panel view that loads on interaction and links no stylesheet, and a visible page view', async () => {
    const entry = await builtEntry();
    expect(entry.views).toEqual({ panel: { js: 'interaction', styles: [] }, page: { js: 'visible' } });
    expect(entry.styles).toEqual(['styles.css']);
    expect(existsSync(`${__DIST_DIR__}/styles.css`)).toBe(true);
    expect(readFileSync(`${__DIST_DIR__}/styles.css`, 'utf8')).toBe(entry.css);
  });

  it('renders the panel view: the launcher, a plain link to /ask, with its few rules inline', async () => {
    const html = await (
      await builtEntry()
    ).render('panel', { content: await content(), route: route('/ask') });
    expect(html).toMatch(
      /^<style>\.bf-launcher\{[^<]*<\/style><a class="bf-launcher" href="\/ask" data-agent-launcher[^>]*>.*Ask about my career<\/a>$/,
    );
    expect(html).not.toMatch(/<script|<button|<form|<link/);
    expect(html.length).toBeLessThan(1200);
  });

  it('renders the page view: the introduction, the note that the agent needs JavaScript, and the contact path', async () => {
    const b = await content();
    const html = await (await builtEntry()).render('page', { content: b, route: route('/ask') });
    expect(html).toContain('<h1 id="ask-heading"');
    expect(html).toContain('Ask about my career');
    expect(html).toContain(b.profile.name.replace(/'/g, '&#x27;'));
    expect(html).toContain('needs JavaScript');
    expect(html).toContain('href="#contact"');
    expect(html).not.toMatch(/<form|<textarea|<!--\$/);
  });

  it('has no summary view', async () => {
    await expect(async () =>
      (await builtEntry()).render('summary', { content: await content(), route: route('/') }),
    ).rejects.toThrow(/no summary view/);
  });
});
