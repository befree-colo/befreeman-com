# Design

## Context

See proposal.md for why. Today, whether a remote is remote-rendered is decided in three ways at once:

- `REMOTE_RENDERED` in `libs/mfe-contract/src/render.ts` lists all four remotes. `isRemoteRendered()` is read by `slot()` and `remoteRenderedSlots()` in `libs/page-templates` and by `fragmentFailures()` in the release smoke check.
- `ensureFragments()` in `tools/release/src/fragments.ts` treats a missing `ssr/render.mjs` as a client-rendered remote. It records the remote in `EnsureResult.skipped` and carries on.
- `MountManager.mountOne()` in the shell looks for a `[data-prerendered]` child in each slot, hides it on mount and shows it again on failure.

The Worker and the compose server already fill only `[data-slot][data-view]` slots, and every slot the shell generates has `data-view`. They need no change.

## Goals / Non-Goals

**Goals:**
- One rule: every registered remote is remote-rendered, and the release tool enforces it.
- No code path, test fixture or doc that describes shell-rendered fallback markup.
- Pre-rendered pages stay byte-for-byte the same.

**Non-Goals:**
- Changing how a page behaves when a fragment is missing. The shell still mounts the remote client-side for a `page` view and shows the section's error for a `summary` view.
- Changing the Worker's or compose server's slot filling.

## Decisions

**Remove the opt-in instead of deriving it from the registry.** `isRemoteRendered(name)` would become `isRegisteredRemote(name)`, which already exists in `@befreeman/mfe-contract/registry`. Keeping a second name for the same test invites someone to add an exception to it later. The smoke check calls `isRegisteredRemote` directly, so `ui` still gets no fragment check.

**Rename `remoteRenderedSlots()` to `fragmentSlots()`.** Without the filter it returns the fragment key of every slot on the route, and the old name suggests some slots are excluded. It has two callers: the prerenderer and its test.

**The release refuses a remote version with no render entry in `ensureFragments()`.** Every command that can change which remote version is live (publish, promote, rollback, init) already calls it before writing the manifest. That makes it the one place that covers all of them. The error is the existing `render-failed` `ReleaseError`, with a message of the form "`timeline@0.0.0-abc` has no server-render entry (`ssr/render.mjs`)". `EnsureResult.skipped` and the cache's "skipped" flag are removed. A remote-and-content pair is then simply known to have its fragments, or not. Alternative considered: checking in `publish` only. Rejected, because rollback and init could still make an old version without an entry live.

**`slot()` takes only the remote name and view.** The `inner` and `labelledBy` parameters existed only for fallback markup. Each slot's minimum height still depends on the view (`SUMMARY_MIN_HEIGHT` or `SLOT_MIN_HEIGHT`), exactly as for remote-rendered slots today, so the generated HTML is unchanged.

**Every slot follows its view's JavaScript policy.** `prepare()` also handled slots with no view marker, mounting them near the viewport on the home page through `mountRoute`'s `lazy` option. Only fallback slots lacked a marker, so that branch and the option go. A slot is always filled from its fragment, then mounted as its policy says.

**The shell's failure notice keys on server markup alone.** With no `[data-prerendered]`, the notice says "you're seeing a static version" when the slot holds the remote's server-rendered view, and "is unavailable right now" when it doesn't, such as when a fragment was missing. That is what it says today for those two cases.

**Shell test fixtures use real slot shapes.** `page()` in `mounts.test.ts` builds view-marked slots holding each remote's server-rendered fragment, as the Worker serves them. Assertions that the static content was hidden or restored become assertions about the server markup in the remote's shadow root, the notice, and the slot's state. The lazy-mount test goes, because the visible-policy test covers that behavior. Slots without a fragment are already covered by the missing-fragment tests. In the Worker tests, the `[data-prerendered]` slots, which showed that unmarked slots pass through untouched, become slots whose fragment is absent, which is the case that still exists.

## Risks / Trade-offs

- [A rollback to a remote version from before its first summary is now refused, where before the release tool allowed it and the site showed errors] → This is the intended effect. The `docs/operations.md` rollback-floor paragraph says the release tool now refuses it, and to roll the shell back too to go further.
- [A remote mid-development without `ssr.ts` can't be released, even to staging] → Correct by the CLAUDE.md rule on remotes. A new remote must ship its server-render entry with its first release.
- [Snapshot drift hides an accidental markup change] → The prerender snapshot must not change. A diff in it means the `slot()` change altered output.

## Migration Plan

Ship as one pull request through the normal pipeline. Nothing stored changes: fragments, keys and the manifest are as before. The release tool change only affects future runs, and every live remote version has a render entry. To undo it, revert the commit. The shell and Worker can also be rolled back with `wrangler rollback`.
