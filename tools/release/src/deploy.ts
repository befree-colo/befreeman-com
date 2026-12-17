import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { manifestSchema } from '@befreeman/mfe-contract/manifest';
import type { DeploymentManifest } from '@befreeman/mfe-contract/manifest';
import { ensureFragments } from './fragments';
import type { ArtifactName, ConfirmWait } from './release';
import {
  ReleaseError,
  init,
  publish,
  publishContent,
  readLive,
  readLiveUntil,
  updateLive,
  withVersion,
} from './release';
import type { SmokeCheck } from './release';
import type { Stores } from './stores';

/** KV key (in each environment's MANIFESTS namespace) holding the last fully deployed commit. */
export const DEPLOY_COMMIT = 'deploy:commit';
/** Staging KV key prefix: `deploy:verified:<sha>` exists once that commit passed e2e on staging. */
export const VERIFIED_PREFIX = 'deploy:verified:';

export type DeployPart = ArtifactName | 'content';

/** Nx project → released artifact. Projects not listed (shell, edge, prerender, ...) ship with the Worker, which is always deployed. */
export const PROJECT_ARTIFACTS: Record<string, DeployPart> = {
  'remote-achievements': 'achievements',
  'remote-timeline': 'timeline',
  'remote-skills': 'skills',
  'remote-patents': 'patents',
  'remote-agent': 'agent',
  'ui-components': 'ui',
  content: 'content',
};

/** Promotion order: ui first (smoke-checked against every live remote), then remotes, then content. */
export const ALL_PARTS: readonly DeployPart[] = [
  'ui',
  'achievements',
  'timeline',
  'skills',
  'patents',
  'agent',
  'content',
];

/**
 * Map affected Nx projects to the parts to release, in promotion order.
 * `null` (first deploy, unknown base, or `--all`) plans every part.
 */
export function planDeploy(affectedProjects: readonly string[] | null): DeployPart[] {
  if (affectedProjects === null) return [...ALL_PARTS];
  const wanted = new Set(
    affectedProjects.map((p) => PROJECT_ARTIFACTS[p]).filter((a): a is DeployPart => a !== undefined),
  );
  return ALL_PARTS.filter((p) => wanted.has(p));
}

export interface DeployDeps {
  /** The target environment's stores. */
  stores: Stores;
  /** Staging's stores, read by a production deploy to check verification. */
  stagingStores?: Stores;
  env: 'staging' | 'production';
  /** Full SHA of the commit being deployed. */
  head: string;
  /** Force a full release (first deploy, after a rollback). */
  all?: boolean;
  /**
   * How long a production deploy keeps re-checking staging's verification marker. KV is eventually
   * consistent: a marker staging wrote seconds ago can read as missing from another location for up
   * to about a minute. Default: one check, no waiting.
   */
  verifyWait?: { attempts: number; delayMs: number };
  /**
   * How long a new remote's smoke check, which runs right after the Worker deploy, keeps retrying.
   * A new Worker version reaches Cloudflare's locations gradually: for a few seconds a page can come
   * from the new version and its hashed stylesheet from the old one, which serves the 404 page instead.
   * A failed check changes nothing, so retrying is safe. Default: one check, no waiting.
   */
  workerSettle?: { attempts: number; delayMs: number };
  /**
   * How long each manifest update, and the final check, keep reading the live manifest back. Remote KV can lag
   * a write by about a minute. Default: one read, no waiting.
   */
  confirm?: ConfirmWait;
  /** Nx projects affected between `base` and HEAD, or null when `base` is not in this checkout's history. */
  affected(base: string): Promise<string[] | null>;
  /** Build the planned parts plus the shell and pre-rendered pages. */
  build(parts: DeployPart[]): Promise<void>;
  versionFor(part: Exclude<DeployPart, 'content'>): string;
  distFor(part: Exclude<DeployPart, 'content'>): string;
  contentDir: string;
  smoke: SmokeCheck;
  /** Upload the Worker and shell (`wrangler deploy`). */
  deployWorker(): Promise<void>;
  log(message: string): void;
}

export interface DeployResult {
  plan: DeployPart[];
  base: string | null;
  /** The Nx projects affected since `base`, or null when everything was released (no base). */
  affected: string[] | null;
  promoted: string[];
  initialized: boolean;
}

