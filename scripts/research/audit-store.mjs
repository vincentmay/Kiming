// Reads a dump of Bearing's store (the shape `world.json` has) and reports how complete and how
// current it is: per game, what share of matches carry each kind of detail, which matches look
// stale, which rounds have holes. Read-only, no network.
//
//   node scripts/research/audit-store.mjs <path/to/world.json> [<now as ISO>]
//
// `now` defaults to the file's modification time, which is when the dump was taken.

import { readFileSync, statSync } from "node:fs";

const path = process.argv[2];
if (!path) {
  console.error("usage: node scripts/research/audit-store.mjs <world.json> [now]");
  process.exit(1);
}
const world = JSON.parse(readFileSync(path, "utf8"));
const now = new Date(process.argv[3] ?? statSync(path).mtime).getTime();
const hours = (iso) => (now - new Date(iso).getTime()) / 3_600_000;
const pct = (a, b) => (b === 0 ? "-" : `${Math.round((100 * a) / b)}%`);

const tournaments = new Map(world.tournaments.map((t) => [t.id, t]));
const competitors = new Map(world.competitors.map((c) => [c.id, c]));
const matches = new Map(world.matches.map((m) => [m.id, m]));
const gameOf = (m) => tournaments.get(m.tournamentId)?.discipline ?? "?";

console.log(`Store dump: ${path}`);
console.log(`Taken at: ${new Date(now).toISOString()}`);
console.log(
  `Totals: ${world.tournaments.length} events, ${world.matches.length} matches, ${world.competitors.length} competitors, ${world.stints.length} stints\n`,
);

// --- Per game: detail coverage of finished matches -------------------------------------------
const games = [...new Set(world.tournaments.map((t) => t.discipline))].sort((a, b) =>
  a.localeCompare(b),
);
for (const g of games) {
  const ms = world.matches.filter((m) => gameOf(m) === g);
  const fin = ms.filter((m) => m.status === "finished");
  const finGames = fin.flatMap((m) => m.games);
  const named = finGames.filter((x) => !/^(Map|Game|Board) \d+$/.test(x.label));
  const scored = finGames.filter((x) => Array.isArray(x.scores) && x.scores.length > 0);
  const rounds = finGames.filter((x) => x.rounds?.length);
  const lines = finGames.filter((x) => x.lines?.length);
  const drafts = finGames.filter((x) => x.draft);
  const events = finGames.filter((x) => x.events?.length);
  const noWinner = fin.filter(
    (m) => m.games.length === 0 || m.games.every((x) => x.winner === undefined),
  );
  const evs = world.tournaments.filter((t) => t.discipline === g);
  console.log(`## ${g}: ${evs.length} events, ${ms.length} matches (${fin.length} finished)`);
  console.log(
    `  finished games/maps: ${finGames.length}; named (map/track): ${pct(named.length, finGames.length)}; with a score: ${pct(scored.length, finGames.length)}; rounds: ${pct(rounds.length, finGames.length)}; player lines: ${pct(lines.length, finGames.length)}; drafts: ${pct(drafts.length, finGames.length)}; timed events: ${pct(events.length, finGames.length)}`,
  );
  console.log(`  finished matches with no game winners at all: ${noWinner.length}`);
  const prize = evs.filter((t) => t.prize).length;
  const placed = evs.filter((t) => t.placements?.length).length;
  const prizeByPlace = evs.filter((t) => t.placements?.some((p) => p.prize !== undefined)).length;
  const leads = evs.filter((t) => t.placements?.some((p) => p.leadsTo)).length;
  const org = evs.filter((t) => t.organizer).length;
  const loc = evs.filter((t) => t.location).length;
  console.log(
    `  events with: prize pool ${prize}/${evs.length}, placements ${placed}, prize by place ${prizeByPlace}, "leads to" ${leads}, organiser ${org}, location ${loc}`,
  );
  const fmts = {};
  for (const t of evs) for (const s of t.stages) fmts[s.format] = (fmts[s.format] ?? 0) + 1;
  console.log(`  stage formats as stored: ${JSON.stringify(fmts)}`);
}

