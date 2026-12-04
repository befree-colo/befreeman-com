# Tasks

## 1. Contract (`libs/mfe-contract`)

- [x] 1.1 Add `ViewName`, `JsPolicy`, `RenderEntry`, and `view` on `RemoteContext`; verify `nx test mfe-contract` and `nx run-many -t typecheck` pass with every remote unchanged
- [x] 1.2 Add `fragmentKey(manifest, name, view)`, `fragmentUrl`, the slot envelope builder (declarative shadow root, stylesheet links, `data-remote`/`data-version`/`data-view`/`data-js`), and `REMOTE_RENDERED = ['patents']`; verify unit tests cover key derivation from a manifest with a preview applied, and that the envelope escapes attribute values

## 2. Patents remote renders its views (`apps/remote-patents`)

- [x] 2.1 Move `patentNumber` and `patentUrl` out of `libs/page-templates` into `libs/content` (apps may not import each other, and e2e needs them); verify the existing number-formatting and URL tests pass in their new location
- [x] 2.2 Add `PatentsSummary.svelte` (heading "Patents", the count, the three newest patents with title, number and issue date, a link to `/patents`); make `mount` choose the component from `ctx.view`; verify component tests for 0, 2 and 5 patents
- [x] 2.3 Add `src/ssr.ts` exporting the `RenderEntry` (`summary: never`, `page: visible`) and a Vite SSR build writing `dist/apps/remote-patents/ssr/render.mjs` plus a standalone hashed CSS file; verify `nx build remote-patents` emits both and a test imports `render.mjs` from `dist` in plain Node
- [x] 2.4 Verify server and client agree: a test renders each view with `render.mjs` and mounts it client-side against the same content, then compares the facts shown (titles, numbers, links, order)
- [x] 2.5 The client mount renders only into its own root inside a shadow root that already holds the server markup and `<link>`, leaving both for the shell's swap (5.2) to remove; verify with a mount test that starts from a server-rendered shadow root

## 3. Release tool renders fragments (`tools/release`)

- [x] 3.1 `publish` uploads `ssr/render.mjs` with the remote's other files (the marker is still written last); verify with the existing publish tests plus one for a remote with an SSR entry
- [x] 3.2 Implement `ensureFragments(stores, manifest)`: for each remote with a stored entry and each declared view, render against the manifest's content if the fragment is missing, write it once, and throw a `ReleaseError` naming remote, version, content version and view; verify unit tests for missing, present (no rewrite), remote without an entry (skipped), and render failure
- [x] 3.3 Call `ensureFragments(next)` inside `swap()` so `promote`, `promoteContent`, `rollback` and `init` are all covered, and render against live content in `publish`; verify tests where a content promote re-renders every live remote, a rollback to an older patents version renders it against current content, and a render failure leaves the live manifest unchanged
- [x] 3.4 Update `deploy.ts` ordering, if needed, so that a run releasing both patents and content renders the patents candidate against the new content before promoting either; verify with a `deploy.test.ts` case

## 4. Worker fills slots (`apps/edge`)

- [x] 4.1 Serve `/fragments/<name>/<version>/<content>/<view>.html` from R2 as immutable artifacts; verify Worker tests for hit, miss (404, `no-store`) and path traversal
- [x] 4.2 For HTML page responses, resolve the request's manifest (live or preview-applied, using `applyPreview` and the preview cookie), read the route's fragments named by `bf-slots` in parallel through the Cache API, and stream the page through `HTMLRewriter` to fill empty slots and add stylesheet preloads to `<head>`; verify Worker tests for a live page, a signed preview page, and a page with no remote-rendered slots (byte-for-byte unchanged)
- [x] 4.3 On a missing fragment, leave the slot empty, `console.error` the remote, version, content version and view, and add `x-bf-fragment-missing`; verify with a Worker test
- [x] 4.4 Set page `cache-control: no-cache` with a manifest-aware ETag and support `If-None-Match`; verify with Worker tests that a manifest change changes the ETag

## 5. Shell takes over from fragments (`apps/shell`, `libs/page-templates`, `tools/prerender`)

- [x] 5.1 Routes carry `{ name, view }` slots; add patents to `HOME_REMOTES`. For `REMOTE_RENDERED` remotes, `slot()` emits an empty `data-view` slot with no fallback; `tools/prerender` writes the `bf-slots` meta. Delete `libs/page-templates/src/patents.ts` and the patents fallback; verify template and prerender snapshot tests are updated and contain no patents markup
- [x] 5.2 `mountOne` reuses an existing declarative shadow root, honours `data-js` (`never` → `static`, `visible` → IntersectionObserver, `load` → now), and swaps the SSR root in one frame, removing the `[data-ssr]` root and the fragment's `<link>` at the swap; verify `mounts.test.ts` cases for each policy, the swap, and a mount failure that keeps the server markup and shows the notice
- [x] 5.3 On in-app navigation, fetch fragments from `/fragments/...` and insert them with `setHTMLUnsafe` before applying the policy; on a missing fragment or failed fetch, mount client-side and publish `remote:error` with phase `fragment`; verify router/mount tests for both paths
- [x] 5.4 The architecture view labels a `never` slot as static with its name, framework and version; verify with an `arch-view` test

## 6. Local composition and e2e (`apps/e2e`)

- [x] 6.1 `compose-server.ts` renders fragments on startup from local `ssr/render.mjs` and content, serves `/fragments/...`, and fills slots using the shared `mfe-contract` helpers; verify a shared fixture test gives the same output from the Worker injector and the compose-server injector
- [x] 6.2 Add e2e checks: no-JS `/` contains the patents preview titles and no-JS `/patents` contains every patent; `/` requests no patents remote script; `/patents` takes over with the same facts and CLS ≤ 0.1; navigating `/patents` → `/` shows the preview without mounting patents; a missing fragment (`BF_REMOTE_OVERRIDES` pointing at a version with no fragments) still shows patents via client mount. Verify `pnpm nx e2e e2e` passes
- [x] 6.3 Extend `playwrightSmoke` so a remote-rendered remote also checks that its page slot arrived filled (no `x-bf-fragment-missing`); verify with a smoke test against `wrangler dev`

## 7. Staging verification

- [x] 7.1 After merge and the staging deploy, confirm on staging: no-JS `/` and `/patents` contain patents, `/` loads no patents script, a signed preview of a candidate patents version shows its fragments, and a content-only release changes `/patents` without a shell release. Record the results in this file before approving production
  - 2026-12-04: the content-only release (TODOS-70's `0d58261a9899`) re-rendered `/patents` on staging and production with "Dell Technologies". Still open: the signed-preview check needs a `PREVIEW_SECRET`, and the no-JS and patents-script checks were not re-run
  - 2026-12-04, accepted as is: on staging and production, no-JS `/` serves the server-rendered patents summary (the three newest patents and "See all patents") and `/patents` all 12 patents with their Google Patents links; `/` loads no patents script, only the patents stylesheet. The signed-preview check was not run by hand because the operators no longer hold `PREVIEW_SECRET`; every CI deploy's smoke check already promotes through signed previews with the stored secret, and they have passed (including the patents promotions at `2fdcae0` and `bbf1b87`). The content-only release check is covered by the note above

## Workflow follow-up

- Approve the production deploy once 7.1 is recorded, and repeat the 7.1 checks on production.
- Archive the change, then start TODOS-65 on the same contract.
