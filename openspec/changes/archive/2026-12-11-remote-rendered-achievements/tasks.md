# Tasks

## 1. Sub-pages in the contract (`libs/mfe-contract`, `libs/page-templates`)

- [x] 1.1 Add optional `subPaths(content)` to `RenderEntry`, and an optional sub-path to `fragmentKeyFor`, `fragmentKey` and `fragmentUrl` (`…/page/<subPath>.html`), rejecting any sub-path that isn't a valid content id; verify `render.test.ts` covers the new keys, unchanged keys without a sub-path, and rejected values such as `../x` and `a/b`
- [x] 1.2 Carry the sub-path in the `bf-slots` meta (`achievements:page/<id>`): `remoteRenderedSlots` writes it and `parseSlotsMeta` returns it, ignoring malformed entries; verify unit tests for both, and document sub-pages in `libs/mfe-contract/README.md`

## 2. Serving sub-pages (`tools/release`, `apps/edge`, `apps/e2e`, `apps/shell`)

- [x] 2.1 Make `ensureFragments` render one `page` fragment per sub-path, naming the sub-path in `render-failed` errors; verify `fragments.test.ts` covers a remote with sub-pages, one without, a content release, and a failing sub-page that leaves the manifest unchanged
- [x] 2.2 Remember existing fragment keys for the rest of the run, and run storage checks and writes up to eight at a time for remote stores and one at a time for local ones, with rendering still sequential; verify tests that a second `ensureFragments` call makes no storage checks, that the limit is respected, and that one failed write fails the call
- [x] 2.3 Let the Worker serve `fragments/…/page/<subPath>.html`, fill slots by sub-path, and include the sub-path in the `fragment-missing` log; verify `worker.test.ts` for a filled detail page, a missing one, and rejected paths
- [x] 2.4 Do the same in the compose server; verify `/achievements/<id>` is filled there once group 3 is built, and that the shared Worker/compose fixture test still passes
- [x] 2.5 Make the shell fetch the route's sub-page fragment on in-app navigation, and mount without publishing `remote:error` when a sub-page fragment answers 404; verify `mounts.test.ts` for both, and that a missing fragment with no sub-path is still reported
- [x] 2.6 Reject a server-render entry whose `summary` policy isn't `never`; verify a `fragments.test.ts` case that names the remote and view, and that all four remotes pass

## 3. Achievements remote renders its views (`apps/remote-achievements`)

- [x] 3.1 Add `createServerStore(content, route)` with a no-op bus and a `server` flag, and drive the view from `ctx.view` in place of the store's `featured` view; verify store tests for both views and the detail sub-path
- [x] 3.2 Add `AchievementsSummaryComponent` (`h2` header in `<section aria-labelledby>`, featured cards as plain links with at most five technologies and "+N more", "See all achievements →", no `bf-*` elements) and the `h1` header on the list; verify component tests for the header levels, the links, the chip limit, and no `bf-*` elements in the summary
- [x] 3.3 Add the server variants: a heading link in each card, a plain link for "More achievements from this role", and the hidden filter placeholder with the same top technologies and roles; verify tests that server markup links to every achievement and contains no focusable or visible filter, and that browser markup is unchanged
- [x] 3.4 Add `:not(:defined)` styles for `bf-card` (raised and glow) and `bf-chip` to `styles.css`, and skip the metric cards' entrance animation when taking over server markup; verify a takeover test modelled on the timeline's
- [x] 3.5 Add `@angular/platform-server` 22.2.6, `src/ssr.ts` (queued renders, `allowedHosts`, root markup only, `subPaths` from the content), `tsconfig.ssr.json` and `rspack.ssr.config.mjs`, and run both builds from the `build` target; verify the client build is intact, `styles.css` is written, and an `ssr.test.ts` copies `render.mjs` to an empty directory, imports it in plain Node, and renders the summary, the list, every detail page, and two overlapping requests
- [x] 3.6 Verify server and client agree: a `parity.test.ts` renders the summary, the list and a detail page with a case study both ways against the same content, then compares titles, summaries, impact, metrics, technologies, order and link targets

## 4. Shell hands achievements to the remote (`libs/mfe-contract`, `libs/page-templates`, `tools/prerender`)

- [x] 4.1 Add `achievements` to `REMOTE_RENDERED`, render empty slots on `/`, `/achievements` and `/achievements/<id>` inside the existing section, and delete the achievements templates, `sectionHead` and `CARD_CHIP_LIMIT`; verify `templates.test.ts` asserts the empty slots and that no achievements markup or heading remains in shell output
- [x] 4.2 Update `tools/prerender` for the new slots, keeping each page's title, description and metadata; verify `prerender.test.ts` and its snapshot
- [x] 4.3 Update `docs/operations.md`: sub-page fragments, parallel storage calls, that a new achievement's own page needs a shell release, how a missing summary looks and is logged, and that rolling a remote back past its first summary needs a shell rollback too; verify the described commands and keys match the code

## 5. Home page composition (`apps/shell`, `libs/page-templates`, `tools/prerender`)

