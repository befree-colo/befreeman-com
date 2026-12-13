#!/usr/bin/env bash
# Deploy befreeman.com. GitHub Actions runs it on every push to main (.github/workflows/ci.yml);
# it also runs from a workstation as a fallback.
#
#   tools/deploy/deploy.sh <staging|production> [--all]
#
# Deploys the checked-out commit. To deploy a specific commit, check it out first.
# --all releases every part: use it for the first deploy to an environment and after a rollback.
# Needs: a clean tree whose HEAD is on origin/main, Cloudflare access (CLOUDFLARE_API_TOKEN and
# CLOUDFLARE_ACCOUNT_ID in CI, or `wrangler login` on a workstation), and that environment's
# PREVIEW_SECRET. Staging also needs AGENT_EVAL_SECRET when the career agent's red-team suite runs.
# See docs/operations.md.
set -euo pipefail

# Not secrets. Replace the subdomain once the Cloudflare account exists (dashboard → Workers & Pages).
#STAGING_URL="https://befreeman-edge-staging.boldertechnologies.workers.dev"
STAGING_URL="https://staging.befreeman.com"
# Custom domains attached (tasks.md 6.4); the workers.dev URL is no longer served for production.
#PRODUCTION_URL="https://befreeman-edge.boldertechnologies.workers.dev"
PRODUCTION_URL="https://befreeman.com"

die() {
  echo "deploy: $*" >&2
  exit 1
}
usage() { die "usage: tools/deploy/deploy.sh <staging|production> [--all]"; }

env_name="${1:-}"
[ $# -gt 0 ] && shift
case "$env_name" in
  staging) base_url="$STAGING_URL" ;;
  production) base_url="$PRODUCTION_URL" ;;
  *) usage ;;
esac
release_args=(--remote --env "$env_name" --base-url "$base_url")
while [ $# -gt 0 ]; do
  case "$1" in
    --all) release_args+=(--all) ;;
    *) usage ;;
  esac
  shift
done

root="$(git rev-parse --show-toplevel)"
cd "$root"

# --- Guards: all run before anything is built or published. ---

[ -z "$(git status --porcelain)" ] || die "the working tree has uncommitted changes; commit or stash them first"

git fetch --quiet origin main || die "could not fetch origin/main"
head_sha="$(git rev-parse HEAD)"
git merge-base --is-ancestor "$head_sha" origin/main ||
  die "commit ${head_sha:0:7} is not on origin/main; only reviewed, pushed commits are deployed"

[ -n "${PREVIEW_SECRET:-}" ] || die "PREVIEW_SECRET is not set; export the ${env_name} value from the password manager"

case "$base_url" in
  *REPLACE_WITH_*) die "set the ${env_name} URL at the top of tools/deploy/deploy.sh first" ;;
esac

want_node="$(tr -d '[:space:]v' <.nvmrc)"
have_node="$(node --version | tr -d 'v')"
if [ "${have_node%%.*}" != "${want_node%%.*}" ] ||
  [ "$(printf '%s\n%s\n' "$want_node" "$have_node" | sort -V | head -n1)" != "$want_node" ]; then
  die "node ${have_node} does not match .nvmrc (${want_node}: same major, same or newer)"
fi

want_pnpm="$(node -p "require('./package.json').packageManager.split('@')[1]")"
have_pnpm="$(pnpm --version)"
[ "$have_pnpm" = "$want_pnpm" ] || die "pnpm ${have_pnpm} does not match packageManager (${want_pnpm})"

whoami_out="$(cd apps/edge && pnpm exec wrangler whoami 2>&1)" || die "wrangler whoami failed: ${whoami_out}"
case "$whoami_out" in
  *"not authenticated"*) die "Wrangler is not logged in; run: (cd apps/edge && pnpm exec wrangler login)" ;;
esac

# --- Deploy. ---

echo "deploy: ${env_name} ← ${head_sha:0:7} (${base_url})"
affected_file="$(mktemp)"
trap 'rm -f "$affected_file"' EXIT
pnpm release deploy "${release_args[@]}" --affected-out "$affected_file"

# The career agent's red-team suite asks the live model ~45 questions, so it runs only when what it tests changed:
# the agent's core, the Worker that serves its API, or the suite itself (or everything, on a full release).
agent_eval_needed() {
  node -e '
    const affected = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const watched = ["agent-core", "edge", "agent-eval"];
    process.exit(affected === null || affected.some((p) => watched.includes(p)) ? 0 : 1);
  ' "$affected_file"
}

if [ "$env_name" = "staging" ]; then
  echo "deploy: running the Playwright suite against ${base_url}"
  (cd apps/e2e && E2E_BASE_URL="$base_url" pnpm exec playwright test)
  if agent_eval_needed; then
    [ -n "${AGENT_EVAL_SECRET:-}" ] || die "AGENT_EVAL_SECRET is not set; the agent's red-team suite needs it to run against staging"
    echo "deploy: running the agent's red-team suite against ${base_url}"
    (cd apps/agent-eval && pnpm exec tsx src/cli.ts --base-url "$base_url")
  else
    echo "deploy: the agent's red-team suite is not affected; skipping it"
  fi
  pnpm release mark-verified --remote --env staging
fi

# --- Audit trail. Tag pushes trigger no pipelines in this repo. ---

tag="deployed/${env_name}/$(date -u +%Y%m%d-%H%M%S)"
git tag "$tag" "$head_sha"
if git push --quiet origin "refs/tags/${tag}"; then
  echo "deploy: done; tagged ${tag}"
else
  echo "deploy: done, but pushing tag ${tag} failed; push it later with: git push origin ${tag}" >&2
fi
