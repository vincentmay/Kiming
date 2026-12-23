// Asks the store, read-only, for the whole of every finished team-game match in a dump
// (`world:detail`, in batches) and reports what share of games carry each kind of detail.
// The dump from `world:settled` leaves the inside of games out, so this is the way to see it.
//
//   node scripts/research/audit-detail.mjs <world.json> <file with VITE_CONVEX_URL=...>

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const { ConvexHttpClient } = require("convex/browser");

const [dumpPath, envPath] = process.argv.slice(2);
const world = JSON.parse(readFileSync(dumpPath, "utf8"));
const url = /^VITE_CONVEX_URL=(.+)$/m.exec(readFileSync(envPath, "utf8"))?.[1]?.trim();
const client = new ConvexHttpClient(url);

const game = new Map(world.tournaments.map((t) => [t.id, t.discipline]));
const pct = (a, b) => (b === 0 ? "-" : `${Math.round((100 * a) / b)}%`);

for (const g of ["cs2", "lol", "rocket-league"]) {
  const ids = world.matches
    .filter((m) => game.get(m.tournamentId) === g && m.status === "finished")
    .map((m) => m.id);
  const whole = [];
  for (let i = 0; i < ids.length; i += 100)
    whole.push(...(await client.query("world:detail", { ids: ids.slice(i, i + 100) })));
  const games = whole.flatMap((m) => m.games.filter((x) => x.status === "finished"));
  const has = (f) => games.filter(f).length;
  console.log(
    `${g}: ${whole.length} finished matches, ${games.length} games; named ${pct(
      has((x) => !/^(Map|Game) \d+$/.test(x.label)),
      games.length,
    )}, score ${pct(
      has((x) => x.scores?.length),
      games.length,
    )}, rounds ${pct(
      has((x) => x.rounds?.length),
      games.length,
    )}, player lines ${pct(
      has((x) => x.lines?.length),
      games.length,
    )}, draft ${pct(
      has((x) => x.draft),
      games.length,
    )}, objectives ${pct(
      has((x) => x.objectives),
      games.length,
    )}, timed events ${pct(
      has((x) => x.events?.length),
      games.length,
    )}, gold lead ${pct(
      has((x) => x.lead?.length),
      games.length,
    )}, length ${pct(
      has((x) => x.clock),
      games.length,
    )}`,
  );
  if (g === "lol") {
    const byEvent = {};
    for (const m of whole) {
      const t = world.tournaments.find((t) => t.id === m.tournamentId)?.name;
      const e = (byEvent[t] ??= { games: 0, lines: 0, draft: 0 });
      for (const x of m.games) {
        e.games++;
        if (x.lines?.length) e.lines++;
        if (x.draft) e.draft++;
      }
    }
    for (const [t, e] of Object.entries(byEvent))
      console.log(
        `  ${t}: ${e.games} games, lines ${pct(e.lines, e.games)}, draft ${pct(e.draft, e.games)}`,
      );
  }
}
