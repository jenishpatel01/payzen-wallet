#!/usr/bin/env bash
# Forward-only migrations with the release's own migrate image, BEFORE the new API version is
# deployed (the API's readiness also stays 503 while a bundled migration is missing, so a new
# version never serves an old schema). Inputs: MIGRATE_IMAGE, MIGRATE_DIGEST, DIRECT_DATABASE_URL,
# RELEASE. The image runs by digest (resolved by verify-release.sh or image-digest.sh), so a tag
# re-pushed after verification can't change what touches the database.
set -euo pipefail

: "${MIGRATE_IMAGE:?}" "${RELEASE:?}"
: "${DIRECT_DATABASE_URL:?DIRECT_DATABASE_URL is required to run migrations}"
summary="${GITHUB_STEP_SUMMARY:-/dev/stdout}"

: "${MIGRATE_DIGEST:?MIGRATE_DIGEST is required: migrations run only from a verified digest}"
[[ "$MIGRATE_DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo "MIGRATE_DIGEST is not a sha256 digest" >&2; exit 1; }
image="${MIGRATE_IMAGE%:*}@$MIGRATE_DIGEST"
echo "Applying migrations with $image"
# The URL reaches the container through the environment (-e NAME without a value), never as a
# command-line argument, so it is not visible in the process list or the step's command echo.
if ! DATABASE_URL="$DIRECT_DATABASE_URL" docker run --rm -e DATABASE_URL "$image"; then
  {
    echo "### ❌ Migrations failed for \`$RELEASE\`; the new API version was NOT deployed"
    echo "- The release that was serving keeps serving (migrations are additive)."
    echo "- Check \`prisma migrate status\` against this database. A failed migration must be fixed"
    echo "  with a new forward migration (docs/backup-and-recovery.md#bad-migration); never edit an applied one."
  } >> "$summary"
  exit 1
fi
echo "✓ migrations applied" >> "$summary"
