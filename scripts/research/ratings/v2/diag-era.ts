// Diagnostic (round 2, §7.5): why are CS2's elite teams of 2018 missing from the era tables?
import { DAY, lineupAt, ofGame } from "./common.ts";
import { Strengths } from "./strength-x.ts";
const res = ofGame("cs2");
const day = Math.floor(Date.UTC(2018, 11, 31) / DAY);
const m = new Strengths({ halfLife: 180, twoSided: true });
const names = new Map<string, string>();
let n = 0;
for (const r of res) {
  names.set(r.a, r.names[0]);
  names.set(r.b, r.names[1]);
  if (r.day > day + 730) break;
  n++;
  m.add({
    at: r.at,
    teams: [r.a, r.b],
    score: r.score,
    winner: r.winner,
    tier: r.tier,
    lineups: [lineupAt(r.a, r.day), lineupAt(r.b, r.day)],
  });
}
m.fit(day * DAY);
const all = m.strengths().sort((a, b) => b.rating - a.rating);
console.log(n, "series fed");
for (const s of all.slice(0, 25))
  console.log(names.get(s.team), Math.round(s.rating), Math.round(s.deviation));
for (const want of ["Astralis", "Team Liquid", "Natus Vincere", "FaZe Clan"]) {
  const s = all.find((x) => names.get(x.team) === want);
  console.log(want, s && Math.round(s.rating), s && Math.round(s.deviation), s && all.indexOf(s));
}
