import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";
const c = new ConvexHttpClient("https://gallant-raccoon-896.convex.cloud");
const ids = process.argv.slice(2);
const ms = await c.query(anyApi.world.detail, { ids });
for (const m of ms)
  console.log(
    JSON.stringify(
      {
        ...m,
        games: m.games.map((g) => ({
          ...g,
          moves: g.moves?.length,
          evals: g.evals?.length,
          clocks: g.clocks?.length,
        })),
      },
      null,
      1,
    ).slice(0, 3000),
  );
