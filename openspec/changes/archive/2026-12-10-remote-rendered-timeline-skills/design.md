# Design

## Context

See proposal.md for the motivation. The patents pilot left these pieces in place, all general over any remote:

- **Contract** (`libs/mfe-contract/render`): `RenderEntry` (`views`, `styles`, `render(view, { content, route })`), `fragmentEnvelope`, `fragmentKey`, and `REMOTE_RENDERED`. `isRemoteRendered(name)` decides whether `slot()` in `libs/page-templates` emits an empty `data-view` slot or the shell's fallback markup.
- **Release tool**: publishes `remotes/<name>/<version>/ssr/render.mjs` and renders fragments for every live remote that has one, before every manifest swap.
- **Worker and compose server**: fill empty `data-view` slots with the matching fragment and preload its stylesheet. The compose server imports `dist/apps/remote-<name>/ssr/render.mjs` for any remote that has one.
- **Shell**: honours `data-js` (`never`, `visible`, `load`), mounts into a fresh root inside the fragment's shadow root, and removes the `[data-ssr]` root and its `<link>` in one frame.
- **Patents remote**: the pattern to copy. `src/ssr.ts` exports the entry. `vite.ssr.config.ts` bundles every dependency into `ssr/render.mjs` and writes `styles.css` from the inline CSS.

The two remotes today:

