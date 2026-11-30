# Design

## Context

See proposal.md for the motivation. Today:

- `tools/prerender` fills the built shell template with `routeView()` from `libs/page-templates`. That is the shell's string-template copy of each section, wrapped in `slot()` as a light-DOM `[data-prerendered]` fallback styled by the shell's Tailwind.
- `apps/shell/src/app/mounts.ts` (`mountOne`) appends a new `.bf-remote-host`, calls `attachShadow`, mounts into `.bf-remote-root`, and hides the fallback in one `requestAnimationFrame`. On failure it unhides the fallback and adds a notice.
- `apps/edge` serves `ASSETS` (the pre-rendered shell) unchanged for pages. It serves immutable `remotes/*`, `ui/*` and `content/*` from R2, and `/mfe-manifest.json` with signed preview overrides applied (cookie or query).
- `tools/release` publishes remotes to `remotes/<name>/<version>/`, with a marker written last, and content to `content/content.<hash>.json`. It swaps the manifest atomically in `promote`, `promoteContent` and `rollback`, and `deploy.ts` orchestrates a run per environment.
- The patents remote (Svelte 5, Vite + Module Federation) inlines its Tailwind CSS (`styles.css?inline`) and adopts it into the shadow root at mount.
- `apps/e2e/src/compose-server.ts` is a Node edge emulator used by `serve:composed` and e2e.

## Goals / Non-Goals

**Goals:**
- Make the remote contract, release flow, Worker and shell general enough that TODOS-65 and TODOS-66 only add views to their remotes.
- Patents pilot end to end on staging: both views, a JavaScript-free home preview, and no shell patents markup.

**Non-Goals:**
- Hydration. Replace is the contract; a `hydrate` capability can be added later without changing fragment storage.
- Migrating achievements, timeline or skills (TODOS-65, 66) and deleting the shell's other section renderers (TODOS-67). The shell's home section headings around those slots stay for now.
- Page metadata, OG images and the sitemap. These stay in `tools/prerender`.
- Edge caching of whole pages. Fragment reads are cached instead (see Risks).

## Decisions

### 1. Contract: views, JavaScript policy, and the server-render entry
In `libs/mfe-contract`:

```ts
type ViewName = 'summary' | 'page';
type JsPolicy = 'never' | 'visible' | 'load';
interface RenderEntry<TContent> {
  views: Partial<Record<ViewName, { js: JsPolicy }>>;
  styles: string[]; // relative to the remote's versioned root, e.g. 'styles.css'
  render(view: ViewName, input: { content: TContent; route: RemoteRoute }): string | Promise<string>; // inner HTML
}
```

`RemoteContext` gains `view?: ViewName` (optional in the type so existing remotes and their tests compile unchanged; the shell always sets it). Remotes that aren't remote-rendered get `'page'` on their own route and `'summary'` on home, and can ignore it.

The release tool, not the remote, wraps the rendered HTML in the slot envelope. That keeps the declarative shadow root, stylesheet link and data attributes the same for every remote:

```html
<div class="bf-remote-host" data-remote="patents" data-version="1.4.0-abc" data-view="page" data-js="visible">
  <template shadowrootmode="open">
    <link rel="stylesheet" href="/remotes/patents/1.4.0-abc/assets/patents-<hash>.css">
    <div class="bf-remote-root" data-ssr>…render() output…</div>
  </template>
</div>
```

*Alternative:* each remote emits its own envelope. Rejected because the shell and Worker depend on the envelope, so it belongs to the contract.

### 2. Styles: link the remote's versioned stylesheet; the Worker preloads it
The patents build emits a standalone `styles.css` at the root of its versioned prefix (the version in the path already makes it immutable, so no content hash is needed), and the fragment links it from inside the declarative shadow root. The Worker adds `<link rel="preload" as="style">` to `<head>` for each distinct stylesheet on the page, so the style arrives in parallel with the HTML. The client mount adopts the same CSS (constructable stylesheet, as today); the shell removes the `<link>` together with the SSR root at the swap, so styles never apply twice and the server markup is never unstyled.

