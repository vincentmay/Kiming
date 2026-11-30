/**
 * Would start.gg's Rocket League results make Kiming's forecasts better or worse?
 * (docs/research/RATINGS.md §15)
 *
 *   node scripts/research/ratings/startgg.ts proxy   # what can be measured today
 *   node scripts/research/ratings/startgg.ts real    # once start.gg's rows are in `results`
 *
 * Both walk forward day by day as `run.ts` does (§3.2), with the chosen model (§7: half-life
 * 120 days, team 1 / player 2, tier middles), and score two models on the very same series:
 * one fed only the base results, one fed the base results and the added ones. Only series of
 * the base are scored, so the comparison is paired; the 95% interval is the block bootstrap over
 * weeks of `metrics.ts`.
 *
 * - `proxy`: start.gg's history cannot be read without the deployment's token, so this asks the
 *   nearest question Kiming's own data can answer. PandaScore's Rocket League results of tiers C
 *   and D (open regions, nations cups, minor cups) stand in for start.gg's. The base is tiers S
 *   to B; the added rows come in three forms: as PandaScore has them (teams known, line-ups
 *   known), with teams known but no line-ups (as a start.gg set matched to a PandaScore team is
 *   stored), and with every team unknown (as a start.gg-only team is stored, by its own key).
 * - `real`: the base is every PandaScore result; the added rows are those keyed `sgg-`.
 *
 *   node scripts/research/ratings/startgg.ts match   # the matching rule, on PandaScore's line-ups
 *
 * - `match`: how `teamOfEntrant` would treat entrants whose truth is known. Every Rocket League
 *   line-up PandaScore lists becomes an entrant (the team's name, its players' handles) and is
 *   matched against the teams of its days as `startgg.rosters` builds them. Then the same players
 *   under another team's name, and the team's name with one of its players and two strangers:
 *   both must find nothing. Needs `rl-competitors.json` beside the copies: every team and player
 *   the line-ups name, as `world:archive` gives them (`{ id: { kind, name, short, handle } }`).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA, DAY, type Res, loadResults } from "./data.ts";
import { type Scored, intervalOf, pairedDiff, summarize } from "./metrics.ts";
import { lineupAt } from "./roster.ts";
import { STRENGTH_MODEL, Strengths } from "../../../packages/domain/src/predict/strength.ts";
import {
  type RosterTeam,
  type SggEntrant,
  teamOfEntrant,
} from "../../../packages/domain/src/sources/startgg.ts";

const dayOf = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);
const BURN = dayOf("2025-06-01");
const TEST = dayOf("2026-03-01");

/** A result, and whether its sides' line-ups may be looked up. */
interface Fed extends Res {
  scored: boolean;
  lineups: boolean;
}

interface Row extends Scored {
  key: string;
  day: number;
}

/** Forecast every scored series from BURN on, feeding the model every result before its day. */
function walk(results: readonly Fed[]): Row[] {
  const model = new Strengths(STRENGTH_MODEL);
  const rows: Row[] = [];
  const sides = (r: Fed) =>
    r.lineups ? ([lineupAt(r.a, r.day), lineupAt(r.b, r.day)] as const) : undefined;
  let i = 0;
  while (i < results.length) {
    const day = results[i]!.day;
    let j = i;
    while (j < results.length && results[j]!.day === day) j++;
    const today = results.slice(i, j);
    if (day >= BURN) {
      model.fit(day * DAY);
      for (const r of today) {
        if (!r.scored || r.winner === undefined) continue;
        const f = model.forecast(r.a, r.b, {
          bestOf: r.bestOf,
          now: day * DAY,
          tier: r.tier,
          lineups: sides(r),
        });
        const p = f.draw ? f.win / (f.win + f.loss) : f.win;
        rows.push({
          key: r.key,
          day,
          week: Math.floor((day + 3) / 7),
          p,
          y: r.winner === 0 ? 1 : 0,
        });
      }
    }
    for (const r of today)
      model.add({
        at: r.at,
        teams: [r.a, r.b],
        score: r.score,
        winner: r.winner,
        tier: r.tier,
        lineups: sides(r),
      });
    i = j;
  }
  return rows;
}

