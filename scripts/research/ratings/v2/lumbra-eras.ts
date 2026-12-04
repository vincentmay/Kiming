/**
 * RATINGS-V2.md §8.4: can Lumbra's over-the-board games (CC BY-NC 4.0) carry an all-time chess
 * rating? What ties one era to the next is people who played in both. Per decade: games with a
 * result, players, games with both Elo ratings, the share of players also playing the next
 * decade, and the share of games inside the largest connected group of players.
 *
 *   node scripts/research/ratings/v2/lumbra-eras.ts
 *
 * Reads `~/kiming-history-data/archive/canonical/lumbra/<edition>/*.ndjson.gz` (scripts/history).
 * Players are told apart by FIDE id where the game has one, else by the name as written: a
 * proxy (the served build settles identities more carefully, `lumbra-identity.ts`).
 */
import { readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

const ROOT = process.env.KIMING_HISTORY_DATA ?? join(homedir(), "kiming-history-data");
const base = join(ROOT, "archive/canonical/lumbra");
const edition = readdirSync(base)
  .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
  .sort()
  .at(-1)!;
const dir = join(base, edition);

interface Dec {
  games: number;
  elo: number;
  players: Set<string>;
  edges: [string, string][];
}
const decs = new Map<number, Dec>();
const idOf = (p: { name?: string; fide?: number }) =>
  p.fide ? `f${p.fide}` : `n${(p.name ?? "").toLowerCase().trim()}`;

for (const f of readdirSync(dir)
  .filter((x) => x.endsWith(".ndjson.gz"))
  .sort()) {
  const text = gunzipSync(readFileSync(join(dir, f))).toString("utf8");
  for (const line of text.split("\n")) {
    if (!line) continue;
    const g = JSON.parse(line);
    if (!["1-0", "0-1", "1/2-1/2"].includes(g.result)) continue;
    const y = Number.parseInt(String(g.date ?? "").slice(0, 4), 10);
    if (!Number.isFinite(y) || y < 1800 || y > 2026) continue;
    const wn = g.white?.name ?? "";
    const bn = g.black?.name ?? "";
    if (!wn || !bn || wn === "?" || bn === "?") continue;
    const d = Math.floor(y / 10) * 10;
    let dec = decs.get(d);
    if (!dec) {
      dec = { games: 0, elo: 0, players: new Set(), edges: [] };
      decs.set(d, dec);
    }
    const w = idOf(g.white);
    const b = idOf(g.black);
    dec.games++;
    if (g.white.elo && g.black.elo) dec.elo++;
    dec.players.add(w);
    dec.players.add(b);
    // A sample of edges is enough for the largest group (every game up to 400k per decade).
    if (dec.edges.length < 400_000) dec.edges.push([w, b]);
  }
  process.stderr.write(`\r${f}   `);
}

function giantShare(edges: [string, string][]) {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = x;
    while (parent.get(c) !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  for (const [a, b] of edges) {
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  }
  const size = new Map<string, number>();
  for (const [a] of edges) size.set(find(a), (size.get(find(a)) ?? 0) + 1);
  return Math.max(...size.values()) / edges.length;
}

console.log(`\nLumbra edition ${edition}.\n`);
console.log(
  "| Decade | Games with a result | Players | Games with both Elo | Players also in the next decade | Games in the largest connected group |",
);
console.log("|---|--:|--:|--:|--:|--:|");
const keys = [...decs.keys()].sort((a, b) => a - b);
for (const d of keys) {
  const x = decs.get(d)!;
  const next = decs.get(d + 10);
  const carry = next
    ? [...x.players].filter((p) => next.players.has(p)).length / x.players.size
    : NaN;
  console.log(
    `| ${d}s | ${x.games} | ${x.players.size} | ${((100 * x.elo) / x.games).toFixed(0)}% | ${Number.isFinite(carry) ? `${(100 * carry).toFixed(0)}%` : "–"} | ${(100 * giantShare(x.edges)).toFixed(0)}% |`,
  );
}
