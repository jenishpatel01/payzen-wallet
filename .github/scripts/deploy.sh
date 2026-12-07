#!/usr/bin/env bash
# Trigger a deploy of $API_IMAGE through the hosting provider's deploy hook, then verify that
# exactly that release is serving and healthy. Used by release.yml (staging) and
# deploy-production.yml.
#
# Inputs (environment):
#   DEPLOY_HOOK_URL   provider deploy hook (secret). Render's hook accepts the image as &imgURL=
#   API_IMAGE         image to deploy, e.g. ghcr.io/org/payzen-api:<sha>
#   API_BASE_URL      public API origin, e.g. https://api.example.com
#   RELEASE           git SHA the image was built from
#   METRICS_TOKEN     the API's metrics token (secret): payzen_build_info names the serving release
#   ENVIRONMENT_NAME  staging | production (for messages)
#   VERIFY_TIMEOUT    seconds to wait for the new release (default 600)
set -euo pipefail

: "${DEPLOY_HOOK_URL:?}" "${API_IMAGE:?}" "${API_BASE_URL:?}" "${RELEASE:?}" "${METRICS_TOKEN:?METRICS_TOKEN is required to verify the release identity}"
timeout="${VERIFY_TIMEOUT:-600}"
base="${API_BASE_URL%/}"
env_name="${ENVIRONMENT_NAME:-the environment}"
summary="${GITHUB_STEP_SUMMARY:-/dev/stdout}"
stage="trigger"

case "$base" in https://*) ;; *) echo "API_BASE_URL must be https" >&2; exit 1 ;; esac

on_error() {
  {
    echo "### ❌ Deploy of \`$RELEASE\` to $env_name failed at: $stage"
    case "$stage" in
      trigger) echo "- The deploy hook was not accepted; nothing changed on the platform. Check the hook in the provider (it may have been regenerated) and the DEPLOY_HOOK_URL secret." ;;
      verify) echo "- The platform did not serve \`$RELEASE\` healthily within ${timeout}s. It normally keeps the previous version running when the new one fails its health check; confirm in the provider's dashboard." ;;
      smoke) echo "- \`$RELEASE\` is serving but a smoke check failed." ;;
    esac
    echo "- Roll back: run **Deploy production** (or the manual staging deploy in **Release**) with the previous release SHA and run_migrations=false. Migrations are forward-only and additive, so the previous release runs on the newer schema."
  } >> "$summary"
}
trap on_error ERR

# The hook URL is a credential: never echo it. Only the image reference is added.
sep='?'
case "$DEPLOY_HOOK_URL" in *\?*) sep='&' ;; esac
image_q=$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$API_IMAGE")
echo "Triggering deploy of $API_IMAGE to $env_name"
curl -fsS -o /dev/null -X POST "${DEPLOY_HOOK_URL}${sep}imgURL=${image_q}"

serving_release() {
  curl -fsS --max-time 10 -H "Authorization: Bearer $METRICS_TOKEN" "$base/api/v1/metrics" 2> /dev/null |
    sed -n 's/^payzen_build_info{release="\([^"]*\)".*/\1/p' | head -1
}

# With several instances behind a load balancer, one answer can come from an old instance that
# is still draining: require the new release and readiness three checks in a row.
stage="verify"
deadline=$(($(date +%s) + timeout))
streak=0
while [ "$(date +%s)" -lt "$deadline" ]; do
  current="$(serving_release || true)"
  if [ "$current" = "$RELEASE" ] && curl -fsS --max-time 10 -o /dev/null "$base/api/v1/health/ready"; then
    streak=$((streak + 1))
    [ "$streak" -ge 3 ] && break
    sleep 5
    continue
  fi
  streak=0
  echo "serving: ${current:-unknown}; waiting for $RELEASE"
  sleep 15
done
[ "$streak" -ge 3 ] || false

# Smoke checks: liveness, readiness three times in a row, one public data endpoint.
stage="smoke"
curl -fsS --max-time 10 -o /dev/null "$base/api/v1/health/live"
for _ in 1 2 3; do
  curl -fsS --max-time 10 -o /dev/null "$base/api/v1/health/ready"
  sleep 5
done
curl -fsS --max-time 10 -o /dev/null "$base/api/v1/networks"

trap - ERR
echo "### ✅ \`$RELEASE\` is serving at $base ($env_name); identity verified via payzen_build_info" >> "$summary"
