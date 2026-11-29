import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";
const c = new ConvexHttpClient("https://gallant-raccoon-896.convex.cloud");
for (const text of process.argv.slice(2)) {
  const r = await c.query(anyApi.world.search, { text });
  for (const t of r.tournaments.filter((t) => t.discipline === "chess")) {
    const ids = t.stages.flatMap((s) => s.rounds.flatMap((r) => r.matchIds)).slice(0, 3);
    const ms = ids.length ? await c.query(anyApi.world.detail, { ids }) : [];
    console.log(
      t.id,
      t.tier,
      t.name,
      t.end,
      ms
        .map(
          (m) =>
            `${m.id}:${m.status}:${m.games.map((g) => g.status[0] + (g.moves?.length ?? "-") + (g.ref ? "r" : "")).join(",")}`,
        )
        .join(" "),
    );
  }
}
