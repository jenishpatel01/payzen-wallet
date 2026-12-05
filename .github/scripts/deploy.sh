#!/usr/bin/env bash
# Trigger a deploy of $API_IMAGE through the hosting provider's deploy hook, then verify
# that exactly that release is serving and healthy. Used by release.yml (staging) and
# deploy-production.yml.
#
# Inputs (environment):
#   DEPLOY_HOOK_URL   provider deploy hook (secret). Render's hook accepts the image as &imgURL=
#   API_IMAGE         image to deploy, e.g. ghcr.io/org/payzen-api:<sha>
#   API_BASE_URL      public API origin, e.g. https://api.example.com
#   RELEASE           git SHA the image was built from
#   METRICS_TOKEN     optional; when set, the release is verified via payzen_build_info
#   VERIFY_TIMEOUT    seconds to wait for the new release (default 600)
set -euo pipefail

: "${DEPLOY_HOOK_URL:?}" "${API_IMAGE:?}" "${API_BASE_URL:?}" "${RELEASE:?}"
timeout="${VERIFY_TIMEOUT:-600}"
base="${API_BASE_URL%/}"
summary="${GITHUB_STEP_SUMMARY:-/dev/stdout}"

case "$base" in https://*) ;; *) echo "API_BASE_URL must be https" >&2; exit 1 ;; esac

# The hook URL is a credential: never echo it. Only the image reference is added.
sep='?'; case "$DEPLOY_HOOK_URL" in *\?*) sep='&' ;; esac
image_q=$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$API_IMAGE")
echo "Triggering deploy of $API_IMAGE"
curl -fsS -o /dev/null -X POST "${DEPLOY_HOOK_URL}${sep}imgURL=${image_q}"

serving_release() {
  curl -fsS --max-time 10 -H "Authorization: Bearer $METRICS_TOKEN" "$base/api/v1/metrics" 2>/dev/null \
    | sed -n 's/^payzen_build_info{release="\([^"]*\)".*/\1/p' | head -1
}

deadline=$(( $(date +%s) + timeout ))
ok=0
while [ "$(date +%s)" -lt "$deadline" ]; do
  if [ -n "${METRICS_TOKEN:-}" ]; then
    current="$(serving_release || true)"
    if [ "$current" = "$RELEASE" ] && curl -fsS --max-time 10 -o /dev/null "$base/api/v1/health/ready"; then ok=1; break; fi
    echo "serving: ${current:-unknown}; waiting for $RELEASE"
  else
    # Without the metrics token we can only see health, not which build answers.
    if curl -fsS --max-time 10 -o /dev/null "$base/api/v1/health/ready"; then ok=1; break; fi
    echo "not ready yet"
  fi
  sleep 15
done

if [ "$ok" != 1 ]; then
  {
    echo "### ❌ Deploy of \`$RELEASE\` not verified within ${timeout}s"
    echo "Roll back: run **Deploy production** (or redeploy staging) with the previous release SHA and run_migrations=false."
    echo "Migrations are forward-only and additive, so the previous release runs on the new schema."
  } >> "$summary"
  exit 1
fi

# Smoke checks: liveness, readiness three times in a row, one public data endpoint.
curl -fsS --max-time 10 -o /dev/null "$base/api/v1/health/live"
for _ in 1 2 3; do curl -fsS --max-time 10 -o /dev/null "$base/api/v1/health/ready"; sleep 5; done
curl -fsS --max-time 10 -o /dev/null "$base/api/v1/networks"

{
  echo "### ✅ \`$RELEASE\` is serving at $base"
  [ -n "${METRICS_TOKEN:-}" ] && echo "Verified via payzen_build_info." || echo "⚠️ Release identity not verified (no METRICS_TOKEN); health checks passed."
} >> "$summary"