- [x] 5.1 Load the content bundle on demand: a shared loader that retries after a failure, section pages that render before it arrives, achievement titles set when it does, and a full page load when navigation to `/` can't get it; verify unit tests for each, and that a direct visit to `/` never calls it
- [x] 5.2 Pre-render the contact dialog's links, and load the bundle for the email button when the dialog opens; verify the dialog works from `/`, and that the email token isn't in any pre-rendered page
- [x] 5.3 Wait for `ui.js` only before mounting a remote, not before preparing slots; verify a `mounts.test.ts` case where summaries appear while `ui.js` is still pending or has failed
- [x] 5.4 Add the placeholder: slot styles for before and after the shell starts, the 150 ms delay, reduced motion, `aria-busy`, one page-level status, and the reveal once stylesheets settle; give each section its own reserved height; verify unit tests for the states, and that no skeleton shows without JavaScript or after the shell fails to start
- [x] 5.5 Replace client mounting for a missing `summary` with the error state, "Try again" and the link to the section's page; verify `mounts.test.ts` covers a 404, a timeout, a retry that succeeds (focus moves to the section), a retry that fails, `remote:error`, and that a missing `page` still mounts the remote
- [x] 5.6 Rename the `static` slot state to `summary` and update the architecture label; verify `arch-view.test.ts` for loading, summary and unavailable

## 6. End-to-end checks and budgets (`apps/e2e`)

- [x] 6.1 Extend `remote-rendering.spec.ts`:
  - no-JS `/` shows every featured achievement with its link, and "See all achievements";
  - no-JS `/achievements` shows and links every achievement, with no visible filter;
  - no-JS `/achievements/<id>` shows the title, summary, impact and case study;
  - a direct visit to `/` requests no remote script and no content bundle, including after scrolling through every section;
  - with one summary delayed, in-app navigation to `/` shows its placeholder while the others appear, then the summary, with CLS ≤ 0.1 at 1280px and 390px wide;
  - with one summary failing, only that section shows the error, its link opens the section's page, no remote script is requested, and "Try again" recovers once the summary is back (this replaces "a home page missing its previews mounts them client-side");
  - the list and a detail page take over with the same facts and CLS ≤ 0.1, at 1280px and 390px wide;
  - navigating list → detail → home shows each page's own fragment;
  - an unknown id shows "Achievement not found" with no remote failure;
  - a missing detail fragment still shows the achievement;
  - cards and chips keep their size within 2px when the shared elements are defined.

  Verify `pnpm nx e2e e2e` passes
- [x] 6.2 Update the specs that relied on the shell's achievements fallback or a mounted home section (`architecture`, `routing`, `seo`, `motion`, `responsive`, `a11y`, `visual`, `budgets`, `csp`), moving the failed-remote check to `/achievements`, expecting `summary` in place of `static`, and adding axe checks for the placeholder and error states; verify `pnpm nx e2e e2e` passes in both color modes
- [x] 6.3 Re-measure `/`, `/achievements` and a detail page with Lighthouse, set the script and stylesheet budgets about 15% above, and note the measurements in `budgets.json`; verify `pnpm nx run e2e:lighthouse` passes locally **before** opening the pull request
- [x] 6.4 Run `pnpm nx run-many -t test,typecheck,lint` and `openspec validate remote-rendered-achievements --strict`; verify both pass

## 7. Staging verification

- [x] 7.1 After merge and the staging deploy, confirm on staging:
  - no-JS `/`, `/achievements` and every `/achievements/<id>` show the remote's fragments, and the list links to every detail page;
  - `/` loads no remote script and no content bundle, and the architecture view labels all four sections `summary`;
  - blocking one summary in the browser and navigating to `/` shows that section's error, and "Try again" restores it once unblocked;
  - the list and a detail page take over without visible jumps;
  - the staging deploy takes no more than about a minute longer than the previous one;
  - a content-only release changes an achievement's page and `/timeline` without a shell release, if one is available (not exercised for TODOS-65).

  Record the results in this file before approving production

  Done 2026-12-11 on `https://staging.befreeman.com` at `9841853` (all four remotes and `ui` at `9841853`):
  - No-JS `/`, `/achievements` and every `/achievements/<id>`: pass. The list links all 19 achievements, each detail page returns 200 with the remote's fragment, and no response carries `x-bf-fragment-missing`. `remote-rendering.spec.ts` and `architecture.spec.ts` against staging: 32 passed, 5 local-only skipped.
  - `/` loads no remote script and no content bundle, and the architecture view labels all four sections `summary`: pass.
  - Blocked summary on `/`: pass. Only that section shows its error, "Try again" restores it once unblocked, and its link opens the section's page.
  - Takeover on the list and a detail page: pass, with no layout shift at 1280px and 390px wide.
  - Deploy time: pass. The staging deploy took 378s, against 384s for `583ebea`, the last deploy that released every remote. (`cc007f3` took 171s because it released no remote.)
  - Content-only release: not exercised, as none was available. This deploy released every remote.

  Repeated 2026-12-11 on `https://befreeman.com` after the production deploy of `9841853`: the same checks pass (all 19 achievement pages served from fragments with no `x-bf-fragment-missing`; 32 passed, 5 local-only skipped).

## Workflow follow-up

- Commit with `TODOS-66` in each subject, open the pull request, and comment its link on TODOS-66.
- Approve production once 7.1 is recorded, and repeat the checks there.
- Archive this change (syncing the four spec deltas) and move TODOS-66 to Done; then start TODOS-67.
