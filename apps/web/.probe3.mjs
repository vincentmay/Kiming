import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";
const c = new ConvexHttpClient("https://gallant-raccoon-896.convex.cloud");
const [m] = await c.query(anyApi.world.detail, { ids: [process.argv[2]] });
const { sides, games, ranking, ...rest } = m;
console.log(JSON.stringify(rest));
console.log("ranking", JSON.stringify(ranking));
for (const g of games) {
  const { lines, ...gg } = g;
  console.log(JSON.stringify(gg).slice(0, 3000));
  console.log("lines", lines?.length, JSON.stringify(lines?.slice(0, 3)));
}
console.log(
  sides
    .slice(0, 8)
    .map((s) => s.competitorId)
    .join(" "),
);
