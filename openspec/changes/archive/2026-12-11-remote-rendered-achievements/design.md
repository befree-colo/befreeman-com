# Design

## Context

See proposal.md for the motivation. TODOS-64 and TODOS-65 built the pipeline: a remote publishes `ssr/render.mjs`, the release tool renders fragments from it, the Worker (and the local compose server) fills empty slots, and the shell mounts the remote over the server markup and swaps in one frame.

Three things about achievements don't fit it yet:

- **Sub-pages.** Fragments are keyed `fragments/<remote>/<version>/<content>/<view>.html`. Nothing carries the achievement id.
- **Links made by shared elements.** List cards are `<bf-card [href]>` and the detail page ends in a `<bf-button href>`. Both render their `<a>` inside a shadow root, only once `ui.js` defines them.
- **Property-driven controls.** `bf-chip-picker` gets its options as properties, so it has no server output at all.

The shell also has four habits that work against a home page made of independent summaries:

- `MountManager.prepare` mounts the full remote when a fragment is missing, whatever the view.
- An empty slot is blank while its fragment loads.
- `main.ts` fetches the content bundle (44 KB) before doing anything else, on every page.
- `main.ts` waits for `ui.js` before it looks at any slot, although summaries use no shared elements.

A throwaway trial, outside the repo, built the current components with `@angular/platform-server` 22.2.6. It found:

| Question | Result |
|---|---|
| Ahead-of-time build through the existing `@nx/angular-rspack` setup | Works, in about 14 s |
| One self-contained file that runs with no `node_modules` | Works, 2.6 MB (Node only, never sent to browsers) |
| All 19 detail pages, one after another | 125 ms in total |
| Overlapping renders | Crash (`NG0404`): Angular's server platform is shared |
| Development flags left on | Crash (`NG0210`) |
| `renderApplication` without `allowedHosts` | Refused (`NG05706`) |
| Links to detail pages in the list's server HTML | None |

## Goals / Non-Goals

**Goals:**
- Sub-pages as a general part of the contract, not an achievements special case.
- The mounted achievements pages look and behave as they do now.
- The home page shows four independently published summaries, each with its own loading and error state, without any remote's page code or the content bundle.
- Deploy time doesn't grow noticeably.

**Non-Goals:**
- Hydration. The replace contract stays.
- Rendering the shared Lit elements on the server (Decision 4).
- Rendering filtered lists on the server. `?tech=` and `?role=` apply once the remote mounts.
- Not loading `ui.js` on the home page. No home section needs it after this, but the contact dialog does.
- Fetching summaries from the browser on every visit. Placeholders would show each time, but the home page would be slower and its career content would leave the HTML response, which `discoverability` requires.

## Decisions

### 1. Sub-pages: an optional `subPaths` on the entry, and one fragment each

`RenderEntry` gains `subPaths?(content): string[]`. The release tool renders `page` once for the remote's own route and once per sub-path, with `route.subPath` set.

- **Key:** `fragments/<remote>/<version>/<content>/page/<subPath>.html`. The existing `page.html` and `summary.html` keys don't change, so the live fragments of the other remotes stay valid.
- **Validation:** a sub-path must match the content id format (lowercase letters, digits, single hyphens). Anything else fails the release, so a sub-path can't alter a storage key.
- **Page declaration:** the `bf-slots` meta reads `achievements:page/<id>`. `parseSlotsMeta` returns the sub-path, and the Worker passes it to `fragmentKey`. A page has one slot per remote and view, so slot filling itself doesn't change.
- **Serving:** the Worker's artifact route accepts the new key shape. The shell passes `route.subPath` to `fragmentUrl`.

*Alternative:* a third view, `detail`. Rejected: it still needs the id, and views say how a section is used, not which entry it shows.

*Alternative:* put every detail in one fragment. Rejected: each page would download all 19.

### 2. Views and JavaScript policies

| View | JavaScript | Content |
|---|---|---|
| `summary` (home) | `never` | header, featured cards, "See all achievements →" |
| `page`, no sub-path | `visible` | header, reserved filter space, every card |
| `page`, sub-path | `visible` | the detail article |

`summary` is a new `AchievementsSummaryComponent` in plain markup with no `bf-*` elements, like the other three previews. It keeps the look of the shell's current cards: the whole card is a link, with an `h3` title and at most five technologies, then "+N more". `mount` picks the component from `ctx.view` instead of guessing from the path, and the store's `featured` view goes away. The new shell never mounts a `summary`; the old one does until the Worker deploy finishes.

The contract now says a `summary` is always `never`, and the release tool rejects an entry that declares anything else. Timeline, skills and patents already comply.

Section headers move into the remote with today's wording and classes: `h2` in `summary`, `h1` on the list. The detail page already has its own `h1`.

### 3. Angular server render

`src/ssr.ts` calls `renderApplication` with `bootstrapApplication(AppComponent, …, context)`, zoneless change detection, `provideServerRendering()`, and a store built by a new `createServerStore(content, route)` with a no-op bus. It returns only the app root's markup, without the surrounding document.

