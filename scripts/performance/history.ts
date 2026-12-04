/**
 * The history behind "How they played" (PLAYER-RATINGS.md §8.1 phase 2): every League and Dota 2
 * map of the last 13 months with its ten lines, read in bulk and loaded into the store's
 * `perfMaps` (`apps/web/convex/performance.ts`), so that the block has a full year from its first
 * day instead of filling up over a year from the daily jobs. Runs on the owner's machine.
 *
 *   node scripts/performance/history.ts pull                 # the months not on disk yet
 *   node scripts/performance/history.ts build                # perf-maps.jsonl from what is on disk
 *   node scripts/performance/history.ts load --deployment <name>   # or --prod; batches of maps
 *
 * Options: --data <dir> (default $RATINGS_DATA or ~/kiming-ratings-data: the study's copy, whose
 * months are reused as they are), --from and --to <yyyy-mm> (default the 13 months to this one),
 * --only dota2|lol, --dry (load: count the batches, send nothing).
 *
 * Sources and cost, in the study's way (`scripts/research/ratings/players/pull-*.mjs`):
 * - Dota 2: OpenDota's explorer, one SQL request per month for the lines (leagues OpenDota rates
 *   "premium" or "professional") and one for the minute-10 values, 4 s apart, plus one for the
 *   professionals' names: 27 requests for 13 months, none for a month already on disk. Within
 *   OpenDota's free use (60 a minute, 3,000 a day).
 * - League: Leaguepedia's Cargo tables (CC BY-SA 3.0), the "Primary" tournaments of the major
 *   regions, 500 lines a request, 15 s apart (Fandom refuses quicker visitors that are not signed
 *   in): about 4–6 requests a month, some 70 for 13 months (about 18 minutes).
 * - The month under way is always read again; earlier months only where they are missing.
 * - Load: `npx convex run performance:addMaps` per batch of about 20 maps (a Windows command line
 *   holds 32,767 characters): some 500 runs for 13 months of both games, a write per new map and
 *   an index read per map. A map already kept is skipped, so a load can be run again.
 *
 * Levels: Dota 2 has one ("professional leagues": OpenDota's "premium" and "professional", which
 * rates few 2026 leagues "premium"); Leaguepedia's major-region "Primary" events are League's level
 * 1 (Tier S–A). Professionals stand by name (`h:<name>`, OpenDota's list of notable players,
 * Leaguepedia's page) until the daily recompute ties them to the store's players by the lines
 * that carry both; Dota 2 accounts without a name stand by their account (`od:<id>`), in the
 * comparison but on no page.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type DotaPerfInput,
  type PerfMap,
  dotaPerfMap,
  lolPerfMap,
  plainHandle,
} from "../../packages/domain/src/performance.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const APP = join(ROOT, "apps", "web");
const AGENT = { "User-Agent": "Kiming-history/1.0 (non-commercial; one query per month)" };
const DOTA_BREATH = 4000;
const LP_BREATH = 15000;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

const argv = process.argv.slice(2);
const command = argv[0];
const opt = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? (argv[i + 1] ?? "") : undefined;
};
const flag = (name: string) => argv.includes(`--${name}`);

const DATA = join(
  resolve(opt("data") ?? process.env.RATINGS_DATA ?? join(homedir(), "kiming-ratings-data")),
  "players",
);
const month = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
const now = new Date();
const thisMonth = month(now);
const fromMonth =
  opt("from") ?? month(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12, 1)));
const toMonth = opt("to") ?? thisMonth;
const only = opt("only");

/** Pairs of months [a, the one after], from `fromMonth` to `toMonth` inclusive. */
function months(): [string, string][] {
  const out: [string, string][] = [];
  let [y, m] = fromMonth.split("-").map(Number) as [number, number];
  for (;;) {
    const a = `${y}-${String(m).padStart(2, "0")}`;
    if (a > toMonth) break;
    m++;
    if (m > 12) [y, m] = [y + 1, 1];
    out.push([a, `${y}-${String(m).padStart(2, "0")}`]);
  }
  return out;
}

