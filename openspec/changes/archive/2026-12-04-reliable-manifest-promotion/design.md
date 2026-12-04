# Design

## Context

All manifest changes go through `swap(stores, previous, next)` in `tools/release/src/release.ts`. It renders any
missing fragments, writes `previous` to `manifest:history:<timestamp>`, and puts `next` at `manifest:live`.

- **Where `next` comes from:** `promote`, `promoteContent` and `rollback` each build `next` from a `readLive` taken at
  their start. `promote` reads before rendering fragments and running the Playwright smoke check, so its read can be
  tens of seconds old by the time it writes.
- **How a deploy promotes:** `deploy()` in `deploy.ts` calls `promote` (or `promoteContent`) once per planned part, in
  `ALL_PARTS` order. Each call reads with `readLive` and writes with its own `swap`.
- **How the store is read:** for `--remote`, the stores go through `wrangler kv key get/put`. KV gives no compare-and-
  swap, and a read can return the previous value for up to about a minute after a write. The tests use Miniflare
  stores, which are always consistent.
- **Checks that already exist:** the smoke check (`SmokeCheck(overrides, remotesToCheck)`) already accepts several
  overrides at once, and the Worker applies a multi-override preview. A preview can't override content, so a smoke
  check always sees the live content.

See proposal.md for the failure this fixes.

## Goals / Non-Goals

**Goals:**
- No update made within a deploy run can overwrite another update from the same run.
- An update that doesn't land, or is overwritten later, fails the command instead of reporting success.
- Hand-run commands keep changes that other people made while they ran.

**Non-Goals:**
- True mutual exclusion between simultaneous writers. That would need a compare-and-swap store or a lock service.
- Changing the manifest format, the Worker, or the smoke check itself.

## Decisions

### 1. Build every update from a fresh read: `updateLive(stores, change, opts)`
A new internal helper replaces direct `swap` calls. Given a `change` function (manifest → manifest), it:

1. reads the live manifest
2. computes `next = change(live)`
3. renders any missing fragments for `next`
4. writes history and `manifest:live`
5. confirms the write (decision 2)

`promote` runs its smoke check first, then calls `updateLive` with "set `name` to `version`". `promoteContent` and
`rollback` pass their own one-entry change. The read that a write is based on is therefore taken right before the write,
not before the smoke check. This shrinks the window for an overwrite from tens of seconds to the time one KV write
takes.

*Alternative:* re-read before writing and refuse if anything changed since the first read. Rejected because an
operator's legitimate rollback during a deploy would fail the deploy. Applying only our own change keeps both.

### 2. Confirm each write by reading it back
After the put, `updateLive` reads `manifest:live` until it deep-equals `next`, with a configurable `confirm` wait. The
CLI default for `--remote` is 12 attempts 5 s apart, covering KV's roughly 60-second propagation. The default for
`--local` and the tests is one attempt.

If the write isn't seen, `updateLive` throws a ReleaseError with the code `update-not-confirmed`. It names the key and
says the store may still be propagating or another writer may have changed it.

Confirming also means the next read in the same process sees the new manifest. For example, when a deploy promotes a new
remote after the Worker deploy, it builds on the first update and not on stale data.

*Alternative:* a fixed sleep after each write. Rejected because it's slower in the common case and still unproven in the
slow one.

### 3. A deploy run smoke-checks together and updates once
`deploy()` replaces its per-part loop:

1. **Sort the plan.** Content goes in the update. Parts already live at the planned version are skipped, as today.
   Remotes not in the live manifest go to the after-Worker list, as today. The rest are the candidates.
2. **Prepare the preview.** Render fragments for the preview combination: the live manifest with the candidate versions
   but the live content, which is what the smoke check's pages are served from.
3. **Smoke-check once.** Call `smoke(overrides = all candidates, remotesToCheck)`. `remotesToCheck` is every live remote
   when ui is a candidate, and otherwise the candidate remotes.
4. **Update once.** If the check passes, call `updateLive` once to set every candidate version and the new content. If
   it fails, throw `smoke-failed` naming the failures, with the manifest untouched.
5. **Deploy the Worker.** Then promote the after-Worker remotes in one `updateLive` call, keeping the existing retry
   while the new Worker version rolls out.

Checking the candidates together tests the combination that actually goes live. Today each part is checked against
whatever happened to be live at the time.

*Alternative:* keep one promotion per part, now safe thanks to decisions 1 and 2. Rejected as the main approach because a
run that fails part-way would still leave a mix of old and new parts live. One update is all-or-nothing and uses fewer
KV writes. Decisions 1 and 2 still protect hand-run commands.

### 4. Check the outcome before recording the commit
After the after-Worker promotions, `deploy()` reads the live manifest and checks that each promoted part is live at the
version this run promoted, and content at the run's version. It uses the same confirmation wait. If any part differs, it
throws a ReleaseError with the code `promotion-lost`, listing `part: expected X, live Y`. `deploy:commit` stays as it was.

The run's log also reports the final live versions, so an operator can see the outcome in the CI log without needing KV
access.

### 5. Test the bug with a stale store
The tests wrap the Miniflare stores in a `laggingManifests(stores, n)` decorator. After each `put` of `manifest:live`, it
returns the previous value for the next `n` gets, which reproduces KV's propagation lag. Using it, the tests check:

- a multi-part deploy ends with every part live
- a lag longer than the confirmation wait fails with `update-not-confirmed`
- a rollback injected during a promotion's smoke check survives (decision 1)
- an overwrite injected after the update makes the deploy fail with `promotion-lost`, leaving `deploy:commit` unchanged

## Risks / Trade-offs

- **[Two writers at the same moment can still collide]** → Decisions 2 and 4 make the collision fail loudly. CI already
  serializes deploys per environment (`concurrency: deploy-<env>`), and the docs ask operators not to hand-run commands
  during a deploy.
- **[Confirmation adds up to a minute when KV is slow]** → Only when the read-back lags. Usually the first read matches.
- **[A combined smoke failure blocks every candidate]** → That's intended: a run is all-or-nothing. The failure names
  which remote's page failed.
- **[Fragments for two combinations]** → The preview combination (candidates with the live content) and the final
  manifest (candidates with the new content) both need patents fragments. Rendering is idempotent, and only missing
  fragments are rendered, so the cost is one extra render when content changes.

## Migration Plan

No data migration, and the manifest format is unchanged. The first deploy after merge uses the new flow. Rollback means
reverting the commit, and the old per-part flow works with the same manifests.

Production's pending deploy of `4e74a55` should be skipped or re-run after this change merges, so production never runs
the old flow again. Repairing staging's manifest is a separate operator step: a deploy with `--all` after merge would
promote the missing parts.
