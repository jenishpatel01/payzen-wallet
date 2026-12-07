#!/usr/bin/env bash
# Is this GitHub environment configured for deploys? Prints variable NAMES only, never values.
#
#   MODE=optional  (automatic staging deploys) nothing configured → ready=false, the job skips
#                  with a note; partly configured → fail, naming what is missing
#   MODE=required  (production, manual runs)   anything missing → fail
#
# Needed: DEPLOY_HOOK_URL (secret), API_BASE_URL (https), METRICS_TOKEN (secret; verifies which
# release is serving) and DIRECT_DATABASE_URL (secret; migrations) unless the platform runs the
# migrate image itself (variable MIGRATIONS_BY_PLATFORM=true, e.g. a Render pre-deploy job).
# Outputs: ready=true|false, migrate=true|false.
set -euo pipefail

mode="${MODE:-required}"
env_name="${ENVIRONMENT_NAME:-this environment}"
summary="${GITHUB_STEP_SUMMARY:-/dev/stdout}"
out="${GITHUB_OUTPUT:-/dev/null}"

needed=(DEPLOY_HOOK_URL API_BASE_URL METRICS_TOKEN)
run_migrations=true
if [ "${MIGRATIONS_BY_PLATFORM:-}" = "true" ] || [ "${RUN_MIGRATIONS:-true}" = "false" ]; then run_migrations=false; fi
[ "$run_migrations" = true ] && needed+=(DIRECT_DATABASE_URL)

missing=()
present=0
for v in "${needed[@]}"; do
  if [ -n "${!v:-}" ]; then present=$((present + 1)); else missing+=("$v"); fi
done

if [ "${#missing[@]}" -eq "${#needed[@]}" ] && [ "$mode" = "optional" ]; then
  echo "### ⏭ $env_name is not configured: images were published, nothing was deployed" >> "$summary"
  echo "Set ${needed[*]} in Settings → Environments → $env_name (docs/deployment-setup.md)." >> "$summary"
  echo "ready=false" >> "$out"
  exit 0
fi
if [ "${#missing[@]}" -gt 0 ]; then
  echo "### ❌ $env_name is missing: ${missing[*]}" >> "$summary"
  echo "::error::$env_name is missing: ${missing[*]}"
  exit 1
fi
case "$API_BASE_URL" in https://*) ;; *)
  echo "::error::API_BASE_URL must be an https:// origin"
  exit 1
  ;;
esac
[ "${#METRICS_TOKEN}" -ge 32 ] || { echo "::error::METRICS_TOKEN must be the API's 32+ character token"; exit 1; }

echo "ready=true" >> "$out"
echo "migrate=$run_migrations" >> "$out"
echo "✓ $env_name configured (migrations: $([ "$run_migrations" = true ] && echo "this workflow" || echo "skipped/platform"))"
