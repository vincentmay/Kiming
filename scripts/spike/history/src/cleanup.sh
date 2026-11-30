#!/usr/bin/env bash
# Deletes every object the spike uploaded, then the temporary bucket itself. Only this bucket.
# Usage: bash cleanup.sh upload.tsv
set -u
BUCKET=kiming-history-spike
del() {
  for try in 1 2 3; do
    npx wrangler r2 object delete "$BUCKET/$1" --remote > /dev/null 2>&1 && { echo "deleted $1"; return 0; }
  done
  echo "FAIL $1"
}
export -f del
export BUCKET
cut -f1 "$1" | xargs -P 6 -I{} bash -c 'del "$@"' _ {}
npx wrangler r2 bucket delete "$BUCKET" 2>&1 | tail -n 2