/** Refuse a production deploy unless staging verified exactly this commit. */
export async function assertVerifiedOnStaging(
  stagingStores: Stores,
  head: string,
  wait: { attempts: number; delayMs: number } = { attempts: 1, delayMs: 0 },
  log?: (line: string) => void,
): Promise<void> {
  const key = `${VERIFIED_PREFIX}${head}`;
  for (let attempt = 1; attempt <= wait.attempts; attempt++) {
    if (await stagingStores.manifests.get(key)) return;
    if (attempt < wait.attempts) {
      log?.(
        `verify: staging's marker for ${head.slice(0, 7)} not visible yet; re-checking in ${wait.delayMs / 1000}s (${attempt}/${wait.attempts})`,
      );
      await new Promise((resolve) => setTimeout(resolve, wait.delayMs));
    }
  }
  // Staging always has deploy:commit after its first deploy. If that is missing too, these credentials are
  // probably reading another account (a different CLOUDFLARE_ACCOUNT_ID or token), where every key 404s.
  if (!(await stagingStores.manifests.get(DEPLOY_COMMIT))) {
    throw new ReleaseError(
      `cannot see staging's deploy state: ${DEPLOY_COMMIT} is missing from the staging KV namespace too. Either staging was never deployed, or this job's CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN point at a different account than staging's.`,
      'not-verified',
    );
  }
  throw new ReleaseError(
    `commit ${head.slice(0, 7)} has not been verified on staging. Deploy it to staging first (run tools/deploy/deploy.sh staging on this commit); production only receives commits whose staging e2e run passed.`,
    'not-verified',
  );
}

export async function markVerified(stagingStores: Stores, head: string, now = new Date()): Promise<void> {
  await stagingStores.manifests.put(
    `${VERIFIED_PREFIX}${head}`,
    JSON.stringify({ verifiedAt: now.toISOString() }),
  );
}

/**
 * Plan, build, publish, promote, deploy the Worker, and only then record the deployed commit.
 * Any failure leaves `deploy:commit` unchanged, so the next run retries the same plan.
 */
export async function deploy(d: DeployDeps): Promise<DeployResult> {
  if (d.env === 'production') {
    if (!d.stagingStores)
      throw new ReleaseError(
        'a production deploy needs staging stores for the verification check',
        'invalid',
      );
    await assertVerifiedOnStaging(d.stagingStores, d.head, d.verifyWait, d.log);
  }

  const recorded = await d.stores.manifests.get(DEPLOY_COMMIT);
  const live = await readLive(d.stores);
  let base: string | null = null;
  let affected: string[] | null = null;
  if (d.all) d.log('plan: everything (--all)');
  else if (!live) d.log('plan: everything (no live manifest: first deploy)');
  else if (!recorded) d.log('plan: everything (no recorded deploy commit)');
  else {
    affected = await d.affected(recorded);
    if (affected === null)
      d.log(`plan: everything (recorded commit ${recorded.slice(0, 7)} is not in this checkout's history)`);
    else base = recorded;
  }
  const plan = planDeploy(affected);
  d.log(
    `plan: ${plan.length ? plan.join(', ') : 'no artifacts changed'}${base ? ` (since ${base.slice(0, 7)})` : ''}; the Worker and shell are always deployed`,
  );

  await d.build(plan);

  // Publish (idempotent: a re-run after a failure skips what is already uploaded).
  const versions = new Map<DeployPart, string>();
  let content: { version: string; url: string } | null = null;
  for (const part of plan) {
    if (part === 'content') {
      content = await publishContent(d.stores, d.contentDir).catch(async (e: unknown) => {
        if (e instanceof ReleaseError && e.code === 'duplicate-version')
          return readContentLatest(d.contentDir);
        throw e;
      });
      versions.set(part, content.version);
      d.log(`published content ${content.version}`);
      continue;
    }
    const version = d.versionFor(part);
    versions.set(part, version);
    try {
      await publish(d.stores, part, version, d.distFor(part), { source: version });
      d.log(`published ${part}@${version}`);
    } catch (e) {
      if (!(e instanceof ReleaseError && e.code === 'duplicate-version')) throw e;
      d.log(`${part}@${version} already published`);
    }
  }

  const versionOf = (part: DeployPart): string => {
    const v = versions.get(part);
    if (!v) throw new ReleaseError(`no published version for ${part}`, 'invalid');
    return v;
  };

  // Promote: one combined smoke check, then one manifest update for everything (all or nothing).
  const promoted: string[] = [];
  // Remotes absent from the live manifest (a first release) are promoted after the Worker deploy:
  // their page ships with the new shell, so the smoke check can only find their slot then.
  const afterWorker: ArtifactName[] = [];
  const confirm = d.confirm;
  let initialized = false;
  if (!live) {
    const remotes = Object.fromEntries(
      plan.filter((p) => p !== 'ui' && p !== 'content').map((p) => [p, versionOf(p)]),
    );
    if (!content || !versions.has('ui'))
      throw new ReleaseError('a first deploy must include ui and content', 'invalid');
    await init(d.stores, { ui: versionOf('ui'), content, remotes }, new Date(), confirm ? { confirm } : {});
    initialized = true;
    promoted.push(...plan.map((p) => `${p}@${versions.get(p)}`));
    d.log('initialized the live manifest');
  } else {
    const candidates: { name: ArtifactName; version: string }[] = [];
    let newContent: { version: string; url: string } | null = null;
    for (const part of plan) {
      const version = versionOf(part);
      if (liveVersionOf(live, part) === version) {
        d.log(`${part}@${version} is already live`);
        continue;
      }
      if (part === 'content') {
        newContent = content;
        continue;
      }
      if (part !== 'ui' && !live.remotes[part]) {
        afterWorker.push(part);
        d.log(`${part} is a new remote: promoting it after the Worker deploy, which ships its page`);
        continue;
      }
      candidates.push({ name: part, version });
    }
    if (candidates.length) {
      // The smoke check's pages are served from the live manifest with these overrides (a preview cannot
      // override content), so render the fragments for exactly that combination first.
      await ensureFragments(d.stores, applyVersions(live, candidates));
      const toCheck = candidates.some((c) => c.name === 'ui')
        ? Object.keys(live.remotes)
        : candidates.map((c) => c.name);
      const failures = await d.smoke(candidates, toCheck);
      if (failures.length) throw smokeFailed(candidates, failures);
    }
    if (candidates.length || newContent) {
      const contentUpdate = newContent;
      await updateLive(
        d.stores,
        (current) => {
          const next = applyVersions(current, candidates);
          return contentUpdate ? manifestSchema.parse({ ...next, content: contentUpdate }) : next;
        },
        confirm ? { confirm } : {},
      );
      const names = [
        ...candidates.map((c) => `${c.name}@${c.version}`),
        ...(contentUpdate ? [`content@${contentUpdate.version}`] : []),
      ];
      promoted.push(...names);
      d.log(`promoted ${names.join(', ')} in one manifest update`);
    }
  }

  await d.deployWorker();
  d.log('deployed the Worker and shell');

  if (afterWorker.length) {
    const fresh = await readLive(d.stores);
    if (!fresh) throw new ReleaseError('no live manifest', 'no-live-manifest');
    const added = afterWorker.map((name) => ({ name, version: versionOf(name) }));
    await ensureFragments(d.stores, applyVersions(fresh, added));
    const label = added.map((a) => `${a.name}@${a.version}`).join(', ');
    const settle = d.workerSettle ?? { attempts: 1, delayMs: 0 };
    for (let attempt = 1; ; attempt++) {
      const failures = await d.smoke(added, afterWorker);
      if (!failures.length) break;
      if (attempt >= settle.attempts) throw smokeFailed(added, failures);
      d.log(
        `${label} failed its smoke check while the new Worker rolls out; re-checking in ${settle.delayMs / 1000}s (${attempt}/${settle.attempts})`,
      );
      await new Promise((resolve) => setTimeout(resolve, settle.delayMs));
    }
    await updateLive(d.stores, (current) => applyVersions(current, added), confirm ? { confirm } : {});
    promoted.push(...added.map((a) => `${a.name}@${a.version}`));
    d.log(`promoted ${label}`);
  }

  // Before recording the commit, check that every planned part is live at this run's version. A lost update
  // (another writer, or a stale read) fails the run here instead of passing silently.
  if (plan.length) {
    const lost = (m: DeploymentManifest | null) =>
      plan
        .filter((part) => liveVersionOf(m, part) !== versionOf(part))
        .map((part) => `${part}: expected ${versionOf(part)}, live ${liveVersionOf(m, part) ?? 'none'}`);
    const { live: final, accepted } = await readLiveUntil(d.stores, (m) => lost(m).length === 0, confirm);
    if (!accepted) {
      throw new ReleaseError(
        `the live manifest lost promoted versions; ${DEPLOY_COMMIT} is unchanged, so the next run promotes them again:\n  - ${lost(final).join('\n  - ')}`,
        'promotion-lost',
      );
    }
    d.log(`live: ${describeLive(final)}`);
  }

  await d.stores.manifests.put(DEPLOY_COMMIT, d.head);
  d.log(`recorded ${DEPLOY_COMMIT} = ${d.head.slice(0, 7)}`);
  return { plan, base, affected, promoted, initialized };
}

