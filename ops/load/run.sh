#!/usr/bin/env bash
# Runs one k6 profile against the local load environment (see README.md) and samples, every 5 s
# while it runs, the API and database containers' CPU and memory and the database's connections.
#
#   ops/load/run.sh baseline            # results in ops/load/.data/results/<profile>-<time>/
#
# Never point this at production: BASE defaults to the API container on the internal load network.
set -euo pipefail
profile="${1:?usage: run.sh <baseline|ramp|spike|soak|login|refresh>}"
here="$(cd "$(dirname "$0")" && pwd)"
out="$here/.data/results/$profile-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$out"
base="${BASE:-http://pz-load-api:4000}"
containers="${CONTAINERS:-pz-load-api pz-load-pg}"
pg="${PG_CONTAINER:-pz-load-pg}"

( while true; do
    docker stats --no-stream --format '{{.Name}},{{.CPUPerc}},{{.MemUsage}}' $containers 2>/dev/null | sed "s/^/$(date +%s),/"
    sleep 5
  done ) > "$out/stats.csv" &
stats=$!
# Connections the API holds open to the load database: total, and running a query right now.
( while true; do
    docker exec "$pg" psql -U payzen -d payzen_load -Atc \
      "SELECT extract(epoch FROM now())::int, count(*), count(*) FILTER (WHERE state = 'active') FROM pg_stat_activity WHERE datname = 'payzen_load' AND pid <> pg_backend_pid()" 2>/dev/null | tr '|' ','
    sleep 5
  done ) > "$out/pg.csv" &
conns=$!
trap 'kill $stats $conns 2>/dev/null || true' EXIT

MSYS_NO_PATHCONV=1 docker run --rm --network pz-load-int -v "$here:/scripts" -w /scripts \
  -e BASE="$base" -e PROFILE="$profile" -e USERS_FILE=/scripts/.data/users.json \
  grafana/k6:latest run --quiet --summary-export "/scripts/.data/results/$(basename "$out")/summary.json" api.js \
  2>&1 | tee "$out/k6.txt" || true

kill $stats $conns 2>/dev/null || true
node "$here/summarize.mjs" "$out"
