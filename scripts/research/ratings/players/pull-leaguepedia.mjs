/**
 * PLAYER-RATINGS.md §5.1: every player's line of every game in Leaguepedia's "Primary"
 * tournaments (the top regional leagues and the international events), read from the wiki's
 * Cargo tables (ScoreboardPlayers joined to ScoreboardGames and Tournaments). Leaguepedia is
 * CC BY-SA 3.0; it asks for no key. Asked politely: one request at a time, 12–15 s apart (Fandom
 * refuses visitors who are not signed in after a few quicker ones), two minutes' rest when refused,
 * 500 lines (50 games) per request, about 70 requests per year of games. Each page is kept as it
 * arrives, so a refusal or a stop loses nothing.
 *
 * Writes `$RATINGS_DATA/players/lol-months/<yyyy-mm>.json` (a month already on disk is skipped,
 * so a run that stops can be started again) and `lol-lines.jsonl` (one player line per row).
 *
 *   node scripts/research/ratings/players/pull-leaguepedia.mjs [from=2021-01] [to=2026-12]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const OUT = join(resolve(process.env.RATINGS_DATA ?? ".local/ux/ratings"), "players");
const MONTHS = join(OUT, "lol-months");
mkdirSync(MONTHS, { recursive: true });
const AGENT = { "User-Agent": "Kiming-research/1.0 (non-commercial research; polite pace)" };
const BREATH = Number(process.env.LP_BREATH ?? 12000);
/**
 * The regions read (Leaguepedia's `Tournaments.Region`): the four major leagues' and the
 * international events. Months read before this filter (2021-01 to 2022-02) hold every region;
 * `load.ts` keeps the same regions, so the study is the same either way.
 */
export const MAJOR = [
  "Korea",
  "China",
  "Europe",
  "EMEA",
  "North America",
  "Americas",
  "International",
];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const FIELDS = {
  g: "SP.GameId",
  p: "SP.Link",
  team: "SP.Team",
  role: "SP.Role",
  champ: "SP.Champion",
  k: "SP.Kills",
  d: "SP.Deaths",
  a: "SP.Assists",
  gold: "SP.Gold",
  cs: "SP.CS",
  dmg: "SP.DamageToChampions",
  vs: "SP.VisionScore",
  win: "SP.PlayerWin",
  side: "SP.Side",
  at: "SG.DateTime_UTC",
  len: "SG.Gamelength_Number",
  t1: "SG.Team1",
  t2: "SG.Team2",
  tour: "SG.OverviewPage",
  region: "T.Region",
};

async function page(from, to, offset) {
  const q = new URLSearchParams({
    action: "cargoquery",
    format: "json",
    tables: "ScoreboardPlayers=SP,ScoreboardGames=SG,Tournaments=T",
    join_on: "SP.GameId=SG.GameId,SG.OverviewPage=T.OverviewPage",
    fields: Object.entries(FIELDS)
      .map(([as, f]) => `${f}=${as}`)
      .join(","),
    where: `SG.DateTime_UTC >= '${from}-01' AND SG.DateTime_UTC < '${to}-01' AND T.TournamentLevel='Primary' AND T.Region IN (${MAJOR.map((r) => `'${r}'`).join(",")})`,
    order_by: "SG.DateTime_UTC,SP.GameId,SP.Side,SP.Role_Number",
    limit: "500",
    offset: String(offset),
  });
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(`https://lol.fandom.com/api.php?${q}`, { headers: AGENT });
    const j = res.ok ? await res.json().catch(() => null) : null;
    if (j?.cargoquery) return j.cargoquery.map((r) => r.title);
    console.error(
      `refused (${res.status} ${JSON.stringify(j?.error?.code ?? "")}); resting two minutes`,
    );
    await pause(120_000);
  }
  throw new Error("refused five times");
}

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
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const part = join(MONTHS, `${a}.part${offset}.json`);
    let got;
    if (existsSync(part)) got = JSON.parse(readFileSync(part, "utf8"));
    else {
      got = await page(a, b, offset);
      writeFileSync(part, JSON.stringify(got));
      await pause(BREATH);
    }
    rows.push(...got);
    if (got.length < 500) break;
  }
  writeFileSync(file, JSON.stringify(rows));
  console.log(a, rows.length);
}

const lines = [];
for (const [a] of months) {
  const file = join(MONTHS, `${a}.json`);
  if (!existsSync(file)) continue;
  for (const r of JSON.parse(readFileSync(file, "utf8"))) lines.push(JSON.stringify(r));
}
writeFileSync(join(OUT, "lol-lines.jsonl"), `${lines.join("\n")}\n`);
console.log("lines", lines.length);