*Alternative:* inline `<style>` in each fragment. Rejected because it repeats the full Tailwind output for every remote slot on a page and can't be cached.

### 3. Storage and keys: fragments are separate from versioned artifacts
- Server-render entry: `remotes/<name>/<version>/ssr/render.mjs`. This is a self-contained ESM file published with the remote's other files, under its immutable prefix.
- Fragments: `fragments/<name>/<version>/<contentVersion>/<view>.html`. The Worker reads the stylesheet hrefs to preload from the fragment's own `<link>` tags, so no object metadata is needed.

Keys are worked out from a manifest (`fragmentKey(manifest, name, view)` in `mfe-contract`). The manifest schema doesn't change, and because swaps are atomic a page can't mix versions. Fragment files are write-once: the release tool writes them only if absent, and rendering is deterministic, so re-renders are harmless.

*Alternative:* fragment URLs listed in the manifest. Rejected because it duplicates what the key already states and makes the manifest bigger.

### 4. Release flow: one `ensureFragments(next)` before every swap
`swap()` in `release.ts` is the single point every manifest change goes through: `promote`, `promoteContent`, `rollback` and `init`. Before writing, `ensureFragments(stores, next)` walks every remote in `next` that has `ssr/render.mjs` and, for each declared view, writes the fragment if it's missing. It loads the stored entry (downloaded to a temp dir and imported, with the content bundle read from R2). Any failure throws a `ReleaseError` naming the remote, version, content version and view, and the swap doesn't happen. `publish` also renders the new version against the live content (before writing its published marker), and `promote` ensures the next manifest's fragments before its smoke check, so signed previews and smoke checks always see real fragments whatever order a deploy run promotes in.

This one function covers content releases (every live remote re-renders), rollbacks to older versions, and first releases.

*Alternative:* render only inside `promoteContent` and `promote`. Rejected because `rollback` and future swap paths would be easy to miss.

### 5. Worker: HTMLRewriter fills empty slots
For HTML responses from `ASSETS`, the Worker resolves the request's manifest (live, or with a valid preview applied: the same `applyPreview` path as `/mfe-manifest.json`, including the preview cookie). It then streams the page through `HTMLRewriter`:
- `[data-slot][data-view]:not(:has(*))` (an empty remote-rendered slot): it looks up `fragmentKey`, reads it from R2 and `setInnerContent(html, { html: true })`.
- `head`: it appends a preload for each fragment stylesheet. To know these before `<head>` closes, the Worker fetches the route's fragments up front, in parallel, from the slots the route declares. The prerendered page carries `<meta name="bf-slots" content="patents:summary,…">`, so the Worker doesn't have to parse twice.

It also serves `GET /fragments/<name>/<version>/<content>/<view>.html` as an immutable artifact for in-app navigation, and adds that prefix to `ARTIFACT_ROUTE`.

Page HTML now depends on the manifest, so pages get `cache-control: no-cache` with an ETag over the manifest ETag plus the asset ETag. That matches how `/mfe-manifest.json` is cached.

### 6. Shell: reuse the declarative shadow root; honour the JavaScript policy
`mountOne` changes as follows when the slot holds a `.bf-remote-host[data-view]`:
- `data-js="never"`: nothing loads. The slot is marked `static` (shown that way in the architecture view).
- `visible`: an `IntersectionObserver` defers loading until the slot enters the viewport. `load` mounts right away.
- To mount, it creates a fresh `.bf-remote-root` in the existing `host.shadowRoot` (no `attachShadow`), mounts there while hidden, then in one frame removes the `[data-ssr]` root and the `<link>` and reveals the new root.
- On in-app navigation, the shell renders the route's empty slots, fetches each fragment from `/fragments/...` (with the key worked out from its manifest), and inserts it with `setHTMLUnsafe` so the declarative shadow root is attached. It then applies the same policy.
- If a slot is still empty after the fetch (missing fragment, or the fetch failed), the shell mounts client-side whatever the policy, and logs `remote:error` with phase `fragment`.

