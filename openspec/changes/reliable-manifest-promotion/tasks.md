# Tasks

## 1. Confirmed updates from a fresh read (`tools/release/src/release.ts`)

- [x] 1.1 Add a `laggingManifests(stores, n)` test decorator that returns the previous `manifest:live` for the next `n` gets after each put; verify it with a unit test that shows a put followed by `n` stale reads and then the new value
- [x] 1.2 Add `updateLive(stores, change, { confirm })`. It reads the live manifest, applies `change`, renders missing fragments, writes history and `manifest:live`, then reads back until the result deep-equals what it wrote, failing with `update-not-confirmed`. Verify `release.test.ts` covers a lag shorter than the wait (succeeds) and one longer than it (fails, naming the key)
- [x] 1.3 Make `promote` (after its smoke check), `promoteContent` and `rollback` write through `updateLive` with their one-entry change; verify a test where a `skills` rollback happens during a `timeline` promotion's smoke check ends with both changes live, and the existing promote, rollback and history tests still pass

## 2. One update per deploy (`tools/release/src/deploy.ts`, `cli.ts`)

- [x] 2.1 Replace the per-part promotion loop with one combined smoke check (all candidate overrides; every live remote when ui is a candidate), fragments for the preview combination, and a single `updateLive` for every candidate plus content; verify `deploy.test.ts` shows a multi-part run changing the live manifest once (one new history entry) and a failing candidate leaving every live version unchanged
- [x] 2.2 Promote remotes new to the manifest after the Worker deploy in one `updateLive`, keeping the rollout retry; verify the existing new-remote tests still pass
- [x] 2.3 Before recording `deploy:commit`, check that the live manifest references every promoted version, failing with `promotion-lost` listing `part: expected X, live Y`, and log the final live versions; verify a test that overwrites a part after the update fails the run with `deploy:commit` unchanged, and that the next run promotes the part again
- [x] 2.4 Add the confirmation wait to the CLI (`--remote`: 12 attempts, 5 s apart; local: 1) and pass it to every update and to the final check; verify a deploy test with `laggingManifests` (lag within the wait) ends with every part live and `deploy:commit` recorded
- [x] 2.5 Update the deploy log lines and the `✔ deployed …` summary for the single update; verify the `planDeploy`, production-verification and remote-rendered deploy tests still pass

## 3. Documentation

- [x] 3.1 Update `docs/operations.md` (Deploying, Promote and Roll back): one update per deploy, all-or-nothing smoke checks, the confirmation wait, what `update-not-confirmed` and `promotion-lost` mean and how to recover, and not to hand-run release commands during a deploy; verify every command and error name in the text matches the code

## 4. Integration

- [x] 4.1 Run `pnpm nx run-many -t test typecheck lint -p release` (and every affected project); verify all pass
- [x] 4.2 Rehearse locally against `wrangler dev` (see "Rehearsing locally"): a deploy that changes several parts ends with every part live and one history entry, and `release status` shows the promoted versions; record it in the `docs/operations.md` verification log

## Workflow follow-up

- After merge, let the staging deploy run with the new flow, then run a staging deploy with `--all` to restore achievements, skills and patents to `4e74a55`'s versions; verify `/mfe-manifest.json` and the chip cap on `/achievements`.
- Skip production's pending deploy of `4e74a55`, and approve the next one, which uses the new flow.
- Archive this change after the staging and production checks are recorded.
