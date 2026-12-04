/**
 * PLAYER-RATINGS.md §5.2: each player's gold, experience and last hits at minute 10 of every
 * professional Dota 2 map (OpenDota's per-minute series `gold_t`, `xp_t`, `lh_t`), for the laning
 * score `lane`. Same way as `pull-opendota.mjs`: one explorer request per month, 4 s apart.
 *
 * Writes `$RATINGS_DATA/players/dota-lane-months/<yyyy-mm>.json` and `dota-lane.json`
 * ({ "<match id>": [[slot, gold10, xp10, lh10], …] }).
 *
 *   node scripts/research/ratings/players/pull-opendota-lane.mjs [from=2021-01] [to=2026-12]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const OUT = join(resolve(process.env.RATINGS_DATA ?? ".local/ux/ratings"), "players");
const MONTHS = join(OUT, "dota-lane-months");
mkdirSync(MONTHS, { recursive: true });
const AGENT = {
  "User-Agent": "Kiming-research/1.0 (non-commercial research; one query per month)",
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const monthSql = (from, to) => `SELECT m.match_id,
 string_agg(concat_ws(':', pm.player_slot, coalesce(pm.gold_t[11]::text,''), coalesce(pm.xp_t[11]::text,''), coalesce(pm.lh_t[11]::text,'')), ';' ORDER BY pm.player_slot) p
 FROM matches m JOIN leagues l USING(leagueid) JOIN player_matches pm USING(match_id)
 WHERE l.tier IN ('premium','professional')
 AND m.start_time >= extract(epoch from timestamp '${from}-01') AND m.start_time < extract(epoch from timestamp '${to}-01')
 GROUP BY m.match_id`;

const [fromArg = "2021-01", toArg = "2026-12"] = process.argv.slice(2);
const months = [];
for (let [y, m] = fromArg.split("-").map(Number); `${y}-${String(m).padStart(2, "0")}` < toArg;) {
  const a = `${y}-${String(m).padStart(2, "0")}`;
  m++;
  if (m > 12) [y, m] = [y + 1, 1];
  months.push([a, `${y}-${String(m).padStart(2, "0")}`]);
}
for (const [a, b] of months) {
  const file = join(MONTHS, `${a}.json`);
  if (existsSync(file)) continue;
  const res = await fetch(
    `https://api.opendota.com/api/explorer?sql=${encodeURIComponent(monthSql(a, b))}`,
    { headers: AGENT },
  );
  if (res.status === 429) {
    console.error("429: stopping; start again later");
    break;
  }
  const j = await res.json();
  if (j.err) throw new Error(j.err);
  writeFileSync(file, JSON.stringify(j.rows));
  console.log(a, j.rows.length);
  await pause(4000);
}
const out = {};
for (const [a] of months) {
  const file = join(MONTHS, `${a}.json`);
  if (!existsSync(file)) continue;
  for (const r of JSON.parse(readFileSync(file, "utf8")))
    out[r.match_id] = r.p
      .split(";")
      .map((s) => s.split(":").map((x) => (x === "" ? null : Number(x))));
}
writeFileSync(join(OUT, "dota-lane.json"), JSON.stringify(out));
console.log("maps", Object.keys(out).length);
