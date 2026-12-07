#!/usr/bin/env bash
# Checks a release candidate before anything is deployed. Used by deploy-production.yml and by
# manual staging deploys (release.yml). Fails with a reason in the job summary.
#
#   - RELEASE is a full 40-character commit SHA (no branches, tags or short SHAs)
#   - the commit is on main
#   - CI succeeded for that commit on a push to main
#   - the Release workflow published both images for it
#
# Inputs: RELEASE, GH_TOKEN (actions: read), GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER;
# docker must be logged in to ghcr.io; the checkout needs full history (fetch-depth: 0).
# Outputs (GITHUB_OUTPUT): api, migrate (image references pinned to the SHA).
set -euo pipefail

summary="${GITHUB_STEP_SUMMARY:-/dev/stdout}"
fail() {
  echo "::error::$1"
  echo "### ❌ Release check failed: $1" >> "$summary"
  exit 1
}

release="${RELEASE:-}"
[[ "$release" =~ ^[0-9a-f]{40}$ ]] || fail "release must be a full 40-character lower-case commit SHA"

git fetch -q origin main
git cat-file -e "${release}^{commit}" 2> /dev/null || fail "commit $release does not exist in this repository"
git merge-base --is-ancestor "$release" origin/main || fail "$release is not on main"

ok=$(gh run list --repo "$GITHUB_REPOSITORY" --workflow ci.yml --commit "$release" --event push --status success --limit 5 --json databaseId --jq 'length')
[ "${ok:-0}" -ge 1 ] || fail "no successful CI run on main for $release"

owner=$(echo "$GITHUB_REPOSITORY_OWNER" | tr '[:upper:]' '[:lower:]')
api="ghcr.io/$owner/payzen-api:$release"
migrate="ghcr.io/$owner/payzen-migrate:$release"
docker manifest inspect "$api" > /dev/null 2>&1 || fail "image $api is not published (did Release succeed for this commit?)"
docker manifest inspect "$migrate" > /dev/null 2>&1 || fail "image $migrate is not published"

if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "api=$api" >> "$GITHUB_OUTPUT"
  echo "migrate=$migrate" >> "$GITHUB_OUTPUT"
fi
echo "✓ $release: on main, CI green, images published"