const fmt = (x: number) => x.toFixed(4);
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

function compare(label: string, base: Row[], other: Row[]) {
  const byKey = new Map(other.map((r) => [r.key, r]));
  const a = base.filter((r) => byKey.has(r.key));
  const b = a.map((r) => byKey.get(r.key)!);
  for (const [window, keep] of [
    ["tuning", (r: Row) => r.day < TEST],
    ["test", (r: Row) => r.day >= TEST],
    ["both", () => true],
  ] as const) {
    const idx = a.map((r, i) => (keep(r) ? i : -1)).filter((i) => i >= 0);
    const x = idx.map((i) => a[i]!);
    const y = idx.map((i) => b[i]!);
    if (!x.length) continue;
    const sx = summarize(x);
    const sy = summarize(y);
    const d = pairedDiff(x, y);
    const brier =
      y.reduce((s, r, k) => s + (r.p - r.y) ** 2 - (x[k]!.p - x[k]!.y) ** 2, 0) / y.length;
    const ci = intervalOf(y);
    console.log(
      `| ${label} | ${window} | ${sx.n} | ${fmt(sx.logLoss)} | ${fmt(sy.logLoss)} [${fmt(ci.lo)}, ${fmt(ci.hi)}] | ${fmt(d.mean)} [${fmt(d.lo)}, ${fmt(d.hi)}] | ${fmt(sx.brier)} → ${fmt(sy.brier)} (${brier >= 0 ? "+" : ""}${fmt(brier)}) | ${pct(sx.accuracy)} → ${pct(sy.accuracy)} |`,
    );
  }
}

const header = () => {
  console.log(
    "| Added | Window | Series | Log-loss without | Log-loss with [95% CI] | Δ [95% CI] | Brier without → with (Δ) | Accuracy |",
  );
  console.log("|---|---|---:|---:|---:|---:|---:|---:|");
};

const all = loadResults().filter((r) => r.game === "rocket-league");
const step = process.argv[2] ?? "proxy";

