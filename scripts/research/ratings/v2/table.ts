/**
 * RATINGS-V2.md §5 "Build": the table rules of phase 2 (`packages/domain/src/predict/table.ts`)
 * on every year of the six games.
 *
 *   node scripts/research/ratings/v2/table.ts successors        # the ids joined, game by game
 *   node scripts/research/ratings/v2/table.ts audit             # §5.4's audit, old rules and new
 *
 * The audit fits the strengths as of every month's end (as `monthly.ts`, with each series' region
 * tag and League's league part, the strengths' parts of production) twice: on the source's ids
 * with the rules before phase 2 (deviation < 75, a series within 180 days), and on the joined ids
 * with the new rules. The fits are kept under `<data>/logs/` so that a second run only counts.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA, type Game } from "../data.ts";
import { regionOf } from "../../../../packages/domain/src/predict/regions.ts";
import { Strengths, type SeriesPlayed } from "../../../../packages/domain/src/predict/strength.ts";
import {
  activeDaysOf,
  coreOf,
  joinSuccessors,
  rosterMarksOf,
  successorsOf,
  tableOf,
  type TeamRename,
} from "../../../../packages/domain/src/predict/table.ts";
import { ALL_GAMES, DAY, GAME_NAME, REACH_DAYS, lineupAt, ofGame } from "./common.ts";

type Played = SeriesPlayed & { names: readonly [string, string]; label?: string };

/** A game's series as the app's fit reads them: with line-ups, region and (League) league. */
function seriesOf(game: Game): Played[] {
  return ofGame(game).map((r) => ({
    at: r.at,
    teams: [r.a, r.b] as const,
    score: r.score,
    winner: r.winner,
    tier: r.tier,
    lineups: [lineupAt(r.a, r.day), lineupAt(r.b, r.day)] as const,
    ...(game === "lol" && r.league ? { league: r.league } : {}),
    ...(regionOf(r.label) ? { region: regionOf(r.label) } : {}),
    names: r.names,
    label: r.label,
  }));
}

/** League's renames from Leaguepedia, as kept under `<data>/logs/lol-renames.json`. */
function renamesOf(game: Game): TeamRename[] {
  const path = join(DATA, "logs", "lol-renames.json");
  return game === "lol" && existsSync(path)
    ? (JSON.parse(readFileSync(path, "utf8")) as TeamRename[])
    : [];
}

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

function successors() {
  for (const g of ALL_GAMES) {
    const list = seriesOf(g);
    const names = new Map<string, string>();
    const first = new Map<string, number>();
    const last = new Map<string, number>();
    for (const r of list)
      r.teams.forEach((t, i) => {
        names.set(t, r.names[i]!);
        if (!first.has(t)) first.set(t, r.at);
        last.set(t, r.at);
      });
    const joined = successorsOf(g, list, renamesOf(g));
    console.log(`\n## ${GAME_NAME[g]}: ${joined.size} ids joined\n`);
    for (const [old, next] of [...joined].sort(([a], [b]) => last.get(a)! - last.get(b)!))
      console.log(
        `- ${names.get(old)} (${old}, last ${iso(last.get(old)!)}) → ${names.get(next)} (${next}, first ${iso(first.get(next)!)})`,
      );
  }
}

interface Row {
  team: string;
  rating: number;
  deviation: number;
  /** Days since 1970. */
  lastPlayed: number;
}
interface Month {
  game: string;
  day: number;
  rows: Row[];
}

/** The strengths at every month's end, of the series given; the top 80 within a year. */
function months(game: Game, list: SeriesPlayed[]): Month[] {
  const out: Month[] = [];
  const m = new Strengths(game === "lol" ? { leagueSd: 1.5 } : {});
  let i = 0;
  const first = new Date(list[0]!.at);
  let y = first.getUTCFullYear();
  let mo = first.getUTCMonth() + 1;
  for (;;) {
    if (mo === 12) {
      y++;
      mo = 0;
    } else mo++;
    const day = Math.floor(Date.UTC(y, mo, 1) / DAY);
    if (day > Math.floor(Date.parse("2026-12-02") / DAY)) break;
    while (i < list.length && list[i]!.at < day * DAY) m.add(list[i++]!);
    m.forget((day - REACH_DAYS) * DAY);
    if (day < Date.parse("2019-06-01") / DAY) continue;
    m.fit(day * DAY);
    const rows = m
      .strengths()
      .filter((s) => s.deviation < 120 && day * DAY - s.lastPlayed <= 365 * DAY)
      .sort((a, b) => b.rating - a.rating)
      .slice(0, 80)
      .map((s) => ({
        team: s.team,
        rating: Math.round(s.rating * 10) / 10,
        deviation: Math.round(s.deviation * 10) / 10,
        lastPlayed: Math.floor(s.lastPlayed / DAY),
      }));
    out.push({ game, day, rows });
  }
  return out;
}