- **One render at a time.** The entry queues its own renders. The release tool renders in sequence, but the compose server handles overlapping requests, and the contract doesn't tell callers to avoid overlap.
- **Build:** `rspack.ssr.config.mjs` reuses `createConfig` from `@nx/angular-rspack` with `src/ssr.ts` as its entry, then sets: Node target, ESM output to `ssr/render.mjs`, no split or async chunks, Node package resolution, and `ngDevMode: false`, `ngServerMode: true`, `ngJitMode: false`. It runs after the client build without cleaning the output, and writes `styles.css` as the skills build does.
- **Packages:** `@angular/platform-server`, pinned to the version of the other Angular packages. Only the server entry imports it.

*Alternative:* compile templates at render time (JIT), as the unit tests do. Rejected: the server would run differently compiled templates from the browser, and strict template checks wouldn't cover the entry.

### 4. Shared elements: plain links and placeholder styles, not Lit server rendering

The list page has 19 cards and 93 chips. Lit's server renderer repeats the component stylesheet (20 KB) inside every element, which adds about 2.3 MB to the page. It also needs Lit's hydration support in `ui.js`, or each element would render its content twice. So the server markup keeps `bf-card` and `bf-chip` as elements, with two additions.

- **Styles before they're defined.** The remote's `styles.css` gets `:not(:defined)` rules for `bf-card` (raised and glow) and `bf-chip` that match the defined boxes, as the timeline does for `bf-card`.
- **Server variants for links.** `store.server` is true only in the server store:
  - Card: the heading is `<a slot="heading" href="/achievements/<id>">`. In the browser it stays a `<span>` and the card itself is the link, so links are never nested.
  - "More achievements from this role": a plain `<a>` styled like the small secondary button.

*Alternative:* use a heading link in the browser too, stretched over the card. Rejected for now: it changes the hover effect, focus ring and link name of every card, for no gain to visitors with JavaScript.

### 5. Filters reserve their space

In the server markup, the filter block holds plain chips for the same top technologies, the "More technologies" button and the role chips, all with `visibility: hidden`. They take the space the real filters will use at any width, but can't be seen, focused or read out. "Showing N of N achievements" stays visible, because it's true.

*Alternative:* render `bf-chip-picker` and let it fill in. Rejected: it's empty until the remote mounts, so the list would jump down.

*Alternative:* a fixed minimum height. Rejected: the chips wrap differently at each width.

### 6. Takeover

As with the timeline, when the remote mounts over a `[data-ssr]` root it skips the metric cards' entrance animation, which the server markup has already played.

### 7. Addresses that don't exist

`/achievements/<unknown>` has no pre-rendered page. The Worker serves the 404 page, then the shell routes to the achievements remote, which shows "Achievement not found". The shell will ask for a fragment that doesn't exist. For a sub-path, a 404 from storage means "no such page", so the shell mounts the remote without publishing `remote:error`. The Worker still logs the miss when a pre-rendered page declared the sub-page, which is the case that needs attention.

### 8. Storage calls

`ensureFragments` runs up to three times per promotion, and each check or write starts a Wrangler process. With 21 achievements fragments instead of two, in sequence at two to three seconds each, that adds minutes per deploy. Two changes keep it short:

- **Remember what exists.** Fragments are written once, so a key seen or written is remembered for the rest of the run.
- **Parallel storage calls.** Up to eight at a time against Cloudflare. Local mode stays sequential, because its processes share one database file. Rendering stays sequential.

### 9. Shell changes

`REMOTE_RENDERED` gains `achievements`. `routeView` renders empty slots on `/`, `/achievements` and `/achievements/<id>`, keeping `<section id="achievements">` so `/#achievements` still works. `achievementsList`, `achievementDetail`, `achievementCard`, `sectionHead` and `CARD_CHIP_LIMIT` are deleted from `libs/page-templates`. The fallback branch of `slot()` and the shell's `[data-prerendered]` handling stay for TODOS-67.

### 10. Budgets

CSS moves from script to stylesheet weight on three pages, and the home page stops loading the achievements remote. All four numbers for `/` and `/achievements` are re-measured with Lighthouse locally and set about 15% above, as `budgets.json` prescribes. That lowers the home page's script budget as well as raising stylesheet ones.

### 11. A missing summary is an error, not a reason to load the remote

| Fragment missing | What the shell does |
|---|---|
| `summary` | Fetches it once. If that fails, shows the error state |
| `page` | Mounts the remote client-side, as today |
| `page` with a sub-path | Mounts the remote; a 404 isn't reported (Decision 7) |

The error state sits in the slot: "Achievements couldn't be loaded.", a "Try again" button, and a link to the section's page. The link works because a section page has its own fragment, and mounts client-side if that is missing too. The shell still publishes `remote:error` with phase `fragment`, and the architecture view shows the section as unavailable with the version it tried.

"Try again" puts the placeholder back and fetches again. A 404 from the Worker is `no-store`, so a retry really asks again. If it succeeds, focus moves to the section, because the button it was on is gone. If it fails, the error returns with focus on the button.

