import { describe, expect, it } from 'vitest';
import { fillSlotsText } from '@befreeman/mfe-contract/render';
import { rewriteSlots } from '../src/fragments';

/**
 * The Worker (HTMLRewriter) and the local compose server (fillSlotsText) must fill
 * slots identically, or e2e would test a different page from the one production serves.
 */
const PAGE =
  '<!doctype html>\n<html lang="en">\n  <head>\n    <title>Home</title>\n    <meta name="bf-slots" content="patents:summary,patents:page">\n  </head>\n' +
  '  <body>\n    <main id="main">\n' +
  '      <div class="bf-slot relative min-h-[28rem]" data-slot="achievements"><div class="bf-prerendered" data-prerendered><p>static</p></div></div>\n' +
  '      <section id="patents" class="py-20"><div class="bf-slot relative min-h-[18rem]" data-slot="patents" data-view="summary"></div></section>\n' +
  '      <div class="bf-slot relative min-h-[40rem]" data-slot="patents" data-view="page"></div>\n' +
  '    </main>\n  </body>\n</html>\n';

const fragment = (view: string) =>
  `<div class="bf-remote-host" data-remote="patents" data-version="1.0.0-p" data-view="${view}" data-js="never">` +
  `<template shadowrootmode="open"><link rel="stylesheet" href="/remotes/patents/1.0.0-p/styles.css">` +
  `<div class="bf-remote-root" data-ssr><h2>Patents</h2><p>12 issued U.S. patents &amp; more</p></div></template></div>`;

describe('slot injectors agree (Worker vs compose server)', () => {
  it('fill every slot and preload stylesheets once', async () => {
    const all = new Map([
      ['patents/summary', fragment('summary')],
      ['patents/page', fragment('page')],
    ]);
    const worker = await rewriteSlots(PAGE, all);
    expect(worker).toBe(fillSlotsText(PAGE, all));
    expect(worker.match(/rel="preload"/g)).toHaveLength(1);
    expect(worker).toContain('data-view="summary"><div class="bf-remote-host"');
  });

  it('leave a slot empty when its fragment is missing', async () => {
    const some = new Map([['patents/summary', fragment('summary')]]);
    const worker = await rewriteSlots(PAGE, some);
    expect(worker).toBe(fillSlotsText(PAGE, some));
    expect(worker).toContain('data-view="page"></div>');
  });

  it('leave a page untouched when there are no fragments', async () => {
    expect(await rewriteSlots(PAGE, new Map())).toBe(PAGE);
    expect(fillSlotsText(PAGE, new Map())).toBe(PAGE);
  });
});
