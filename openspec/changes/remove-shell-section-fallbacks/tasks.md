# Tasks

## 1. One rule for remote rendering (`libs/mfe-contract`, `libs/page-templates`, `tools/prerender`)

- [x] 1.1 Remove `REMOTE_RENDERED` and `isRemoteRendered` from `libs/mfe-contract/src/render.ts`, and their test and README mentions; verify `grep -rn isRemoteRendered` finds nothing outside archived changes and `mfe-contract:test` passes
- [x] 1.2 Make `slot()` in `libs/page-templates/src/views.ts` take only the remote name and view and always render the empty, view-marked slot; drop the `[data-prerendered]` branch, its parameters and the outdated header comment; verify `templates.test.ts` passes
- [x] 1.3 Rename `remoteRenderedSlots()` to `fragmentSlots()` without the filter, and update `tools/prerender/src/render.ts` and the tests; verify `page-templates:test` passes, and `prerender:test` passes with its snapshot unchanged (no `-u`)

## 2. The release tool requires a render entry (`tools/release`)

- [x] 2.1 Make `ensureFragments()` fail with `render-failed` when a remote version has no `ssr/render.mjs`, naming the remote and version; remove `EnsureResult.skipped` and the cache's skipped flag; verify `fragments.test.ts` replaces the two skip cases with one that expects the error and an unchanged manifest, for publish and for rollback
- [x] 2.2 Use `isRegisteredRemote` in `fragmentFailures()` in `smoke.ts`; verify `smoke.test.ts` still checks every remote and skips `ui`

## 3. The shell keeps no fallback markup (`apps/shell`)

- [x] 3.1 Remove the `[data-prerendered]` lookup, hide and restore from `MountManager.mountOne()`, and base the failure notice on whether the slot holds server markup; remove the path for slots with no view marker, and with it `mountRoute`'s `lazy` option (every slot now follows its view's JavaScript policy); verify `mounts.test.ts`
- [x] 3.2 Rewrite `page()` in `mounts.test.ts` to build view-marked slots holding each remote's server-rendered fragment, as the Worker serves them, and turn the assertions about hidden or restored static content into assertions about the remote host, the notice text and role, and the slot state; verify `shell:test` passes and `grep -rn data-prerendered apps libs tools` finds nothing

## 4. Worker test fixtures (`apps/edge`)

- [x] 4.1 Replace the `[data-prerendered]` slots in `injectors.test.ts` and `worker.test.ts` with view-marked slots whose fragment is absent, still asserting that both injectors leave them empty and identical; verify `edge:test` passes

## 5. Docs and project instructions

- [x] 5.1 Update `CLAUDE.md`: the shell owns the loading and error states of remote slots, not "the pre-rendered fallback markup"; a new remote has a server-render entry that publishes its views; section labels stay inside the remote's server-rendered and mounted views; verify by reading the "Everything outside the shell is a micro-frontend" section
- [x] 5.2 Update `docs/operations.md`: "pre-rendered fallback" becomes "server-rendered view" in the deploy step and the `ui` rollback floor (leave the dated verification log as it is), and the remote rollback floor says the release tool refuses a version without a server-render entry; verify by reading those paragraphs

## 6. Verification

- [x] 6.1 Run `pnpm nx run-many -t test,typecheck,lint` and `openspec validate remove-shell-section-fallbacks --strict`; verify both pass
- [x] 6.2 Run the e2e suite and Lighthouse CI locally on a fresh compose server; verify every test passes and no budget changes are needed

## 7. Staging verification

- [x] 7.1 After merge and the staging deploy, confirm on staging:
  - the CI e2e run against staging passed;
  - no-JS `/`, `/achievements`, `/achievements/<id>`, `/timeline`, `/skills` and `/patents` still show their remotes' fragments, with no `x-bf-fragment-missing`;
  - the staging deploy finished without a `render-failed` error. Remotes may be re-released, because they depend on `libs/mfe-contract`.

  Record the results in this file before approving production

  Done 2026-12-12 on `https://staging.befreeman.com` at `5d47f6a` (CI/CD run 48898920748):
  - E2e: pass. The run's "All checks, e2e (axe), Lighthouse CI" job passed. `remote-rendering.spec.ts` and `architecture.spec.ts` against staging: 32 passed, 5 local-only skipped.
  - No-JS pages: pass. `/` fills all four slots, and `/achievements`, `/timeline`, `/skills` and `/patents` each fill their slot. All 19 linked `/achievements/<id>` pages return 200 with the remote's fragment. No response carries `x-bf-fragment-missing`.
  - Deploy: pass. "Deploy staging" finished successfully, so no remote version was refused with `render-failed`.

## Workflow follow-up

- Commit with `TODOS-67` in each subject, open the pull request, and comment its link on TODOS-67.
- Approve production once 7.1 is recorded, and repeat the checks there.
- Archive this change (syncing the two spec deltas) and move TODOS-67 to Done.
