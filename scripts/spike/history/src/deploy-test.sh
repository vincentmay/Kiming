#!/usr/bin/env bash
# Times schema pushes against the LOCAL backend holding 1.19 M games and 2.38 M sides:
# a no-op push, a new index (blocking backfill), a staged index, an added optional field
# (validation of every document) and a validator change that existing rows break.
# Restores the original schema at the end. Run from the lab folder.
set -u
grep -q "^CONVEX_SELF_HOSTED_URL=http://127.0.0.1:" selfhost.env || { echo "not a local backend, refusing"; exit 1; }
S=convex/schema.ts
cp $S /tmp/schema.orig.ts
push() {
  local name="$1"
  local s=$(date +%s.%N)
  npx convex dev --once --env-file selfhost.env --typecheck disable > /tmp/push.log 2>&1
  local rc=$?
  local e=$(date +%s.%N)
  echo "$name rc=$rc seconds=$(awk "BEGIN{print $e - $s}")"
  grep -E "✖|rror|failed|Schema" /tmp/push.log | head -n 3
}
push "1 no-op push"
sed -i 's|    .index("by_event", \["ev"\]),|    .index("by_event", ["ev"])\n    .index("by_date", ["d"]),|' $S
push "2 new index on chessGames (1.19 M rows, not staged)"
sed -i 's|    .index("by_player_and_opponent_and_date", \["p", "o", "d"\]),|    .index("by_player_and_opponent_and_date", ["p", "o", "d"])\n    .index("by_player_and_eco", ["p", "eco", "d"]),|' $S
push "3 new index on chessSides (2.38 M rows, not staged)"
sed -i 's|    .index("by_player_and_eco", \["p", "eco", "d"\]),|    .index("by_player_and_eco", ["p", "eco", "d"])\n    .index("by_player_and_result", { fields: ["p", "r", "d"], staged: true }),|' $S
push "4 staged index on chessSides"
sed -i '0,/    on: v.string(),/s//    on: v.string(),\n    src: v.optional(v.string()),/' $S
push "5 add optional field to chessSides (validates 2.38 M docs)"
sed -i '0,/    eco: v.optional(v.string()),/s//    eco: v.string(),/' $S
push "6 make chessGames.eco required (some rows lack it)"
cp /tmp/schema.orig.ts $S
push "7 back to the original schema (drops the new indexes)"