function cached(file: string, make: () => Month[]): Month[] {
  const path = join(DATA, "logs", file);
  if (existsSync(path)) return JSON.parse(readFileSync(path, "utf8")) as Month[];
  const t0 = Date.now();
  const out = make();
  writeFileSync(path, JSON.stringify(out));
  console.error(`${file}: ${out.length} months in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return out;
}

interface Count {
  months: number;
  places: number;
  idle90: number;
  idlePast: number;
  never: number;
  moved: number;
  topIdle: number;
  examples: string[];
}

function audit() {
  const lines: string[] = [];
  const print = (s: string) => {
    console.log(s);
    lines.push(s);
  };
  print(
    "\n| Game | Rules | Month-ends | Top-10 places | …idle 90+ days | …idle past the game's window | …never played again | …most of last line-up playing elsewhere | #1 idle past the window |",
  );
  print("|---|---|--:|--:|--:|--:|--:|--:|--:|");
  const notes: string[] = [];
  for (const g of ALL_GAMES) {
    const raw = seriesOf(g);
    const names = new Map<string, string>();
    for (const r of raw) r.teams.forEach((t, i) => names.set(t, r.names[i]!));
    const joins = successorsOf(g, raw, renamesOf(g));
    const joined = joinSuccessors(raw, joins);
    const before = cached(`table-${g}-before.json`, () => months(g, raw));
    const after = cached(`table-${g}-after.json`, () => months(g, joined));
    const lastDay = Math.floor(raw[raw.length - 1]!.at / DAY);
    const window = activeDaysOf(g);
    for (const [label, list, tables, rule] of [
      ["before (dev < 75, 180 days)", raw, before, "old"],
      ["after (phase 2)", joined, after, "new"],
    ] as const) {
      const days = new Map<string, number[]>();
      // Each player's teams by day, and each team's line-ups by day, from the series (as §5.4).
      const playerAt = new Map<string, { day: number; team: string }[]>();
      const lineups = new Map<string, { day: number; who: readonly string[] }[]>();
      for (const r of list)
        r.teams.forEach((t, i) => {
          const day = Math.floor(r.at / DAY);
          const list = days.get(t) ?? [];
          list.push(day);
          days.set(t, list);
          const who = r.lineups?.[i];
          if (!who) return;
          const own = lineups.get(t) ?? [];
          own.push({ day, who });
          lineups.set(t, own);
          for (const p of who) {
            const seen = playerAt.get(p) ?? [];
            seen.push({ day, team: t });
            playerAt.set(p, seen);
          }
        });
      const lastLineup = (team: string, day: number) =>
        (lineups.get(team) ?? []).filter((x) => x.day <= day).at(-1)?.who ?? [];
      const c: Count = {
        months: 0,
        places: 0,
        idle90: 0,
        idlePast: 0,
        never: 0,
        moved: 0,
        topIdle: 0,
        examples: [],
      };
      for (const m of tables.filter(
        (x) => x.day >= Date.parse("2020-01-01") / DAY && x.day <= lastDay - 180,
      )) {
        let top: Row[];
        if (rule === "old") {
          top = m.rows.filter((r) => r.deviation < 75 && m.day - r.lastPlayed <= 180).slice(0, 10);
        } else {
          const marks = rosterMarksOf(g, list, m.day * DAY);
          const table = tableOf(
            m.rows.map((r) => ({ ...r, lastPlayed: r.lastPlayed * DAY })),
            m.day * DAY,
            { game: g, settled: 75, marks },
          );
          top = m.rows
            .filter((r) => table.get(r.team)?.rank !== undefined)
            .sort((x, y) => table.get(x.team)!.rank! - table.get(y.team)!.rank!)
            .slice(0, 10);
        }
        if (top.length < 10) continue;
        c.months++;
        top.forEach((r, i) => {
          c.places++;
          const away = m.day - r.lastPlayed;
          if (away >= 90) c.idle90++;
          if (away > window) {
            c.idlePast++;
            if (i === 0) c.topIdle++;
          }
          const stale: string[] = [];
          if (!(days.get(r.team) ?? []).some((d) => d >= m.day)) {
            c.never++;
            stale.push("never again");
          }
          const who = lastLineup(r.team, r.lastPlayed);
          const gone = who.filter((p) =>
            (playerAt.get(p) ?? []).some(
              (x) => x.team !== r.team && x.day > r.lastPlayed && x.day < m.day,
            ),
          );
          if (who.length && gone.length >= Math.min(coreOf(g), Math.ceil(who.length / 2))) {
            c.moved++;
            stale.push(`${gone.length} of ${who.length} gone`);
          }
          if (stale.length && rule === "new" && c.examples.length < 12)
            c.examples.push(
              `${iso(m.day * DAY)} #${i + 1} ${names.get(r.team) ?? r.team} (last ${iso(r.lastPlayed * DAY)}; ${stale.join(", ")})`,
            );
        });
      }
      const pc = (x: number) => `${x} (${((100 * x) / Math.max(1, c.places)).toFixed(1)}%)`;
      print(
        `| ${GAME_NAME[g]} | ${label} | ${c.months} | ${c.places} | ${pc(c.idle90)} | ${pc(c.idlePast)} | ${pc(c.never)} | ${pc(c.moved)} | ${c.topIdle} |`,
      );
      if (c.examples.length) notes.push(`${GAME_NAME[g]}: ${c.examples.join("; ")}`);
    }
  }
  print("\nLeft after the new rules (first 12 each):\n");
  for (const n of notes) print(`- ${n}`);
  writeFileSync(join(DATA, "logs", "table-audit.md"), lines.join("\n"));
}

if (import.meta.main) {
  const [cmd] = process.argv.slice(2);
  if (cmd === "successors") successors();
  else if (cmd === "audit") audit();
  else console.error("usage: table.ts successors|audit");
}
