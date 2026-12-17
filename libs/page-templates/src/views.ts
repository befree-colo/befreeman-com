import type { CareerContentBundle } from '@befreeman/content';
import { html } from './html';
import type { SafeHtml } from './html';
import type { ViewName } from '@befreeman/mfe-contract/render';
import type { RemoteName, RouteMatch, SectionRemote } from './routes';

/*
 * Static, crawlable markup shared by the pre-renderer and the shell's client-side
 * navigation. Each remote section is a "slot": an empty element marked with the
 * remote and the view it shows. The Worker (or, on in-app navigation, the shell)
 * fills it with the remote's fragment; the shell never puts section markup in it.
 */

const SLOT_MIN_HEIGHT: Record<RemoteName, string> = {
  achievements: 'min-h-[28rem]',
  timeline: 'min-h-[32rem]',
  skills: 'min-h-[30rem]',
  patents: 'min-h-[40rem]',
  agent: 'min-h-[24rem]',
};

/**
 * Space each home page section holds while its summary loads: just under its real height at each breakpoint
 * (measured 2026-12-10), so a late summary barely moves what follows. Re-measure when a summary's content changes.
 */
const SUMMARY_MIN_HEIGHT: Record<SectionRemote, string> = {
  achievements: 'min-h-[144rem] sm:min-h-[83rem] lg:min-h-[61rem]',
  timeline: 'min-h-[53rem] sm:min-h-[40rem] lg:min-h-[38rem]',
  skills: 'min-h-[54rem] sm:min-h-[46rem] md:min-h-[30rem] lg:min-h-[28rem]',
  patents: 'min-h-[47rem] sm:min-h-[40rem] md:min-h-[25rem]',
};

function slot(name: RemoteName, view: ViewName = 'page'): SafeHtml {
  const height = view === 'summary' && name !== 'agent' ? SUMMARY_MIN_HEIGHT[name] : SLOT_MIN_HEIGHT[name];
  return html`<div class="bf-slot relative ${height}" data-slot="${name}" data-view="${view}"></div>`;
}

/**
 * The site-wide agent slot, the same on every page and placed after `<main>`. It holds no space: its fragment is a
 * fixed-position launcher. The shell keeps it outside the route root, so navigation never empties it.
 * `hidden` on the agent's own page, `/ask`, where the page is the conversation and a launcher would link to itself.
 */
export function panelSlot({ hidden = false }: { hidden?: boolean } = {}): SafeHtml {
  return hidden
    ? html`<div class="bf-slot" data-slot="agent" data-view="panel" hidden></div>`
    : html`<div class="bf-slot" data-slot="agent" data-view="panel"></div>`;
}

/** The content the shell's own markup uses. Sections get theirs from their remote. */
export type ShellContent = Pick<CareerContentBundle, 'profile'>;

export function hero(b: ShellContent): SafeHtml {
  const p = b.profile;
  return html`<section id="top" class="bf-hero relative isolate overflow-x-visible overflow-y-clip py-24 sm:py-32" aria-labelledby="hero-name">
    <div class="bf-hero-glow pointer-events-none absolute inset-y-0 -z-10" aria-hidden="true"></div>
    <p class="font-mono text-sm uppercase tracking-[0.25em] text-accent motion-safe:animate-fade">${p.headline}</p>
    <h1 id="hero-name" class="mt-4 font-display text-5xl font-bold motion-safe:animate-rise">${p.name}</h1>
    <p class="mt-6 max-w-3xl text-xl text-ink-muted sm:text-2xl">${p.valueStatement}</p>
    <div class="mt-10 flex flex-wrap gap-4">
      <a class="bf-cta inline-flex items-center rounded-pill bg-accent px-7 py-3.5 font-display text-lg font-semibold text-accent-ink no-underline shadow-md" href="/achievements">See my achievements</a>
      <a class="bf-cta inline-flex items-center rounded-pill bg-surface-raised px-7 py-3.5 font-display text-lg font-semibold text-ink no-underline ring-1 ring-border" href="#contact" data-contact-trigger>Get in touch</a>
    </div>
  </section>`;
}

/** The <main> content for a route. Only the home page's hero needs content. */
export function routeView(route: RouteMatch, b: ShellContent | null): SafeHtml {
  switch (route.kind) {
    case 'home':
      if (!b) throw new Error('the home page hero needs the profile');
      return html`${hero(b)}
        <section id="achievements" class="py-10">${slot('achievements', 'summary')}</section>
        <section id="timeline" class="py-10">${slot('timeline', 'summary')}</section>
        <section id="skills" class="py-10">${slot('skills', 'summary')}</section>
        <section id="patents" class="py-10">${slot('patents', 'summary')}</section>`;
    case 'achievements':
      // Remote-rendered: the achievements remote supplies the list, and each achievement's own page.
      return html`<div class="py-16">${slot('achievements')}</div>`;
    case 'timeline':
      // Remote-rendered: the timeline remote supplies the heading and roles.
      return html`<div class="py-16">${slot('timeline')}</div>`;
    case 'skills':
      // Remote-rendered: the skills remote supplies the heading and skills.
      return html`<div class="py-16">${slot('skills')}</div>`;
    case 'patents':
      // Remote-rendered: the patents remote supplies the heading and list.
      return html`<div class="py-16">${slot('patents')}</div>`;
    case 'ask':
      // Remote-rendered: the agent remote supplies the introduction, the conversation and the contact path.
      return html`<div class="py-16">${slot('agent')}</div>`;
    case 'not-found':
      return notFound();
  }
}

export function notFound(): SafeHtml {
  return html`<div class="py-24">
    <p class="font-mono text-sm uppercase tracking-[0.2em] text-accent">404</p>
    <h1 class="mt-3 font-display text-4xl font-bold">Page not found</h1>
    <p class="mt-4 text-lg text-ink-muted">That page doesn’t exist, but plenty else does.</p>
    <p class="mt-8"><a class="inline-flex rounded-pill bg-accent px-6 py-3 font-semibold text-accent-ink no-underline" href="/">Back to the home page</a></p>
  </div>`;
}
