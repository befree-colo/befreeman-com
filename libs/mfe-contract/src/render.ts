import type { DeploymentManifest } from './manifest';
import type { RemoteRoute } from './route';

/**
 * Remote-rendered views. A remote renders its own HTML for each view it supports;
 * the release tool stores the result as a fragment and the Worker streams it into
 * the matching slot. See openspec `remote-rendering`.
 */
export const VIEW_NAMES = ['summary', 'page'] as const;
/** `summary`: the remote's preview on the home page. `page`: its own route. */
export type ViewName = (typeof VIEW_NAMES)[number];

/** When a view loads its remote's JavaScript. */
export const JS_POLICIES = ['never', 'visible', 'load'] as const;
export type JsPolicy = (typeof JS_POLICIES)[number];

export interface ViewSpec {
  js: JsPolicy;
}

export interface RenderInput<TContent = unknown> {
  content: TContent;
  route: RemoteRoute;
}

/**
 * The module a remote-rendered remote publishes as `ssr/render.mjs`: a
 * self-contained ESM bundle the release tool imports in plain Node.
 */
export interface RenderEntry<TContent = unknown> {
  views: Partial<Record<ViewName, ViewSpec>>;
  /** Stylesheets the views need, relative to the remote's versioned root (e.g. `styles.css`). */
  styles: string[];
  /** Inner HTML of the view; the release tool wraps it with `fragmentEnvelope`. */
  render(view: ViewName, input: RenderInput<TContent>): string | Promise<string>;
}

/** Remotes whose pre-rendered markup comes from the remote (until every remote is). */
export const REMOTE_RENDERED: readonly string[] = ['patents', 'timeline', 'skills'];

export function isRemoteRendered(name: string): boolean {
  return REMOTE_RENDERED.includes(name);
}

export function isViewName(value: string | null | undefined): value is ViewName {
  return (VIEW_NAMES as readonly string[]).includes(value ?? '');
}

export function isJsPolicy(value: string | null | undefined): value is JsPolicy {
  return (JS_POLICIES as readonly string[]).includes(value ?? '');
}

/** Storage key of a fragment, independent of any manifest. */
export function fragmentKeyFor(name: string, version: string, contentVersion: string, view: ViewName): string {
  return `fragments/${name}/${version}/${contentVersion}/${view}.html`;
}

/**
 * Storage key of `name`'s `view` fragment under `manifest` (live or preview-applied),
 * or null when the manifest does not reference that remote. Keys come from the
 * manifest, so a page can never pair a fragment with other versions than its manifest.
 */
export function fragmentKey(manifest: DeploymentManifest, name: string, view: ViewName): string | null {
  const remote = manifest.remotes[name];
  return remote ? fragmentKeyFor(name, remote.version, manifest.content.version, view) : null;
}

/** Same-origin URL the shell fetches a fragment from on in-app navigation. */
export function fragmentUrl(manifest: DeploymentManifest, name: string, view: ViewName): string | null {
  const key = fragmentKey(manifest, name, view);
  return key ? `/${key}` : null;
}

/** URL of a stylesheet inside a remote's versioned prefix. */
export function remoteAssetUrl(name: string, version: string, path: string): string {
  return `/remotes/${name}/${version}/${path.replace(/^\.?\//, '')}`;
}

function attr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export interface FragmentParts {
  name: string;
  version: string;
  view: ViewName;
  js: JsPolicy;
  /** Absolute same-origin stylesheet URLs. */
  styles: string[];
  /** The remote's rendered inner HTML (trusted: produced by our own build). */
  html: string;
}

/**
 * The slot envelope every fragment shares: a host element carrying the remote's
 * identity and JavaScript policy, with the markup in a declarative shadow root
 * that links the remote's own stylesheets.
 */
export function fragmentEnvelope(p: FragmentParts): string {
  const links = p.styles.map((href) => `<link rel="stylesheet" href="${attr(href)}">`).join('');
  return (
    `<div class="bf-remote-host" data-remote="${attr(p.name)}" data-version="${attr(p.version)}" data-view="${p.view}" data-js="${p.js}">` +
    `<template shadowrootmode="open">${links}<div class="bf-remote-root" data-ssr>${p.html}</div></template>` +
    `</div>`
  );
}

/** A remote-rendered slot a page declares, e.g. `patents:summary`. */
export interface DeclaredSlot {
  name: string;
  view: ViewName;
}

/** `<meta name="bf-slots" content="patents:summary,…">`: the remote-rendered slots on a pre-rendered page. */
const SLOTS_META = /<meta name="bf-slots" content="([^"]*)"/;
const STYLESHEET = /<link rel="stylesheet" href="([^"]+)">/g;

export function parseSlotsMeta(html: string): DeclaredSlot[] {
  const value = SLOTS_META.exec(html)?.[1];
  if (!value) return [];
  return value
    .split(',')
    .map((s) => s.trim().split(':'))
    .filter((p): p is [string, ViewName] => p.length === 2 && /^[a-z][a-z0-9-]*$/.test(p[0] ?? '') && isViewName(p[1]))
    .map(([name, view]) => ({ name, view }));
}

/** `<link rel="preload" as="style">` tags for every stylesheet the fragments link, deduplicated. */
export function stylesheetPreloads(fragments: Iterable<string>): string {
  const hrefs = new Set<string>();
  for (const fragment of fragments) for (const m of fragment.matchAll(STYLESHEET)) if (m[1]) hrefs.add(m[1]);
  return [...hrefs].map((href) => `<link rel="preload" href="${href}" as="style">`).join('');
}

/**
 * String version of the Worker's slot filling, for Node (the local compose server):
 * puts each fragment inside its empty `[data-slot][data-view]` element and the
 * stylesheet preloads at the end of `<head>`. `fragments` is keyed `name/view`.
 */
export function fillSlotsText(html: string, fragments: Map<string, string>): string {
  const preloads = stylesheetPreloads(fragments.values());
  let out = preloads ? html.replace('</head>', `${preloads}</head>`) : html;
  out = out.replace(/(<(\w+)\b[^>]*\bdata-slot="([a-z][a-z0-9-]*)"[^>]*\bdata-view="(summary|page)"[^>]*>)(<\/\2>)/g, (whole, open: string, _tag, name: string, view: string, close: string) => {
    const fragment = fragments.get(`${name}/${view}`);
    return fragment ? `${open}${fragment}${close}` : whole;
  });
  return out;
}
