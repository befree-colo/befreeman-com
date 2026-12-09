import type { Achievement, CareerContentBundle, Role, Skill } from '@befreeman/content';
import { formatYearMonth, html, raw } from './html';
import type { SafeHtml } from './html';
import { isRemoteRendered } from '@befreeman/mfe-contract/render';
import type { ViewName } from '@befreeman/mfe-contract/render';
import type { RemoteName, RouteMatch } from './routes';

/*
 * Static, crawlable markup shared by the pre-renderer and the shell's client-side
 * navigation. Each remote section is a "slot": its static fallback lives in
 * [data-prerendered] and stays visible if the interactive remote fails.
 * A remote-rendered remote's slot is empty, marked with the view it shows: the
 * Worker (or, on in-app navigation, the shell) fills it with the remote's fragment.
 */

const SLOT_MIN_HEIGHT: Record<RemoteName, string> = {
  achievements: 'min-h-[28rem]',
  timeline: 'min-h-[32rem]',
  skills: 'min-h-[30rem]',
  patents: 'min-h-[40rem]',
};

function slot(name: RemoteName, inner: SafeHtml, labelledBy?: string, view: ViewName = 'page'): SafeHtml {
  if (isRemoteRendered(name)) {
    const height = view === 'summary' ? 'min-h-[18rem]' : SLOT_MIN_HEIGHT[name];
    return html`<div class="bf-slot relative ${height}" data-slot="${name}" data-view="${view}"></div>`;
  }
  return html`<div
    class="bf-slot relative ${SLOT_MIN_HEIGHT[name]}"
    data-slot="${name}"
    ${labelledBy ? raw(`aria-labelledby="${labelledBy}"`) : ''}
  >
    <div class="bf-prerendered" data-prerendered>${inner}</div>
  </div>`;
}

function sectionHead(id: string, eyebrow: string, title: string, lede: string, level: 1 | 2 = 2): SafeHtml {
  const heading =
    level === 1
      ? html`<h1 id="${id}" class="font-display text-4xl font-bold">${title}</h1>`
      : html`<h2 id="${id}" class="font-display text-3xl font-bold">${title}</h2>`;
  return html`<header class="mb-10 max-w-3xl">
    <p class="mb-3 font-mono text-sm uppercase tracking-[0.2em] text-accent">${eyebrow}</p>
    ${heading}
    <p class="mt-4 text-lg text-ink-muted">${lede}</p>
  </header>`;
}

const roleById = (b: CareerContentBundle) => new Map(b.roles.map((r) => [r.id, r]));
const skillById = (b: CareerContentBundle) => new Map(b.skills.map((s) => [s.id, s]));

/**
 * Technology chips a card shows before "+N more" (all of them when only one would be hidden). Keep in step
 * with the achievements remote's `CARD_CHIP_LIMIT`.
 */
export const CARD_CHIP_LIMIT = 5;

function achievementCard(a: Achievement, roles: Map<string, Role>, skills: Map<string, Skill>): SafeHtml {
  const role = roles.get(a.role);
  const chip = 'rounded-pill bg-surface-sunken px-3 py-1 text-xs text-ink';
  const shown = a.skills.length > CARD_CHIP_LIMIT + 1 ? a.skills.slice(0, CARD_CHIP_LIMIT) : a.skills;
  const more = a.skills.length - shown.length;
  return html`<li>
    <a
      href="/achievements/${a.id}"
      class="group flex h-full flex-col rounded-lg bg-surface-raised p-6 text-ink no-underline shadow-md ring-1 ring-border transition-transform duration-token-base ease-standard hover:-translate-y-1 hover:ring-accent"
    >
      <h3 class="font-display text-xl font-bold group-hover:text-accent">${a.title}</h3>
      ${role ? html`<p class="mt-1 text-sm text-ink-muted">${role.title} · ${role.company}</p>` : ''}
      <p class="mt-3 text-ink-muted">${a.summary}</p>
      <ul class="mt-auto flex flex-wrap gap-2 pt-4" aria-label="Technologies">
        ${shown.map((id) => html`<li class="${chip}">${skills.get(id)?.name ?? id}</li>`)}
        ${more > 0 ? html`<li class="${chip}">+${more} more</li>` : ''}
      </ul>
    </a>
  </li>`;
}

export function achievementsList(b: CareerContentBundle, opts: { featuredOnly?: boolean } = {}): SafeHtml {
  const roles = roleById(b);
  const skills = skillById(b);
  const items = opts.featuredOnly ? b.achievements.filter((a) => a.featured) : b.achievements;
  return html`<ul class="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
    ${items.map((a) => achievementCard(a, roles, skills))}
  </ul>`;
}