### 7. Patents remote
- `src/ssr.ts` exports a `RenderEntry`: views `summary: { js: 'never' }` and `page: { js: 'visible' }`, rendered with `svelte/server` `render()` from `Patents.svelte` and a new `PatentsSummary.svelte`. A second Vite build (`build.ssr`, self-contained bundle) writes `dist/apps/remote-patents/ssr/render.mjs`.
- `patentNumber` and `patentUrl` move from `libs/page-templates` into `libs/content`, beside the patent number schema (module boundaries forbid importing an app, and e2e needs them), and `libs/page-templates/src/patents.ts` is deleted.
- `mount` reads `ctx.view` and mounts the summary or page component.
- CSS is emitted as a file for the `<link>` and still imported inline for adoption. Both come from the same `styles.css`.

### 8. Shell pre-render and routes
`page-templates` gains `PATENTS` on `HOME_REMOTES` and a route-to-view map (`slots: { name, view }[]`). For remote-rendered remotes, `slot()` emits an empty slot with `data-view` and no fallback. A static list (`REMOTE_RENDERED = ['patents']` in `mfe-contract`) decides this until TODOS-67 makes it universal. `tools/prerender` writes the `bf-slots` meta.

### 9. Local composition and e2e
`compose-server.ts` gets the same slot filling as the Worker. It renders fragments on startup from the local `dist/apps/remote-*/ssr/render.mjs` and the local content bundle, and uses the shared `fragmentKey` and envelope helpers from `mfe-contract`. The two injectors (HTMLRewriter in the Worker, a regex over the known empty-slot markup in Node) are kept honest by one shared fixture test: same input page plus fragments gives the same output.

## Risks / Trade-offs

- [The Worker reads R2 on every page request (one read per slot)] → Fragment reads go through the Cache API, keyed by fragment key and cached indefinitely because they're immutable. The reads run in parallel, so latency is that of one read. The Worker test measures the overhead against today's `ASSETS` path.
- [Running stored code in the deploy job (`render.mjs`)] → It comes from our own build, under an immutable prefix that only deploy credentials can write. It runs in the same trust domain as `deploy.ts`. The import uses a temp-file path, never a URL.
- [A crawler that doesn't support declarative shadow DOM sees the content inside `<template>`] → The text is still in the HTML response, which is what the discoverability scenarios assert. Googlebot renders declarative shadow DOM, and the e2e no-JS checks cover it.
- [Server and client output drift in the replace swap (CLS)] → Both come from the same Svelte components and content. An e2e check compares the facts shown before and after the takeover, and CLS stays at or below 0.1.
- [Two slot injectors (Worker and compose server)] → One shared fixture test (Decision 9).
- [Rollback to a version published before this change has no `render.mjs`] → `ensureFragments` skips remotes without an entry. The shell then mounts them client-side, as with a missing fragment, and logs the miss. After this ships, patents versions always have an entry.

## Migration Plan

1. Land the contract, release tool and Worker support first, behind the absence of fragments. With no remote-rendered remotes the Worker passes pages through, so it's safe to deploy.
2. Release patents with its server-render entry. Its first publish renders fragments for the live content.
3. Release the shell with the empty patents slots, the home Patents slot and the `bf-slots` meta. `ensureFragments` has already populated fragments, so the slots fill from the first request.
4. Verify on staging: no-JS `/` and `/patents`, no patents script requests on `/`, a signed preview of a candidate patents version, and a content release re-rendering. Record the result in the change, then approve production.

Rollback: roll the Worker deployment back (`wrangler rollback`) to the previous shell, which carries the shell-rendered patents fallback. The patents remote and Worker support can stay, because the old shell has no empty slots to fill.