let requests = 0;
const log = (text: string) => console.log(text);

// ---------------------------------------------------------------------------------------------
// Dota 2: OpenDota's explorer (the study's queries, `pull-opendota.mjs`, `pull-opendota-lane.mjs`)

const FIELDS = [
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

const linesSql = (
  from: string,
  to: string,
) => `SELECT m.match_id, m.start_time, m.duration, m.leagueid, l.tier,
 m.radiant_team_id rt, m.dire_team_id dt, m.radiant_win rw,
 string_agg(concat_ws(':', ${FIELDS.map((f) => `coalesce(pm.${f}::text,'')`).join(", ")}), ';' ORDER BY pm.player_slot) p
 FROM matches m JOIN leagues l USING(leagueid) JOIN player_matches pm USING(match_id)
 WHERE l.tier IN ('premium','professional')
 AND m.start_time >= extract(epoch from timestamp '${from}-01') AND m.start_time < extract(epoch from timestamp '${to}-01')
 GROUP BY m.match_id, l.tier`;

const laneSql = (from: string, to: string) => `SELECT m.match_id,
 string_agg(concat_ws(':', pm.player_slot, coalesce(pm.gold_t[11]::text,''), coalesce(pm.xp_t[11]::text,''), coalesce(pm.lh_t[11]::text,'')), ';' ORDER BY pm.player_slot) p
 FROM matches m JOIN leagues l USING(leagueid) JOIN player_matches pm USING(match_id)
 WHERE l.tier IN ('premium','professional')
 AND m.start_time >= extract(epoch from timestamp '${from}-01') AND m.start_time < extract(epoch from timestamp '${to}-01')
 GROUP BY m.match_id`;

async function explorer(sql: string): Promise<unknown[]> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (requests) await pause(DOTA_BREATH);
    requests++;
    const res = await fetch(
      `https://api.opendota.com/api/explorer?sql=${encodeURIComponent(sql)}`,
      {
        headers: AGENT,
      },
    );
    if (res.status === 429) {
      log("OpenDota: 429, waiting a minute");
      await pause(60_000);
      continue;
    }
    const body = (await res.json()) as { rows?: unknown[]; err?: string };
    if (body.err) throw new Error(body.err);
    return body.rows ?? [];
  }
  throw new Error("OpenDota refused three times; start again later");
}

async function pullDota(): Promise<void> {
  for (const dir of ["dota-months", "dota-lane-months"])
    mkdirSync(join(DATA, dir), { recursive: true });
  for (const [a, b] of months()) {
    for (const [dir, sql] of [
      ["dota-months", linesSql],
      ["dota-lane-months", laneSql],
    ] as const) {
      const file = join(DATA, dir, `${a}.json`);
      if (existsSync(file) && a < thisMonth) continue;
      const rows = await explorer(sql(a, b));
      writeFileSync(file, JSON.stringify(rows));
      log(`Dota 2 ${dir} ${a}: ${rows.length} maps`);
    }
  }
  const pros = join(DATA, "dota-pros.json");
  if (!existsSync(pros)) {
    const rows = await explorer(
      "SELECT account_id, name, team_id, fantasy_role, team_name FROM notable_players",
    );
    writeFileSync(pros, JSON.stringify(rows));
    log(`Dota 2 professionals: ${rows.length}`);
  }
}