// --- Staleness --------------------------------------------------------------------------------
console.log(`\n## Matches that look stale`);
const late = world.matches.filter((m) => m.status === "scheduled" && hours(m.scheduledAt) > 6);
const stuck = world.matches.filter((m) => m.status === "live" && hours(m.scheduledAt) > 12);
const byGame = (list) => {
  const o = {};
  for (const m of list) o[gameOf(m)] = (o[gameOf(m)] ?? 0) + 1;
  return JSON.stringify(o);
};
console.log(`  still "scheduled" more than 6 h after their time: ${late.length} ${byGame(late)}`);
for (const m of late.slice(0, 8)) {
  const t = tournaments.get(m.tournamentId);
  const names = m.sides.map((s) => competitors.get(s.competitorId)?.name ?? s.placeholder ?? "TBD");
  console.log(`    ${m.scheduledAt}  ${t?.name}  ${names.join(" vs ")}  (${m.id})`);
}
console.log(`  still "live" more than 12 h after their time: ${stuck.length} ${byGame(stuck)}`);
for (const m of stuck.slice(0, 8)) {
  const t = tournaments.get(m.tournamentId);
  console.log(`    ${m.scheduledAt}  ${t?.name}  (${m.id})`);
}

// Events whose stored end lies in the past while matches are still open.
const openPast = world.tournaments.filter(
  (t) =>
    hours(t.end + "T23:59:59Z") > 24 &&
    world.matches.some((m) => m.tournamentId === t.id && m.status !== "finished"),
);
console.log(`  events ended more than a day ago with open matches: ${openPast.length}`);
for (const t of openPast.slice(0, 8)) console.log(`    ${t.end}  ${t.discipline}  ${t.name}`);

// When was each event last checked?
const ages = world.tournaments.map((t) => ({ t, h: hours(t.provenance.checkedAt) }));
const ongoing = ages.filter(
  ({ t }) => hours(t.start + "T00:00:00Z") >= 0 && hours(t.end + "T23:59:59Z") <= 0,
);
console.log(`\n## Events under way (${ongoing.length}) and when the store last checked them`);
for (const { t, h } of ongoing.sort((a, b) => b.h - a.h))
  console.log(`  ${h.toFixed(1).padStart(6)} h ago  ${t.discipline.padEnd(13)} ${t.name}`);

// --- Holes ------------------------------------------------------------------------------------
console.log(`\n## Holes`);
let missingIds = 0;
let emptyRounds = 0;
const holed = new Set();
for (const t of world.tournaments)
  for (const s of t.stages)
    for (const r of s.rounds) {
      if (r.matchIds.length === 0) {
        emptyRounds++;
        holed.add(t.name);
      }
      for (const id of r.matchIds)
        if (!matches.has(id)) {
          missingIds++;
          holed.add(t.name);
        }
    }
console.log(`  round entries pointing at matches the store does not have: ${missingIds}`);
console.log(`  rounds with no matches: ${emptyRounds}`);
for (const n of [...holed].slice(0, 10)) console.log(`    ${n}`);
const unknownSides = world.matches.filter((m) =>
  m.sides.some((s) => s.competitorId && !competitors.has(s.competitorId)),
).length;
console.log(`  matches naming a competitor the store does not have: ${unknownSides}`);

// --- Rosters ----------------------------------------------------------------------------------
console.log(`\n## Rosters`);
const teams = world.competitors.filter((c) => c.kind === "team");
for (const g of games) {
  const ts = teams.filter((c) => c.discipline === g);
  if (!ts.length) continue;
  const st = world.stints.filter((s) => competitors.get(s.teamId)?.discipline === g);
  const dated = st.filter((s) => s.from).length;
  const ended = st.filter((s) => s.to).length;
  const withRoster = new Set(st.map((s) => s.teamId)).size;
  console.log(
    `  ${g}: ${ts.length} teams, ${withRoster} with a roster; ${st.length} stints, ${pct(dated, st.length)} with a start date, ${ended} with an end (former players)`,
  );
}
const withHistory = teams.filter((c) => Array.isArray(c.history) && c.history.length).length;
console.log(`  teams with stored series history: ${withHistory}`);
