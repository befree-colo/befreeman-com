# Proposal

## Why

The staging deploy of `4e74a55` (PR #21) logged `promoted` for ui, achievements, timeline, skills, patents and content.
It recorded `deploy:commit` and passed the e2e suite. Afterwards, though, the live manifest had achievements, skills and
patents back on `0.0.0-6e5e24e`, so staging served the old achievements remote. That remote doesn't cap the technology
chips added in TODOS-71.

Every promotion is a read-modify-write of the single `manifest:live` key in Workers KV:

- `promote` reads the manifest, then renders fragments and runs a smoke check, which takes tens of seconds.
- It then writes a manifest built from that early read.
- KV reads can also lag a write by up to about a minute.

So promotions in the same run, or a hand-run release command during a run, can overwrite each other. Nothing checks the
result, so the run reports success. Production's next deploy runs the same six back-to-back promotions. Jira TODOS-72
tracks the fix.

## What Changes

- **One manifest write per deploy.** A deploy run smoke-checks every candidate together, with all its overrides applied
  at once. It then makes a single manifest update containing every part it promotes, including content. Remotes that
  are new to the manifest are still promoted after the Worker deploy, in a second update.
  - **Behavior change:** if any candidate fails, nothing in the run is promoted. Today, the parts promoted before the
    failing one stay live.
- **Every manifest write is confirmed.** After writing, the release tool reads the manifest back until it returns what
  was written. If it doesn't match within the KV propagation window, the command fails.
- **A write applies only its own change.** Every update (deploy, `promote`, `promote content` and `rollback`) re-reads
  the live manifest right before writing and applies its change to that copy. A change someone else made during a slow
  smoke check is no longer overwritten.
- **The deploy checks what went live.** Before recording `deploy:commit`, a deploy run confirms that the live manifest
  references every version it promoted. If it doesn't, the run fails, names the parts that are missing, and leaves
  `deploy:commit` unchanged, so the next run promotes them again.
- `docs/operations.md` describes the single update, the confirmation wait, and what a "not confirmed" or "missing after
  deploy" failure means.

Out of scope:

- repairing staging's current manifest (an operator task)
- rotating `PREVIEW_SECRET`
- adding compare-and-swap to KV, or moving the manifest to a store that has it

KV offers no atomic compare-and-swap, so two writers at the same moment can still collide. After this change, though,
such a collision fails the deploy instead of passing silently.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `remote-deployment`:
  - A deploy run promotes in one confirmed manifest update.
  - Every manifest update applies only its own change to the latest manifest, and is confirmed.
  - The "Deploy only what changed" requirement records the deployed commit only after the live manifest is confirmed
    to reference every promoted version.

## Impact

- **`tools/release`:**
  - `release.ts`: the swap re-reads before writing and confirms after. `promote`, `promoteContent` and `rollback` apply
    their own change to the fresh read. There's a new helper that promotes several parts in one update.
  - `deploy.ts`: one combined smoke check and one update, then a final check of the live manifest before recording
    `deploy:commit`.
  - `cli.ts`: the confirmation wait for `--remote`.
  - Tests for stale KV reads, a concurrent change during a smoke check, and an update that never lands.
- **Micro-frontends:** no remote, shell or Worker code changes. The manifest format is unchanged.
- **Docs:** `docs/operations.md` (Deploying, Promote and Roll back).
- **Deploy:** the next deploy after merge uses the new flow. Production's pending deploy of `4e74a55` should wait for it.
