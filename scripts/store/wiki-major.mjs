// A second-source check, as a prototype: reads a Counter-Strike Major's Wikipedia article
// (its `{{Esports match}}` templates carry every map's name and score) and lays it beside the
// store's matches of the same event. Reports which matches both have, whether the winners
// agree, and what Wikipedia adds (map names, map scores) that the store lacks.
//
//   node scripts/research/wiki-major.mjs <world.json> "<Wikipedia title>" "<store event name>"
//
// One request to the Wikipedia API. Article text is CC BY-SA 4.0; the facts are not anyone's.

import { readFileSync } from "node:fs";

const [dumpPath, title, eventName] = process.argv.slice(2);
const world = JSON.parse(readFileSync(dumpPath, "utf8"));
const url = `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(title)}&prop=wikitext|revid&format=json&formatversion=2`;
const res = await fetch(url, {
  headers: { "user-agent": "research-client/1.0 (non-commercial research)" },
});
const { parse } = await res.json();

// Team names as Wikipedia writes them: "[[Heroic (esports)|HEROIC]]" -> "HEROIC".
const plain = (s) =>
  (s ?? "")
    .split("{{")[0]
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\[\[/g, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
// The same team is written differently by each source. A real system keeps a table of each
// source's ids against its own; this prototype gets by with a few rules and aliases.
const ALIAS = { ninjasinpyjamas: "nip", natusvincere: "navi" };
const key = (s) => {
  const k = plain(s)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/^team/, "")
    .replace(/(esports|gaming|team)$/, "");
  return ALIAS[k] ?? k;
};

const wikiMatches = parse.wikitext
  .split(/\{\{\s*Esports match/i)
  .slice(1)
  .map((block) => {
    const field = (name) =>
      new RegExp(`\\|\\s*${name}\\s*=\\s*([^|\\n}]*)`).exec(block)?.[1]?.trim();
    const maps = [];
    for (let i = 1; i <= 5; i++) {
      const map = field(`map${i}`);
      if (!map) continue;
      maps.push({
        map,
        score: [Number(field(`map${i}team1score`)), Number(field(`map${i}team2score`))],
      });
    }
    return {
      teams: [plain(field("team1")), plain(field("team2"))],
      score: [Number(field("team1score")), Number(field("team2score"))],
      maps,
    };
  })
  .filter((m) => m.teams[0] && m.teams[1]);

const event = world.tournaments.find((t) => t.name === eventName);
if (!event) throw new Error(`no event named ${eventName} in the dump`);
const names = new Map(world.competitors.map((c) => [c.id, c.name]));
const stored = world.matches.filter((m) => m.tournamentId === event.id && m.status === "finished");

// Names differ between sources ("HEROIC" and "Heroic", "BetBoom Team" and "BETBOOM"); a key
// that is one name's prefix of the other's is taken as the same team.
const same = (a, b) =>
  a === b || (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a)));
let both = 0;
let pending = 0;
let agree = 0;
let mapsAdded = 0;
const disagreements = [];
const unmatched = [];
for (const m of stored) {
  const sides = m.sides.map((s) => key(names.get(s.competitorId) ?? ""));
  const w = wikiMatches.find(
    (x) =>
      (same(key(x.teams[0]), sides[0]) && same(key(x.teams[1]), sides[1])) ||
      (same(key(x.teams[0]), sides[1]) && same(key(x.teams[1]), sides[0])),
  );
  if (!w) {
    unmatched.push(m.sides.map((s) => names.get(s.competitorId)).join(" vs "));
    continue;
  }
  both++;
  // A template whose scores are not filled in yet says nothing about the result.
  if (!(w.score[0] + w.score[1] > 0)) {
    pending++;
    continue;
  }
  const flipped = !same(key(w.teams[0]), sides[0]);
  const wikiWinner = w.score[0] > w.score[1] ? 0 : w.score[1] > w.score[0] ? 1 : -1;
  const storeWins = [0, 1].map((i) => m.games.filter((g) => g.winner === i).length);
  const storeWinner = storeWins[0] > storeWins[1] ? 0 : storeWins[1] > storeWins[0] ? 1 : -1;
  if ((flipped ? 1 - wikiWinner : wikiWinner) === storeWinner) agree++;
  else
    disagreements.push(
      `${w.teams.join(" vs ")}: Wikipedia ${w.score.join("-")}, store ${storeWins.join("-")}`,
    );
  mapsAdded += w.maps.filter((x) => Number.isFinite(x.score[0])).length;
}

console.log(
  `Wikipedia "${parse.title}" revision ${parse.revid}: ${wikiMatches.length} matches with both teams named`,
);
console.log(`Store "${event.name}": ${stored.length} finished matches`);
console.log(
  `In both: ${both}; not yet filled in on Wikipedia: ${pending}; winners agree: ${agree} of ${both - pending}; maps with name and score Wikipedia adds: ${mapsAdded}`,
);
for (const d of disagreements) console.log(`  disagree: ${d}`);
for (const u of unmatched) console.log(`  only in the store: ${u}`);
