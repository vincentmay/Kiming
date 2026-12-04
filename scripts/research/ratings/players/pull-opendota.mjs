/**
 * PLAYER-RATINGS.md §5.1: every professional Dota 2 map OpenDota holds, with the ten players'
 * lines, read through OpenDota's public SQL explorer (`GET /api/explorer?sql=`), one request per
 * month (the map's ten lines are packed into one row, so a month is ~2 MB in one answer).
 * About 75 requests in all, 4 s apart: far gentler than one `/matches/{id}` request per map
 * (OpenDota allows 60 a minute and 3,000 a day without a key).
 *
 * Writes to `$RATINGS_DATA/players/` (default `.local/ux/ratings/players/`):
 *   dota-maps.jsonl   one map per line: id, at, duration, league, tier, teams, winner, players
 *   dota-leagues.json leagues (id, name, tier)
 *   dota-teams.json   teams (id, name, tag)
 *   dota-pros.json    OpenDota's notable players (account id, name, team, fantasy role)
 *
 *   node scripts/research/ratings/players/pull-opendota.mjs [from=2021-01] [to=2026-12]
 *
 * A month already on disk is skipped, so a run that stops can simply be started again.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const OUT = join(resolve(process.env.RATINGS_DATA ?? ".local/ux/ratings"), "players");
const MONTHS = join(OUT, "dota-months");
mkdirSync(MONTHS, { recursive: true });
const AGENT = {
  "User-Agent": "Kiming-research/1.0 (non-commercial research; one query per month)",
};
const BREATH = 4000;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function sql(text) {
  const url = `https://api.opendota.com/api/explorer?sql=${encodeURIComponent(text)}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: AGENT });
    if (res.status === 429) {
      console.error("429: waiting a minute");
      await pause(60_000);
      continue;
    }
    const j = await res.json();
    if (j.err) throw new Error(`${j.err}`);
    return j.rows;
  }
  throw new Error("refused three times");
}

/** Fields of a player's line, in order (NULL becomes ""). */
export const FIELDS = [
  "account_id",
  "player_slot",
  "hero_id",
  "kills",
  "deaths",
  "assists",
  "gold_per_min",
  "xp_per_min",
  "last_hits",
  "denies",
  "hero_damage",
  "tower_damage",
  "hero_healing",
  "lane_role",
  "net_worth",
  "obs_placed",
  "sen_placed",
  "stuns",
  "teamfight_participation",
];

const monthSql = (from, to) => `SELECT m.match_id, m.start_time, m.duration, m.leagueid, l.tier,
 m.radiant_team_id rt, m.dire_team_id dt, m.radiant_win rw,
 string_agg(concat_ws(':', ${FIELDS.map((f) => `coalesce(pm.${f}::text,'')`).join(", ")}), ';' ORDER BY pm.player_slot) p
 FROM matches m JOIN leagues l USING(leagueid) JOIN player_matches pm USING(match_id)
 WHERE l.tier IN ('premium','professional')
 AND m.start_time >= extract(epoch from timestamp '${from}-01') AND m.start_time < extract(epoch from timestamp '${to}-01')
 GROUP BY m.match_id, l.tier`;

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
  const rows = await sql(monthSql(a, b));
  writeFileSync(file, JSON.stringify(rows));
  console.log(a, rows.length);
  await pause(BREATH);
}

for (const [name, q] of [
  [
    "dota-leagues.json",
    "SELECT leagueid, name, tier FROM leagues WHERE tier IN ('premium','professional')",
  ],
  ["dota-teams.json", "SELECT team_id, name, tag FROM teams"],
  [
    "dota-pros.json",
    "SELECT account_id, name, team_id, fantasy_role, team_name FROM notable_players",
  ],
]) {
  if (existsSync(join(OUT, name))) continue;
  writeFileSync(join(OUT, name), JSON.stringify(await sql(q)));
  console.log(name);
  await pause(BREATH);
}

// One map per line, players unpacked.
const lines = [];
for (const [a] of months) {
  const file = join(MONTHS, `${a}.json`);
  if (!existsSync(file)) continue;
  for (const r of JSON.parse(readFileSync(file, "utf8"))) {
    const players = r.p.split(";").map((s) => {
      const v = s.split(":");
      return Object.fromEntries(FIELDS.map((f, i) => [f, v[i] === "" ? null : Number(v[i])]));
    });
    lines.push(
      JSON.stringify({
        id: r.match_id,
        at: r.start_time * 1000,
        duration: r.duration,
        league: r.leagueid,
        tier: r.tier,
        teams: [r.rt, r.dt],
        winner: r.rw === true ? 0 : r.rw === false ? 1 : null,
        players,
      }),
    );
  }
}
writeFileSync(join(OUT, "dota-maps.jsonl"), `${lines.join("\n")}\n`);
console.log("maps", lines.length);