function buildDota(): PerfMap[] {
  const names = new Map<number, string>();
  const prosFile = join(DATA, "dota-pros.json");
  if (existsSync(prosFile))
    for (const p of JSON.parse(readFileSync(prosFile, "utf8")) as {
      account_id: number;
      name: string | null;
    }[])
      if (p.name) names.set(p.account_id, p.name);
  const out: PerfMap[] = [];
  for (const [a] of months()) {
    const file = join(DATA, "dota-months", `${a}.json`);
    if (!existsSync(file)) continue;
    const laneFile = join(DATA, "dota-lane-months", `${a}.json`);
    const lane = new Map<number, Map<number, (number | null)[]>>();
    if (existsSync(laneFile))
      for (const r of JSON.parse(readFileSync(laneFile, "utf8")) as {
        match_id: number;
        p: string;
      }[])
        lane.set(
          r.match_id,
          new Map(
            r.p.split(";").map((s) => {
              const v = s.split(":").map((x) => (x === "" ? null : Number(x)));
              return [v[0]!, v];
            }),
          ),
        );
    for (const r of JSON.parse(readFileSync(file, "utf8")) as {
      match_id: number;
      start_time: number;
      duration: number;
      tier: string;
      p: string;
    }[]) {
      const at10 = lane.get(r.match_id);
      const players: DotaPerfInput[] = r.p.split(";").map((s) => {
        const v = s.split(":");
        const f = Object.fromEntries(
          FIELDS.map((name, i) => [name, v[i] === "" || v[i] === undefined ? null : Number(v[i])]),
        ) as Record<string, number | null>;
        const id = f.account_id;
        const name = id ? names.get(id) : undefined;
        const ten = at10?.get(f.player_slot ?? -1);
        return {
          // A professional by name, which ties to the store's player; anyone else by account.
          who: name && plainHandle(name) ? `h:${plainHandle(name)}` : id ? `od:${id}` : "",
          ...(name && { handle: name }),
          side: (f.player_slot ?? 0) < 128 ? 0 : 1,
          lane: f.lane_role,
          k: f.kills ?? 0,
          d: f.deaths ?? 0,
          a: f.assists ?? 0,
          gold: f.net_worth,
          cs: f.last_hits,
          dmg: f.hero_damage,
          g10: ten?.[1] ?? null,
          x10: ten?.[2] ?? null,
          lh10: ten?.[3] ?? null,
        };
      });
      const map = dotaPerfMap({
        matchId: r.match_id,
        at: r.start_time * 1000,
        seconds: r.duration,
        players,
      });
      if (map) out.push(map);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// League: Leaguepedia's Cargo tables (the study's query, `pull-leaguepedia.mjs`)

const MAJOR = ["Korea", "China", "Europe", "EMEA", "North America", "Americas", "International"];
const CARGO = {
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

async function cargoPage(
  from: string,
  to: string,
  offset: number,
): Promise<Record<string, string>[]> {
  const q = new URLSearchParams({
    action: "cargoquery",
    format: "json",
    tables: "ScoreboardPlayers=SP,ScoreboardGames=SG,Tournaments=T",
    join_on: "SP.GameId=SG.GameId,SG.OverviewPage=T.OverviewPage",
    fields: Object.entries(CARGO)
      .map(([as, f]) => `${f}=${as}`)
      .join(","),
    where: `SG.DateTime_UTC >= '${from}-01' AND SG.DateTime_UTC < '${to}-01' AND T.TournamentLevel='Primary' AND T.Region IN (${MAJOR.map((r) => `'${r}'`).join(",")})`,
    order_by: "SG.DateTime_UTC,SP.GameId,SP.Side,SP.Role_Number",
    limit: "500",
    offset: String(offset),
  });
  for (let attempt = 0; attempt < 5; attempt++) {
    if (requests) await pause(LP_BREATH);
    requests++;
    const res = await fetch(`https://lol.fandom.com/api.php?${q}`, { headers: AGENT });
    const body = res.ok
      ? ((await res.json().catch(() => null)) as {
          cargoquery?: { title: Record<string, string> }[];
        } | null)
      : null;
    if (body?.cargoquery) return body.cargoquery.map((r) => r.title);
    log(`Leaguepedia refused (${res.status}); resting two minutes`);
    await pause(120_000);
  }
  throw new Error("Leaguepedia refused five times; start again later");
}

async function pullLol(): Promise<void> {
  const dir = join(DATA, "lol-months");
  mkdirSync(dir, { recursive: true });
  for (const [a, b] of months()) {
    const file = join(dir, `${a}.json`);
    if (existsSync(file) && a < thisMonth) continue;
    const rows: Record<string, string>[] = [];
    for (let offset = 0; ; offset += 500) {
      const got = await cargoPage(a, b, offset);
      rows.push(...got);
      if (got.length < 500) break;
    }
    writeFileSync(file, JSON.stringify(rows));
    log(`League ${a}: ${rows.length} lines`);
  }
}

function buildLol(): PerfMap[] {
  const out: PerfMap[] = [];
  for (const [a] of months()) {
    const file = join(DATA, "lol-months", `${a}.json`);
    if (!existsSync(file)) continue;
    const games = new Map<string, Record<string, string>[]>();
    for (const r of JSON.parse(readFileSync(file, "utf8")) as Record<string, string>[]) {
      if (!MAJOR.includes(r.region ?? "") || !r.g) continue;
      games.set(r.g, [...(games.get(r.g) ?? []), r]);
    }
    for (const rows of games.values()) {
      const first = rows[0]!;
      const minutes = Number(first.len);
      const at = Date.parse(`${(first.at ?? "").replace(" ", "T")}Z`);
      if (!Number.isFinite(at)) continue;
      const num = (x: string | undefined) => (x === undefined || x === "" ? undefined : Number(x));
      const map = lolPerfMap({
        at,
        level: 1,
        clock: Number.isFinite(minutes) ? Math.round(minutes * 60) : undefined,
        lines: rows.map((r) => ({
          playerId: "",
          handle: r.p ?? "",
          side: r.side === "1" ? 0 : 1,
          kills: Number(r.k),
          deaths: Number(r.d),
          assists: Number(r.a),
          role: r.role,
          gold: num(r.gold),
          cs: num(r.cs),
          damage: num(r.dmg),
        })),
      });
      if (map) out.push(map);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------

const OUT = () => join(DATA, "perf-maps.jsonl");

function build(): void {
  const maps = [
    ...(only === "lol" ? [] : buildDota()),
    ...(only === "dota2" ? [] : buildLol()),
  ].sort((x, y) => x.at - y.at);
  writeFileSync(OUT(), `${maps.map((m) => JSON.stringify(m)).join("\n")}\n`);
  const count = (g: string) => maps.filter((m) => m.game === g).length;
  log(
    `${maps.length} maps ${fromMonth} to ${toMonth} -> ${OUT()}: Dota 2 ${count("dota2")}, League ${count("lol")}`,
  );
}

function load(): void {
  const target = flag("prod")
    ? ["--prod"]
    : opt("deployment")
      ? ["--deployment", opt("deployment")!]
      : null;
  if (!target && !flag("dry")) throw new Error("Say where: --prod, or --deployment <name>.");
  const maps = readFileSync(OUT(), "utf8").split("\n").filter(Boolean);
  const cli = join(APP, "node_modules", "convex", "bin", "main.js");
  // A batch is one command line, and Windows allows 32,767 characters.
  const LINE = 24_000;
  const total = { added: 0, kept: 0, batches: 0 };
  for (let at = 0; at < maps.length;) {
    const batch: string[] = [];
    let length = 0;
    while (at < maps.length && (!batch.length || length + maps[at]!.length + 1 <= LINE)) {
      length += maps[at]!.length + 1;
      batch.push(maps[at++]!);
    }
    total.batches++;
    if (flag("dry")) continue;
    const run = spawnSync(
      process.execPath,
      [cli, "run", "performance:addMaps", `{"maps":[${batch.join(",")}]}`, ...target!],
      { cwd: APP, encoding: "utf8" },
    );
    if (run.status !== 0) throw new Error(run.stderr || run.stdout);
    const got = JSON.parse(run.stdout) as { added: number; kept: number };
    total.added += got.added;
    total.kept += got.kept;
    if (total.batches % 20 === 0) log(`  ${at} of ${maps.length}: ${JSON.stringify(total)}`);
  }
  log(`${maps.length} maps in ${total.batches} batches: ${JSON.stringify(total)}`);
}

switch (command) {
  case "pull":
    if (only !== "lol") await pullDota();
    if (only !== "dota2") await pullLol();
    log(`${requests} requests`);
    break;
  case "build":
    build();
    break;
  case "load":
    load();
    break;
  default:
    log("node scripts/performance/history.ts pull | build | load --deployment <name> | --prod");
}
