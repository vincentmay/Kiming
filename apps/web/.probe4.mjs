import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";
const c = new ConvexHttpClient("https://gallant-raccoon-896.convex.cloud");
const r = await c.query(anyApi.world.search, { text: process.argv[2] });
for (const t of r.tournaments) {
  console.log("==", t.id, t.name, t.tier, t.start, t.series ?? "");
  for (const s of t.stages)
    console.log(
      "   ",
      s.id,
      s.format,
      s.name,
      "|",
      s.rounds.map((r) => `${r.name}(${r.matchIds.length})`).join(", "),
    );
}
