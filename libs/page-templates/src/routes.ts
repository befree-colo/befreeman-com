import { isSubPath } from '@befreeman/mfe-contract/render';
import type { ViewName } from '@befreeman/mfe-contract/render';

export const REMOTE_NAMES = ['achievements', 'timeline', 'skills', 'patents', 'agent'] as const;
export type RemoteName = (typeof REMOTE_NAMES)[number];

/** Remotes that present a career section: the ones with a home page summary. */
export type SectionRemote = Exclude<RemoteName, 'agent'>;

export type RouteKind = 'home' | 'achievements' | 'timeline' | 'skills' | 'patents' | 'ask' | 'not-found';

export interface RouteMatch {
  kind: RouteKind;
  /** Normalized path (no trailing slash except root). */
  path: string;
  /** Remote that owns the route's prefix; null for shell pages. */
  owner: RemoteName | null;
  /** Remainder after the owner's prefix, e.g. the achievement id. */
  subPath: string;
  /** Remote slots present on this page, in document order, with the view each shows. */
  slots: RouteSlot[];
}

/**
 * A remote slot on a page: `summary` on the home page, `page` on the remote's own route, `panel` for the
 * site-wide slot every page has after `<main>`.
 */
export interface RouteSlot {
  name: RemoteName;
  view: ViewName;
}

/** Top-level prefix ownership. Each prefix belongs to exactly one remote. */
export const PREFIXES: Record<RemoteName, string> = {
  achievements: '/achievements',
  timeline: '/timeline',
  skills: '/skills',
  patents: '/patents',
  agent: '/ask',
};

/** Remotes shown on the home page, in document order. */
export const HOME_REMOTES: SectionRemote[] = ['achievements', 'timeline', 'skills', 'patents'];

/** Slots on every page, after `<main>`: the career agent's panel. The shell mounts them once and keeps them across navigation. */
export const SITE_WIDE_SLOTS: readonly RouteSlot[] = [{ name: 'agent', view: 'panel' }];

const KIND: Record<RemoteName, Exclude<RouteKind, 'home' | 'not-found'>> = {
  achievements: 'achievements',
  timeline: 'timeline',
  skills: 'skills',
  patents: 'patents',
  agent: 'ask',
};

export function normalizePath(path: string): string {
  const clean = path.split(/[?#]/)[0] || '/';
  return clean.length > 1 ? clean.replace(/\/+$/, '') || '/' : '/';
}

export function matchRoute(rawPath: string): RouteMatch {
  const path = normalizePath(rawPath);
  if (path === '/')
    return {
      kind: 'home',
      path,
      owner: null,
      subPath: '',
      slots: [...HOME_REMOTES.map((name): RouteSlot => ({ name, view: 'summary' })), ...SITE_WIDE_SLOTS],
    };
  for (const name of REMOTE_NAMES) {
    const prefix = PREFIXES[name];
    if (path === prefix || path.startsWith(prefix + '/')) {
      const subPath = decodeURIComponent(path.slice(prefix.length).replace(/^\//, ''));
      // Only achievements has sub-pages; anything deeper elsewhere is unknown.
      if (subPath && (name !== 'achievements' || subPath.includes('/'))) break;
      return {
        kind: KIND[name],
        path,
        owner: name,
        subPath,
        slots: [{ name, view: 'page' }, ...SITE_WIDE_SLOTS],
      };
    }
  }
  return { kind: 'not-found', path, owner: null, subPath: '', slots: [...SITE_WIDE_SLOTS] };
}

/** Every page that should be pre-rendered for the given achievement ids. */
export function prerenderPaths(achievementIds: string[]): string[] {
  return [
    '/',
    '/achievements',
    ...achievementIds.map((id) => `/achievements/${id}`),
    '/timeline',
    '/skills',
    '/patents',
    '/ask',
  ];
}

/** The fragment each slot on `route` is filled with (the Worker fills them), e.g. `patents:summary` or `achievements:page/<id>`. */
export function fragmentSlots(route: RouteMatch): string[] {
  return route.slots.map(
    (s) => `${s.name}:${s.view}${s.view === 'page' && isSubPath(route.subPath) ? `/${route.subPath}` : ''}`,
  );
}
