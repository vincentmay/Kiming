// A reconciliation check, as a prototype: for every chess event in a store dump, asks Lichess
// for the organiser's own standings (`/broadcast/{id}/players`, and for team events
// `/broadcast/{id}/teams/standings`) and compares them with what the store's matches add up to.
//
//   node scripts/research/chess-check.mjs <world.json>
//
// One request at a time, three seconds apart; on 429 it waits a full minute, as Lichess asks.
// These addresses send no CORS header, so in Bearing they would be read by the backend.

import { readFileSync } from "node:fs";

const world = JSON.parse(readFileSync(process.argv[2], "utf8"));
const UA = { "user-agent": "research-client/1.0" };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  for (;;) {
    await wait(3000);
    const res = await fetch(url, { headers: UA });
    if (res.status === 429) {
      console.log("  429, waiting 60 s");
      await wait(60_000);
      continue;
    }
    if (!res.ok) return { status: res.status };
    return { status: res.status, body: await res.json() };
  }
}

// What the store's finished games give each player, counted the way the app counts them:
// the game's own points where a round says so, else one for a win and a half for a draw.
function storedScores(tournamentId) {
  const score = new Map();
  const add = (id, n) => score.set(id, (score.get(id) ?? 0) + n);
  for (const m of world.matches) {
    if (m.tournamentId !== tournamentId) continue;
    for (const g of m.games) {
      if (g.status !== "finished" || g.winner === undefined) continue;
      m.sides.forEach((s, i) => {
        if (!s.competitorId) return;
        const n = g.points ? g.points[i] : g.winner === "draw" ? 0.5 : g.winner === i ? 1 : 0;
        add(s.competitorId, n);
      });
    }
  }
  return score;
}

const totals = { events: 0, players: 0, scoreDiff: 0, orderDiff: 0, missing: 0, teamEvents: 0 };
const rows = [];
for (const t of world.tournaments.filter((t) => t.discipline === "chess")) {
  const id = t.id.replace(/^lichess-/, "");
  const res = await get(`https://lichess.org/broadcast/${id}/players`);
  if (!res.body) {
    rows.push(`${t.name}: HTTP ${res.status}`);
    continue;
  }
  const official = res.body.filter((p) => p.fideId);
  const stored = storedScores(t.id);
  totals.events++;
  let diff = 0;
  let missing = 0;
  const examples = [];
  for (const p of official) {
    const mine = stored.get(`fide-${p.fideId}`);
    if (mine === undefined) {
      if ((p.played ?? 0) > 0) missing++;
      continue;
    }
    if (Math.abs(mine - (p.score ?? 0)) > 1e-9) {
      diff++;
      if (examples.length < 2) examples.push(`${p.name} official ${p.score} stored ${mine}`);
    }
  }
  // Order: where the store has the same scores, does its order (by score, ties shared) agree with
  // the organiser's rank? Count players whose official rank lies outside their shared band.
  let orderDiff = 0;
  const ranked = official.filter((p) => p.rank && stored.has(`fide-${p.fideId}`));
  const byStored = [...ranked].sort(
    (a, b) => stored.get(`fide-${b.fideId}`) - stored.get(`fide-${a.fideId}`),
  );
  byStored.forEach((p) => {
    const s = stored.get(`fide-${p.fideId}`);
    const first = byStored.findIndex((q) => stored.get(`fide-${q.fideId}`) === s) + 1;
    const last =
      byStored.length -
      [...byStored].reverse().findIndex((q) => stored.get(`fide-${q.fideId}`) === s);
    if (p.rank < first || p.rank > last) orderDiff++;
  });
  const tied = new Set(byStored.map((p) => stored.get(`fide-${p.fideId}`))).size < byStored.length;
  const teams = res.body.some((p) => p.team);
  let teamNote = "";
  if (teams) {
    totals.teamEvents++;
    const ts = await get(`https://lichess.org/broadcast/${id}/teams/standings`);
    if (ts.body)
      teamNote = `; team table: ${ts.body.length} teams, leader ${ts.body[0]?.name} ${ts.body[0]?.mp} MP / ${ts.body[0]?.gp} GP`;
  }
  totals.players += official.length;
  totals.scoreDiff += diff;
  totals.orderDiff += orderDiff;
  totals.missing += missing;
  rows.push(
    `${t.name}: ${official.length} players; score differs ${diff}; played but absent from store ${missing}; rank outside stored band ${orderDiff}${tied ? " (ties in store, organiser breaks them)" : ""}${teamNote}${examples.length ? `\n    e.g. ${examples.join("; ")}` : ""}`,
  );
  console.log(rows.at(-1));
}
console.log(`\nTotals: ${JSON.stringify(totals)}`);
