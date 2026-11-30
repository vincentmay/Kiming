// Picks the test fixtures: the 3k-game player, its most frequent opponent, a game, and positions.
// Usage: node pick-fixtures.mjs <workDir>
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
const work = process.argv[2];
const players = JSON.parse(fs.readFileSync(path.join(work, "players.json"), "utf8"));
const P = players.reduce((a, p) => (p.n > a.n && p.name.startsWith("Kasparov") ? p : a), { n: 0 });
const opp = new Map();
const mine = [];
for await (const l of readline.createInterface({ input: fs.createReadStream(path.join(work, "sides.ndjson")) })) {
  const s = JSON.parse(l);
  s.d = s.d ?? "";
  if (s.p !== P.pid) continue;
  mine.push(s);
  if (s.o !== P.pid) opp.set(s.o, (opp.get(s.o) || 0) + 1);
}
const [o, on] = [...opp].sort((a, b) => b[1] - a[1])[0];
const years = {};
for (const s of mine) years[s.d.slice(0, 4)] = (years[s.d.slice(0, 4)] || 0) + 1;
const game = mine.find((s) => s.d.startsWith("2024"));
const fx = {
  player: { pid: P.pid, name: P.name, games: mine.length },
  opponent: { pid: o, name: players[o].name, games: on },
  years,
  game: game.g,
  // positions: after 1.e4 c5 2.Nf3 d6 (warm, very common), a mid-game Najdorf line (warm, rarer), and
  // a position from deep inside the chosen game (most likely cold)
  positions: [
    { name: "Sicilian after 2...d6", san: "e4 c5 Nf3 d6" },
    { name: "Najdorf 6.Bg5 e6 7.f4", san: "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6 f4" },
    { name: "deep in the test game", fromGame: game.g, ply: 40 },
  ],
};
{
  const zlib = await import("node:zlib");
  const gh = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(work, "A", "gh", `${game.g >> 10}.json.gz`))));
  const hdr = gh.g.find((r) => r[0] === game.g);
  const round = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(work, "A", "r", `${hdr[8]}.json.gz`))));
  const mv = round.g.find((r) => r[0] === game.g)[4].split(" ");
  fx.positionsSan = fx.positions.map((p) => p.san ?? mv.slice(0, p.ply).join(" "));
}
fs.writeFileSync(path.join(work, "fixtures.json"), JSON.stringify(fx, null, 1));
console.log(JSON.stringify(fx, null, 1));
