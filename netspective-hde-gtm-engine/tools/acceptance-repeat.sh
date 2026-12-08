#!/usr/bin/env bash
# Local check for repeatability (quickstart V12): run the acceptance suite three times in the default
# shuffled order, then once more with a different shuffle seed, and compare the passing test lists.
set -euo pipefail
cd "$(dirname "$0")/.."

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

run() { # run <label> [extra vitest args]
  local label="$1"; shift
  pnpm exec vitest run --project acceptance --reporter=json --outputFile.json="$tmp/$label.json" "$@" >/dev/null 2>&1 || true
  node -e '
    const r = require(process.argv[1]);
    const rows = [];
    for (const f of r.testResults) for (const a of f.assertionResults) rows.push(a.status + " " + a.fullName);
    console.log(rows.sort().join("\n"));
  ' "$tmp/$label.json" > "$tmp/$label.txt"
}

run one
run two
run three
run seeded --sequence.seed=424242

status=0
for other in two three seeded; do
  if ! diff -u "$tmp/one.txt" "$tmp/$other.txt" > "$tmp/diff-$other.txt"; then
    echo "DIFFERENT: run '$other' does not match run 'one'"
    cat "$tmp/diff-$other.txt"
    status=1
  fi
done
failed="$(grep -c '^failed ' "$tmp/one.txt" || true)"
echo "passing: $(grep -c '^passed ' "$tmp/one.txt"), failing: $failed"
[ "$status" -eq 0 ] && echo "Identical results across 3 runs and a reseeded run."
exit $status
