# Tasks

## 1. Timeline remote renders its views (`apps/remote-timeline`)

- [x] 1.1 Add a section header to `Timeline.vue` (eyebrow "Career", `h1` "Timeline", the shell's introduction and classes) and add `TimelineSummary.vue` (`h2` header in `<section aria-labelledby>`, the three most recent roles with date range, title, company and summary, a "See full timeline →" link to `/timeline`, no `bf-*` elements); verify component tests for 0, 2 and 5 roles and the header levels in both views
- [x] 1.2 Make `mount` choose `TimelineSummary` or `Timeline` from `ctx.view`, and skip the cards' entrance animation when the shadow root already holds a `[data-ssr]` root; verify mount tests for both views and a takeover test (modelled on patents' `takeover.test.ts`) that leaves the server root and `<link>` alone and renders cards without `animate-rise`
- [x] 1.3 Add `createServerStore(content)` beside `createTimelineStore`, sharing `achievementsByRole`, and `src/ssr.ts` exporting the `RenderEntry` (`summary: never`, `page: visible`, `styles: ['styles.css']`) rendered with `createSSRApp` and `renderToString` (`isCustomElement` for `bf-` tags); add `vite.ssr.config.ts` (self-contained `ssr/render.mjs` and `styles.css`) and run both builds from the `build` target; verify `nx build remote-timeline` emits both files and an `ssr.test.ts` imports `render.mjs` from `dist` in plain Node and renders both views
- [x] 1.4 Add the `bf-card:not(:defined)` rule (and its `[slot="heading"]`) to the timeline's `styles.css`, using the card's tokens; verify a browser or e2e check that an undefined card and a defined card of the same role have the same height within 2px
- [x] 1.5 Verify server and client agree: a `parity.test.ts` renders each view with `render.mjs` and mounts it client-side against the same content, then compares the roles shown (titles, companies, dates, order) and the summary's link

## 2. Skills remote renders its views (`apps/remote-skills`)

- [x] 2.1 Add a section header to `SkillsApp` (eyebrow "Toolbox", `h1` "Skills", the shell's introduction and classes) and add `SkillsSummary.tsx` (`h2` header in `<section aria-labelledby>`, each category with at most six skills ranked by achievement count, ties in skills list order, static chips with "n/5", "+N more" when a category has more, an "Explore skills →" link to `/skills`, no `bf-*` elements); verify component tests for the ranking, the tie order, "+N more", and the header levels in both views
- [x] 2.2 Make `mount` choose `SkillsSummary` or `SkillsApp` from `ctx.view`; verify mount tests for both views and a takeover test that leaves the server root and `<link>` alone
- [x] 2.3 Add `src/ssr.tsx` exporting the `RenderEntry` (`summary: never`, `page: visible`, `styles: ['styles.css']`) rendered with `renderToStaticMarkup` (no-op bus, `initialTheme: 'light'`, `initialSelected: null`); add `rspack.ssr.config.mjs` (Node target, ESM `ssr/render.mjs` with every dependency bundled, `clean: false`, a plugin writing `styles.css`) and run both builds from the `build` target; verify `nx build remote-skills` emits both files, the client build is intact, and an `ssr.test.ts` imports `render.mjs` from `dist` in plain Node and renders both views with no hydration markers
- [x] 2.4 Verify server and client agree: a `parity.test.ts` renders each view with `render.mjs` and mounts it client-side against the same content, then compares the skills shown per category (names, proficiency, order) and the summary's link

## 3. Shell hands the sections to the remotes (`libs/mfe-contract`, `libs/page-templates`, `tools/prerender`)

- [x] 3.1 Add `timeline` and `skills` to `REMOTE_RENDERED`; verify `nx test mfe-contract` passes and `isRemoteRendered` is true for both
- [x] 3.2 In `routeView`, render empty `summary` slots for timeline and skills on `/` inside `<section id="timeline">` and `<section id="skills">`, and empty `page` slots on `/timeline` and `/skills`, removing their `sectionHead` calls; delete `timelineList` and `skillsList`; verify `templates.test.ts` asserts the empty `data-view` slots and that no timeline or skills markup or heading remains in shell output
- [x] 3.3 Update `tools/prerender` for the new slots (`bf-slots` meta lists `timeline:summary` and `skills:summary` on `/`, and `timeline:page` and `skills:page` on their routes; page metadata unchanged); verify `prerender.test.ts` and its snapshot

## 4. Local composition and e2e (`apps/e2e`)

- [x] 4.1 Confirm the compose server fills the timeline and skills slots from their local `ssr/render.mjs` with no code change (adding only what's missing); verify `pnpm serve:composed` serves no-JS `/`, `/timeline` and `/skills` with the remote-rendered content
- [x] 4.2 Extend `remote-rendering.spec.ts`:
  - no-JS `/` contains the three newest roles and each category's top skills;
  - no-JS `/timeline` contains every role's title, company, dates and summary;
  - no-JS `/skills` contains every skill's name and proficiency;
  - `/` requests no timeline or skills remote script;
  - `/timeline` and `/skills` take over with the same facts and CLS ≤ 0.1;
  - navigating `/timeline` → `/` shows the preview without mounting timeline;
  - a missing timeline or skills fragment still shows the section via client mount.

  Verify `pnpm nx e2e e2e` passes
- [x] 4.3 Update the existing e2e specs that relied on the shell's timeline and skills fallbacks or headings (`routing`, `timeline`, `responsive`, `a11y`, `seo`, `architecture`, `visual`, `motion`, `budgets`, `csp`, `fixtures`), keeping the architecture view's static labels for the two previews; verify `pnpm nx e2e e2e` passes, including the axe checks in both modes and the stylesheet budgets
- [x] 4.4 Run `pnpm nx run-many -t test,typecheck,lint` and `openspec validate remote-rendered-timeline-skills --strict`; verify both pass

## 5. Staging verification

- [x] 5.1 After merge and the staging deploy, confirm on staging:
  - no-JS `/`, `/timeline` and `/skills` show the previews and pages from the remotes' fragments;
  - `/` loads no timeline or skills script;
  - `/timeline` and `/skills` take over without visible jumps;
  - a content-only release changes `/timeline` without a shell release, if one is available.

  Record the results in this file before approving production

  Done 2026-12-10 on `https://staging.befreeman.com` at `583ebea` (all four remotes at `0.0.0-583ebea`):
  - No-JS `/`, `/timeline` and `/skills`: pass. The previews and pages come from the remotes' fragments, checked with `remote-rendering.spec.ts` against staging (12 passed; the 4 missing-fragment tests are local-only and skipped).
  - `/` loads no timeline or skills script: pass. Both slots stay `static` after scrolling the whole page.
  - Takeover on `/timeline` and `/skills`: pass. CLS is 0 at 1280px and 390px wide, with no console errors.
  - Content-only release: not exercised, as none was available. This deploy released every remote.

  The first deploy attempt (`1fb78c1`) stopped at Lighthouse: the new fragments' stylesheets put `/`, `/timeline` and `/skills` over their stylesheet budgets. `acd381b` re-measured and raised them.

  Repeated 2026-12-10 on `https://befreeman.com` after the production deploy of `583ebea`: the same checks pass (12 passed, 4 local-only skipped; CLS 0 at both widths; no console errors).

## Workflow follow-up

- Commit with `TODOS-65` in each subject, open the PR, and comment its link on TODOS-65.
- Approve production once 5.1 is recorded, and repeat the checks there.
- Archive this change (syncing the three spec deltas) and move TODOS-65 to Done; then start TODOS-66.
