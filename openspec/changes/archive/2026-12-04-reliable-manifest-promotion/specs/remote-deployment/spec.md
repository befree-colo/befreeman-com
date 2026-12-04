# Spec Delta

## ADDED Requirements

### Requirement: A deploy run promotes in one manifest update
A deploy run SHALL smoke-check all of its candidate versions together and SHALL make them live, along with any new content bundle, in a single manifest update. If any candidate fails, the run SHALL promote none of them. Remotes new to the manifest MAY be promoted in one further update after the Worker deploy.

#### Scenario: Several parts change in one run
- **WHEN** a deploy run releases ui, achievements, timeline and a new content bundle, and every smoke check passes
- **THEN** the live manifest changes once, from the previous versions to all four new ones

#### Scenario: One candidate fails its smoke check
- **WHEN** a deploy run releases achievements and timeline, and the achievements smoke check fails
- **THEN** the run fails and the live manifest still references the previous achievements and timeline versions

### Requirement: Manifest updates apply only their own change
Every manifest update SHALL re-read the live manifest immediately before writing and SHALL change only the entries it promotes or rolls back, so a change made by someone else after the update began is kept.

#### Scenario: A rollback lands during a promotion's smoke check
- **WHEN** an operator rolls `skills` back while a promotion of `timeline` is running its smoke check
- **THEN** after the promotion the live manifest references the new `timeline` version and the rolled-back `skills` version

### Requirement: Manifest updates are confirmed
After writing the live manifest, the release tooling SHALL read it back until it returns what was written. If it does not within the store's propagation window, the command SHALL fail and say that the update was not confirmed.

#### Scenario: Reads lag the write
- **WHEN** the manifest store returns the previous manifest for a few reads after a write
- **THEN** the command waits until the written manifest is returned and then succeeds

#### Scenario: The write never becomes visible
- **WHEN** the manifest store keeps returning a different manifest for the whole propagation window
- **THEN** the command fails, says the update was not confirmed, and a deploy run leaves its recorded last-deployed commit unchanged

## MODIFIED Requirements

### Requirement: Deploy only what changed since the last deploy
A deploy run SHALL release only the parts whose source changed since the commit last deployed to that environment. It SHALL record the newly deployed commit for that environment only after every promotion in the run succeeds and the live manifest is confirmed to reference every version the run promoted. When the environment has no recorded commit, the run SHALL release every part.

#### Scenario: Timeline-only change since the last deploy
- **WHEN** the only change since staging's last deployed commit is in the timeline remote
- **THEN** the staging deploy run publishes and promotes only the timeline remote and leaves the other live versions unchanged

#### Scenario: A promotion fails
- **WHEN** a promotion's smoke check fails during a deploy run
- **THEN** the run fails, the recorded last-deployed commit is unchanged, and the next run retries the same parts

#### Scenario: A promoted version is missing from the live manifest at the end of the run
- **WHEN** a deploy run promoted achievements, but the live manifest references an older achievements version when the run finishes
- **THEN** the run fails naming achievements, the recorded last-deployed commit is unchanged, and the next run promotes achievements again
