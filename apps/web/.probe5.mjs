import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";
const c = new ConvexHttpClient("https://gallant-raccoon-896.convex.cloud");
const [name, stageId] = process.argv.slice(2);
const r = await c.query(anyApi.world.search, { text: name });
const t = r.tournaments.find((t) => t.stages.some((s) => s.id === stageId));
const s = t.stages.find((s) => s.id === stageId);
const ids = s.rounds.flatMap((r) => r.matchIds);
const ms = await c.query(anyApi.world.detail, { ids });
const by = new Map(ms.map((m) => [m.id, m]));
for (const r of s.rounds)
  for (const id of r.matchIds) {
    const m = by.get(id);
    console.log(
      r.name.padEnd(32),
      id,
      m?.scheduledAt,
      m?.status,
      JSON.stringify(m?.next ?? null),
      m?.sides.map((x) => x.competitorId).join(" v "),
    );
  }