- **Timeline** (Vue 3, Vite + Module Federation). `Timeline.vue` reads a store provided by `mount` (`createTimelineStore(ctx)`, which subscribes to the bus). Each `RoleItem.vue` renders a `bf-card` with a collapsed panel, so the server output holds `bf-card` elements but no `bf-button`. `motion-safe:animate-rise` animates each card in.
- **Skills** (React 19, rspack + Module Federation). `SkillsApp` draws the radar on a `<canvas>` in a layout effect. Its `bf-card` and `bf-button` appear only once a skill is selected, and the server has no selection (the `#skill` hash isn't sent to the server), so its server output holds no `bf-*` elements.
- **Shell** (`libs/page-templates/src/views.ts`): `timelineList` and `skillsList` render the fallbacks, and `sectionHead(...)` puts each section's heading outside its slot. The home page shows the same full sections as `/timeline` and `/skills`.

## Goals / Non-Goals

**Goals:**
- Timeline and skills on the pilot's contract with no changes to the release tool, Worker, compose server or shell mount code.
- JavaScript-free home previews for both sections.

**Non-Goals:**
- Achievements (TODOS-66) and deleting `sectionHead` and the remaining renderers (TODOS-67). `sectionHead` stays because achievements still uses it.
- Server rendering the shared Lit components (declarative shadow DOM for `bf-card`). That's TODOS-66's question, where `bf-card` and `bf-chip` appear in every achievements card.
- Hydration. The replace contract stays.
- Showing responsibilities and achievement links in the no-JavaScript `/timeline`. The server renders the timeline as it first appears, with every role collapsed (see Risks).

## Decisions

### 1. Views and JavaScript policies

| Remote | `summary` (home) | `page` (own route) |
|---|---|---|
| timeline | `never`: header, three most recent roles, link | `visible`: header, interactive timeline |
| skills | `never`: header, categories with top skills, link | `visible`: header, radar, chips, table toggle |

`visible` matches patents. The shell's IntersectionObserver fires at once for a slot already in view, so on `/timeline` and `/skills` the takeover starts as soon as the scripts load.

*Alternative:* `load` for the pages. Rejected: no gain over `visible` for a slot that's already in view, and it differs from patents for no reason.

### 2. Section headers live in each view

Each view renders its own header with the shell's current wording and classes, so the page looks the same:

- Timeline: eyebrow "Career", heading "Timeline", introduction "The roles that shaped how I build software."
- Skills: eyebrow "Toolbox", heading "Skills", introduction "What I work with, and where I have proven it."

`summary` uses an `h2` inside `<section aria-labelledby>`, as `PatentsSummary.svelte` does. `page` uses the `h1` the shell used. The shell keeps only `<section id="timeline">` and `<section id="skills">` around the home slots, so `/#timeline` and `/#skills` anchors still work.

### 3. Summary content

- **Timeline:** `content.roles` is sorted newest first, so the summary takes the first three. Each shows the formatted date range (the remote's `formatRange`), title, company and summary, in a plain list styled like the timeline (an accent dot on a line, no `bf-card`). It ends with a "See full timeline →" link to `/timeline`.
- **Skills:** for each category in `skillCategories` order, it shows the six skills used on the most achievements, ties in skills list order, as static chips with "n/5" proficiency (the page's chip look, without buttons). Then "+N more" when the category has more, and finally an "Explore skills →" link to `/skills`. Ranking by use matches the achievements filter's top technologies.

Neither summary uses `bf-*` elements. A summary is plain markup styled by the remote's stylesheet, as the patents summary is.

*Alternative:* rank skills by proficiency. Rejected: most skills are 4 or 5, so the order would be mostly ties, and use is the evidence the page itself is built on.

### 4. Timeline server render

`src/ssr.ts` builds a store from the content with a no-op bus, using a small `createServerStore(content)` factory beside `createTimelineStore` that shares the computed `achievementsByRole`. It then renders with `createSSRApp` and `renderToString` from `vue/server-renderer`, with `isCustomElement` for `bf-` tags so `bf-card` is emitted as an element. `vite.ssr.config.ts` copies the patents config with `@vitejs/plugin-vue`. `mount` picks `TimelineSummary` or `Timeline` from `ctx.view`.

The `#role` deep link and the focus subscription stay client-only. The server never expands a role.

### 5. Skills server render and the second rspack build

`src/ssr.tsx` renders `SkillsSummary` or `SkillsApp` with `renderToStaticMarkup` from `react-dom/server`. Under the replace contract nothing hydrates, so React's hydration markers aren't wanted. `SkillsApp` receives a no-op bus, the content, `initialTheme: 'light'` and `initialSelected: null`. Its layout effect doesn't run on the server, so the canvas is empty with its fixed size.

A second config, `rspack.ssr.config.mjs`, builds `src/ssr.tsx` for Node:
- `target: 'node'`, `experiments.outputModule`, and `output.library.type: 'module'`.
- `output.filename: 'ssr/render.mjs'`, with every dependency bundled (no `externals`) and `clean: false`, so it doesn't wipe the client build.
- The same `?inline` CSS rule.

A small plugin writes `styles.css` from the bundle's exported `css` after emit, like `writeStyles()` for patents. The build target runs both configs.

*Alternative:* build the skills SSR entry with Vite. Rejected: it would add a second bundler and CSS pipeline to one remote.

### 6. `bf-card` before `ui.js` defines it

The timeline's `styles.css` gets a rule for `bf-card:not(:defined)` that matches the defined card's box: block display, raised surface, radius, padding, shadow and ring, using the same design tokens. Inside it, `[slot="heading"]` is styled as the card heading. The shell's `bf-theme-toggle:not(:defined)` rule is the precedent. After `ui.js` defines `bf-card`, the element upgrades in place and its own shadow styles take over.

*Alternative:* render `bf-card` with Lit SSR (declarative shadow DOM). Deferred to TODOS-66, which needs it for every achievements card. It's a larger change for one card type here.

### 7. No entrance animation over server markup

When the timeline mounts over a server-rendered root (`el.getRootNode()` holds a `[data-ssr]` element), it skips the cards' `animate-rise`, so the takeover doesn't replay the animation the server markup already finished. Skills has no entrance animation on its chips. The radar's grow-in stays, because the canvas was empty.

### 8. Shell changes

`REMOTE_RENDERED` becomes `['patents', 'timeline', 'skills']`. `routeView` renders `slot('timeline', html``, undefined, 'summary')` and the same for skills on home, and `page` slots on `/timeline` and `/skills`, with the `sectionHead` calls for those sections removed. `timelineList` and `skillsList` are deleted with their tests. The empty slots keep their `min-h-*` reservations (summary height for the previews), so the Worker's fill doesn't shift the page.

## Risks / Trade-offs

- [The no-JavaScript `/timeline` loses the responsibilities and achievement links that the shell's fallback showed] → Accepted. Rendering every role expanded would make the takeover collapse them, a large layout shift. Rendering the list view instead would swap modes on takeover. The role summaries stay crawlable, and achievement pages are linked from `/achievements`. Expanding the panels' content into hidden markup can be revisited later.
- [Server and client output drift in the takeover (CLS)] → Same components and content on both sides. The e2e takeover checks compare the roles and skills shown before and after, with CLS at or below 0.1 on `/timeline` and `/skills`.
- [The skills radar canvas is blank until the remote takes over] → It has a fixed size, so nothing moves. The chips and category headings beside it carry the content.
- [`bf-card:not(:defined)` drifts from the real card styles] → The rule uses the same tokens. A browser test in the timeline remote, or the e2e takeover check, compares the undefined and defined card heights.
- [Releasing the shell before the remotes' first fragments exist] → The Worker leaves the slots empty and the shell mounts client-side (the pilot's missing-fragment path), so nothing breaks. One CI run deploys the remotes, which renders fragments on publish, before the Worker.
- [Rollback of timeline or skills to a version from before this change] → `ensureFragments` skips versions with no `render.mjs`. The shell mounts them client-side into empty slots, with no pre-rendered content until the rollback is undone. Same trade-off as patents.

## Migration Plan

1. Merge. CI publishes timeline and skills with their server-render entries. Publishing renders their fragments against live content, and promoting writes them for the next manifest.
2. The same run deploys the Worker with the shell that empties the slots. They fill from the first request.
3. Verify on staging:
   - no-JavaScript `/`, `/timeline` and `/skills` show the previews and pages;
   - `/` requests no timeline or skills scripts;
   - `/timeline` and `/skills` take over with CLS at or below 0.1;
   - a content-only release changes `/timeline` without a shell release.
   Record the results in tasks.md, then approve production.

Rollback: `wrangler rollback` restores the previous shell with its fallbacks. The remotes' new versions can stay, since the old shell doesn't use their fragments.