*Alternative:* keep mounting the full remote. Rejected: it downloads hundreds of kilobytes to show a preview, and hides a broken release.

### 12. Placeholders are styles on the slot, not markup in it

The Worker and compose server fill slots that are empty in the pre-rendered HTML, and `fillSlotsText` matches on that. So the skeleton is drawn by the shell's stylesheet on the slot itself, and the slot stays empty:

- **Before the shell starts:** `.bf-slot[data-view]:empty`, only while `theme-init.js` has marked the page as running JavaScript and the shell hasn't failed to start. Without JavaScript, a skeleton would never resolve.
- **After it starts:** the shell sets `data-placeholder` while it waits, because the architecture label means the slot is no longer `:empty`.

It applies to `summary` and `page` slots. Details:

- It appears after 150 ms, so fast navigations don't flash, and its shimmer is off under `prefers-reduced-motion`.
- Each slot reserves its section's measured height at phone and desktop widths, in place of today's shared `18rem` for summaries, so sections below don't jump.
- The fragment is revealed once its stylesheet has loaded, failed or timed out, so it never shows unstyled first.
- Slots get `aria-busy`, and one visually hidden status for the whole page says that sections are loading. Four separate announcements would be noise.

*Alternative:* skeleton markup in the pre-rendered slot. Rejected: both slot fillers would have to replace content instead of filling empty elements, and the skeleton would be sent with every page.

### 13. The content bundle loads on demand

The shell wraps `fetchContent` in a loader that fetches once, shares the promise, and forgets a failure so the next caller can try again.

| When | Needs the bundle? |
|---|---|
| Direct visit to `/` | No. The hero, brand, footer and title are pre-rendered |
| Any section page | Yes, for the remote. Requested alongside its fragment |
| In-app navigation to `/` | Yes, for the hero. Section pages have already loaded it |
| Opening the contact dialog | Yes, for the obfuscated email token |

- **Section pages don't wait for it.** The shell renders the slot and its placeholder at once. Titles need only the profile name, which the header already shows. An achievement's title is set when the bundle arrives.
- **Contact dialog.** Its links become pre-rendered, like the footer's. The email button appears once the token has loaded. The token isn't embedded in the page, because it's kept out of the HTML on purpose.
- **Failure.** On a section page it counts as that remote failing to load: the server markup stays, with the existing notice. On navigation to `/`, the shell falls back to a full page load, which needs no bundle.
- **Shared components.** Only mounting waits for `ui.js` now; summaries don't.

*Alternative:* split the bundle by section. Rejected: the sections reference each other (achievements name roles and skills), and `career-content` requires a single bundle.

### 14. Architecture view

The `static` slot state becomes `summary`, so a home section reads `timeline · vue · <version> · summary`. While waiting it reads `loading`, and after a failure `unavailable · tried <version>`, as now.

## Risks / Trade-offs

- [Visitors rarely see the composition happen, because the Worker fills summaries in first] → Chosen for speed and crawlers. The architecture view names each section's remote, framework and version, and in-app navigation shows sections arriving separately.
- [A broken summary is now visible to visitors instead of hidden by a client mount] → The release tool won't change the manifest until every fragment exists, the Worker logs each miss, and the error offers a retry and a working link.
- [The first in-app navigation from `/` now fetches the bundle] → It runs alongside the fragment, and the page shows its server markup without waiting for it.
- [Reserved heights go stale as content changes] → An end-to-end check fails if a late summary shifts the layout by more than 0.1.
- [A content release can add an achievement whose own page isn't pre-rendered yet] → The list links to it, and in-app navigation works. A direct visit gets the 404 page until JavaScript loads. CI always releases the shell with content, so this only affects manual content-only releases. Documented in `docs/operations.md`.
- [A filtered link such as `/achievements?tech=vue` shows every card, then the filtered list] → This is today's behavior. The swap replaces the list, so it isn't counted as layout shift.
- [Server and client markup drift] → Both come from the same components, with two `@if (store.server)` branches. Parity tests compare the facts, order and link targets of each view.
- [Placeholder styles drift from the real elements] → A browser check compares card and chip sizes before and after `ui.js` defines them, within 2px.
- [Angular changes its server renderer] → The version is pinned with the other Angular packages, and a test imports the built file in plain Node.
- [Parallel Wrangler calls hit a rate limit] → The limit of eight is one constant. A failed write fails the release before the manifest changes, and a re-run continues from what was stored.

## Migration Plan

1. Merge. CI publishes achievements with its server-render entry, renders its 21 fragments against the live content, and promotes it.
2. The same run deploys the Worker and the shell that empties the slots. Until then the old shell serves its own fallback, and once the new remote mounts the section header may appear twice for the minutes between the two steps.
3. Verify on staging, record the results in tasks.md, then approve production.

Rollback: `wrangler rollback` restores the previous Worker and shell with their fallbacks. Rolling back only the achievements remote to a version without a server-render entry has no summary, so the home page shows that section's error. `/achievements` still mounts, without its section header. Roll the shell back with it. The same applies to the other remotes, and `docs/operations.md` will say so.
