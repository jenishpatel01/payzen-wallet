#!/usr/bin/env bash
# Prints the registry digest (sha256:...) that an image reference resolves to right now.
# For a multi-platform or attested image this is the index digest, the same value a pull by
# digest uses. Used to pin a release to the exact image that was verified: tags in GHCR can be
# re-pushed by anyone with packages: write, digests can't change.
#
#   .github/scripts/image-digest.sh ghcr.io/org/payzen-api:<sha>
#
# Requires docker with buildx, logged in to the registry.
set -euo pipefail

ref="${1:?usage: image-digest.sh <image reference>}"
digest=$(docker buildx imagetools inspect "$ref" --format '{{.Manifest.Digest}}')
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo "could not resolve a digest for $ref" >&2; exit 1; }
printf '%s\n' "$digest"