export function achievementDetail(b: CareerContentBundle, id: string): SafeHtml {
  const a = b.achievements.find((x) => x.id === id);
  if (!a) {
    return html`<div class="py-16">
      <h1 class="font-display text-4xl font-bold">Achievement not found</h1>
      <p class="mt-4 text-ink-muted">There is no achievement called “${id}”.</p>
      <p class="mt-6"><a href="/achievements">See all achievements</a></p>
    </div>`;
  }
  const role = roleById(b).get(a.role);
  const skills = skillById(b);
  const caseStudy = a.caseStudy ? b.caseStudies.find((c) => c.id === a.caseStudy) : undefined;
  return html`<article class="max-w-3xl">
    <p class="mb-3"><a href="/achievements" class="text-sm">← All achievements</a></p>
    <h1 class="font-display text-4xl font-bold">${a.title}</h1>
    ${role
      ? html`<p class="mt-3 text-ink-muted">
          <a href="/timeline#${role.id}">${role.title} · ${role.company}</a>
          ${a.date ? html` · ${formatYearMonth(a.date)}` : ''}
        </p>`
      : ''}
    <p class="mt-6 text-xl">${a.summary}</p>
    <h2 class="mt-10 font-display text-2xl font-bold">Impact</h2>
    <ul class="mt-4 list-disc space-y-2 pl-6">
      ${a.impact.map((i) => html`<li>${i}</li>`)}
    </ul>
    ${a.metrics?.length
      ? html`<dl class="mt-8 grid gap-4 sm:grid-cols-2">
          ${a.metrics.map(
            (m) => html`<div class="rounded-lg bg-surface-raised p-5 ring-1 ring-border">
              <dt class="text-sm text-ink-muted">${m.label}</dt>
              <dd class="mt-1 font-display text-2xl font-bold text-accent">${m.value}</dd>
            </div>`,
          )}
        </dl>`
      : ''}
    <h2 class="mt-10 font-display text-2xl font-bold">Technologies</h2>
    <ul class="mt-4 flex flex-wrap gap-2">
      ${a.skills.map(
        (id) => html`<li><a class="rounded-pill bg-surface-sunken px-3 py-1 text-sm text-ink no-underline" href="/skills#${id}">${skills.get(id)?.name ?? id}</a></li>`,
      )}
    </ul>
    ${a.bodyHtml ? html`<div class="bf-prose mt-10">${raw(a.bodyHtml)}</div>` : ''}
    ${caseStudy
      ? html`<section id="case-study" class="mt-12 rounded-xl bg-surface-raised p-8 ring-1 ring-border">
          <p class="font-mono text-sm uppercase tracking-[0.2em] text-accent">Case study</p>
          <h2 class="mt-2 font-display text-2xl font-bold">${caseStudy.title}</h2>
          <p class="mt-3 text-ink-muted">${caseStudy.summary}</p>
          <div class="bf-prose mt-6">${raw(caseStudy.bodyHtml)}</div>
        </section>`
      : ''}
  </article>`;
}

export function hero(b: CareerContentBundle): SafeHtml {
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

/** The <main> content for a route. */
export function routeView(route: RouteMatch, b: CareerContentBundle): SafeHtml {
  switch (route.kind) {
    case 'home':
      return html`${hero(b)}
        <section id="achievements" class="py-10" aria-labelledby="achievements-heading">
          ${sectionHead('achievements-heading', 'Selected work', 'Achievements', 'Outcomes I delivered, with the evidence behind them.')}
          ${slot('achievements', achievementsList(b, { featuredOnly: true }))}
          <p class="mt-8"><a href="/achievements">See all achievements →</a></p>
        </section>
        <section id="timeline" class="py-10">${slot('timeline', html``, undefined, 'summary')}</section>
        <section id="skills" class="py-10">${slot('skills', html``, undefined, 'summary')}</section>
        <section id="patents" class="py-10">${slot('patents', html``, undefined, 'summary')}</section>`;
    case 'achievements':
      return route.subPath
        ? html`<div class="py-16">${slot('achievements', achievementDetail(b, route.subPath))}</div>`
        : html`<div class="py-16">
            ${sectionHead('achievements-heading', 'Selected work', 'Achievements', 'Outcomes I delivered, with the evidence behind them.', 1)}
            ${slot('achievements', achievementsList(b))}
          </div>`;
    case 'timeline':
      // Remote-rendered: the timeline remote supplies the heading and roles.
      return html`<div class="py-16">${slot('timeline', html``)}</div>`;
    case 'skills':
      // Remote-rendered: the skills remote supplies the heading and skills.
      return html`<div class="py-16">${slot('skills', html``)}</div>`;
    case 'patents':
      // Remote-rendered: the patents remote supplies the heading and list.
      return html`<div class="py-16">${slot('patents', html``)}</div>`;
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