/** The version of `part` in `manifest`, or undefined when absent. */
function liveVersionOf(manifest: DeploymentManifest | null, part: DeployPart): string | undefined {
  if (!manifest) return undefined;
  if (part === 'content') return manifest.content.version;
  if (part === 'ui') return manifest.ui.version;
  return manifest.remotes[part]?.version;
}

function applyVersions(
  manifest: DeploymentManifest,
  versions: { name: ArtifactName; version: string }[],
): DeploymentManifest {
  return versions.reduce((m, v) => withVersion(m, v.name, v.version), manifest);
}

function smokeFailed(candidates: { name: string; version: string }[], failures: string[]): ReleaseError {
  const label = candidates.map((c) => `${c.name}@${c.version}`).join(', ');
  return new ReleaseError(
    `smoke check failed for ${label}; nothing was promoted:\n  - ${failures.join('\n  - ')}`,
    'smoke-failed',
  );
}

function describeLive(m: DeploymentManifest | null): string {
  if (!m) return '(none)';
  const remotes = Object.entries(m.remotes).map(([name, r]) => `${name}@${r.version}`);
  return [`ui@${m.ui.version}`, ...remotes, `content@${m.content.version}`].join(', ');
}

async function readContentLatest(contentDir: string): Promise<{ version: string; url: string }> {
  const latest = JSON.parse(await readFile(join(contentDir, 'content.latest.json'), 'utf8')) as {
    version: string;
    file: string;
  };
  return { version: latest.version, url: `/content/${latest.file}` };
}
