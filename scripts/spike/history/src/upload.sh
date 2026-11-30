#!/usr/bin/env bash
# Uploads the sample objects to the temporary spike bucket ONLY. Usage: bash upload.sh list.tsv
set -u
BUCKET=kiming-history-spike
put() {
  local key="$1" file="$2" enc="$3"
  local extra=()
  if [ "$enc" = "gzip" ]; then
    extra=(--content-encoding gzip --content-type application/json)
    case "$key" in *.bin.gz) extra=(--content-encoding gzip --content-type application/octet-stream) ;; esac
  fi
  for try in 1 2 3; do
    if npx wrangler r2 object put "$BUCKET/$key" --file "$file" --remote "${extra[@]}" > /dev/null 2>&1; then
      echo "ok $key"
      return 0
    fi
  done
  echo "FAIL $key"
}
export -f put
export BUCKET
s=$(date +%s)
tr '\t' '\037' < "$1" | xargs -P 6 -L 1 -d '\n' bash -c 'IFS=$'"'"'\037'"'"' read -r k f e <<< "$0"; put "$k" "$f" "$e"'
echo "seconds $(( $(date +%s) - s ))"
