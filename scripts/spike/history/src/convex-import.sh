#!/usr/bin/env bash
# Imports the candidate-D JSONL files into the LOCAL Convex backend and times each table.
# selfhost.env must point at 127.0.0.1 (the backend binary run by hand); never a cloud deployment.
set -u
D=${D_DIR:?set D_DIR to the folder with the JSONL files from build-d-convex.mjs}
grep -q "^CONVEX_SELF_HOSTED_URL=http://127.0.0.1:" selfhost.env || { echo "not a local backend, refusing"; exit 1; }
for t in ${TABLES:-chessGames chessSides chessPlayers chessEvents}; do
  s=$(date +%s.%N)
  npx convex import --env-file selfhost.env --table "$t" "$D/$t.jsonl" --replace --yes > "$D/import-$t.log" 2>&1
  rc=$?
  e=$(date +%s.%N)
  echo "$t rc=$rc seconds=$(awk "BEGIN{print $e - $s}")"
  tail -n 2 "$D/import-$t.log"
done