if (step === "proxy") {
  const low = (r: Res) => r.tier === "c" || r.tier === "d";
  const base: Fed[] = all
    .filter((r) => !low(r))
    .map((r) => ({ ...r, scored: true, lineups: true }));
  const added = all.filter(low);
  console.log(
    `Rocket League: ${base.length} series of tiers S to B, ${added.length} of tiers C and D; ${new Set(added.flatMap((r) => [r.a, r.b])).size} teams in the added ones, ${new Set(added.flatMap((r) => [r.a, r.b]).filter((t) => base.some((b) => b.a === t || b.b === t))).size} of them also in the base.\n`,
  );
  const sorted = (list: Fed[]) =>
    [...list].sort((x, y) => x.at - y.at || x.key.localeCompare(y.key));
  const without = walk(base);
  header();
  compare(
    "C and D as PandaScore has them",
    without,
    walk(sorted([...base, ...added.map((r) => ({ ...r, scored: false, lineups: true }))])),
  );
  compare(
    "C and D, teams known, no line-ups",
    without,
    walk(sorted([...base, ...added.map((r) => ({ ...r, scored: false, lineups: false }))])),
  );
  compare(
    "C and D, every team unknown",
    without,
    walk(
      sorted([
        ...base,
        ...added.map((r) => ({
          ...r,
          a: `unknown:${r.a}`,
          b: `unknown:${r.b}`,
          scored: false,
          lineups: false,
        })),
      ]),
    ),
  );
} else if (step === "real") {
  const isSgg = (r: Res) => r.key.startsWith("sgg-");
  const base: Fed[] = all
    .filter((r) => !isSgg(r))
    .map((r) => ({ ...r, scored: true, lineups: true }));
  const added = all.filter(isSgg);
  console.log(
    `Rocket League: ${base.length} series from PandaScore, ${added.length} from start.gg.\n`,
  );
  if (!added.length) throw new Error("No start.gg rows (keys `sgg-`) in results.jsonl yet.");
  const sorted = [...base, ...added.map((r) => ({ ...r, scored: false, lineups: false }))].sort(
    (x, y) => x.at - y.at || x.key.localeCompare(y.key),
  );
  header();
  compare("start.gg's sets", walk(base), walk(sorted));
} else if (step === "match") {
  const people = JSON.parse(readFileSync(join(DATA, "rl-competitors.json"), "utf8")) as Record<
    string,
    { kind: string; name?: string; short?: string; handle?: string }
  >;
  const spans = readFileSync(join(DATA, "lineups.jsonl"), "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map(
      (l) =>
        JSON.parse(l) as {
          team: string;
          game: string;
          played?: { from: string; to: string; who: string[] }[];
        },
    )
    .filter((r) => r.game === "rocket-league")
    .flatMap((r) =>
      (r.played ?? []).map((p) => ({
        team: r.team,
        from: dayOf(p.from),
        to: dayOf(p.to),
        who: p.who,
      })),
    );
  /** The teams of some days with their players' handles, as `startgg.rosters` builds them. */
  const rostersOf = (from: number, to: number): RosterTeam[] => {
    const handles = new Map<string, Set<string>>();
    for (const s of spans) {
      if (s.to < from - 180 || s.from > to) continue;
      const set = handles.get(s.team) ?? new Set();
      for (const p of s.who) if (people[p]?.handle) set.add(people[p]!.handle!);
      handles.set(s.team, set);
    }
    return [...handles].flatMap(([id, set]) =>
      people[id]
        ? [{ id, name: people[id]!.name ?? "", short: people[id]!.short ?? "", handles: [...set] }]
        : [],
    );
  };
  const entrant = (name: string, who: string[]): SggEntrant => ({
    id: 0,
    name,
    participants: who.map((p) => ({ gamerTag: people[p]?.handle ?? p, player: { id: p } })),
  });
  const tally = { right: 0, none: 0, wrong: 0, renamedWrong: 0, strangersWrong: 0, n: 0 };
  const wrong: string[] = [];
  const missed: string[] = [];
  const teams = [...new Set(spans.map((s) => s.team))];
  spans.forEach((s, i) => {
    const name = people[s.team]?.name;
    if (!name || s.who.length < 3) return;
    tally.n++;
    const candidates = rostersOf(s.from, s.to);
    const found = teamOfEntrant(entrant(name, s.who), candidates);
    if (!found) {
      tally.none++;
      const named = candidates.filter((c) => c.name === name).map((c) => c.id);
      missed.push(`${name} (${s.team}): teams of that name ${named.join(", ")}`);
    } else if (found.id === s.team) tally.right++;
    else {
      tally.wrong++;
      wrong.push(`${name} (${s.team}) as ${found.name} (${found.id})`);
    }
    // The same players under another team's name: a roster that moved.
    const other = teams[(i * 7919) % teams.length]!;
    const renamed = teamOfEntrant(entrant(people[other]?.name ?? "", s.who), candidates);
    if (other !== s.team && renamed && renamed.id !== other) tally.renamedWrong++;
    if (other !== s.team && renamed?.id === other) {
      const theirs = candidates.find((c) => c.id === other)!;
      const shared = theirs.handles.filter((h) => s.who.some((p) => people[p]?.handle === h));
      if (shared.length < 2) tally.renamedWrong++;
    }
    // The team's name with one of its players and two strangers: a namesake.
    const strangers = [s.who[0]!, "stranger-1", "stranger-2"];
    if (teamOfEntrant(entrant(name, strangers), candidates)) tally.strangersWrong++;
  });
  console.log(tally);
  for (const w of wrong) console.log(`  wrong: ${w}`);
  for (const m of missed) console.log(`  none: ${m}`);
} else throw new Error(`Unknown step ${step}`);
