import { faceOf } from "./face";
import { Reader } from "./reader";
import type { ShareCard, SharePlace } from "./types";
import { said, span } from "./words";

/** A group of Kiming's rating by its name: "Tier A", or a league's own ("LCK"). */
async function groupName(r: Reader, key: string): Promise<string> {
  const tier = /^tier:(\w)$/.exec(key)?.[1];
  return tier ? `Tier ${tier.toUpperCase()}` : ((await r.league(key)) ?? "League");
}

/** `lol`, `lol~kiming`, `cs2~official`, `lol~ps-league-293`, `cs2~tier:a`. */
export function rankingIds(id: string): {
  game: string;
  by?: "kiming" | "official";
  league?: string;
} {
  const [game = "", rest] = id.split("~");
  if (rest === "kiming" || rest === "official") return { game, by: rest };
  if (rest && /^(tier:[a-e]|ps-league-\d+)$/.test(rest)) return { game, league: rest };
  return { game };
}

export async function rankingCard(r: Reader, id: string): Promise<ShareCard | null> {
  const { game, by, league } = rankingIds(id);
  const d = await r.discipline(game);
  if (!d) return null;
  const theirs = await r.ranking(game);
  // The page opens on the ranking somebody else keeps, where there is one, unless it is asked
  // for Kiming's own or for one group of it (`ranking.tsx`).
  const own = league || by === "kiming" || !theirs;
  let places: { id: string; name: string; rank: number; value: string }[] = [];
  let name = "";
  let about = "";
  let asOf: string | undefined;
  let group: string | undefined;
  if (own) {
    const rows = league
      ? await r.ctx.db
          .query("ratings")
          .withIndex("by_game_and_league_and_rank", (q) =>
            q.eq("game", d.id).eq("league", league).gte("rank", 1),
          )
          .take(3)
      : await r.ctx.db
          .query("ratings")
          .withIndex("by_game_and_rank", (q) => q.eq("game", d.id).gte("rank", 1))
          .take(3);
    places = rows.map((x, i) => ({
      id: x.team,
      name: x.name,
      rank: x.rank ?? i + 1,
      value: `Rating ${x.rating}`,
    }));
    name = "Kiming rating";
    group = league ? await groupName(r, league) : undefined;
    about = "Kiming's own estimate from every map played";
  } else if (theirs) {
    places = theirs.entries.slice(0, 3).map((e, i) => ({
      id: e.competitorId,
      name: e.name ?? "",
      rank: e.rank ?? i + 1,
      value: `${e.points.toLocaleString("en")} points`,
    }));
    name = theirs.title.replace(/\s*·?\s*\d{4}-\d{2}-\d{2}$/, "");
    const dated = /(\d{4}-\d{2}-\d{2})$/.exec(theirs.title)?.[1];
    asOf = dated ? span(dated, dated) : undefined;
    about = asOf ? `As of ${asOf}` : "";
  }
  if (!places.length) return null;
  const podium: SharePlace[] = [];
  for (const p of places) {
    const c = p.id ? await r.competitor(p.id) : undefined;
    const face = c ? faceOf(c) : { name: p.name, short: p.name.slice(0, 2).toUpperCase() };
    podium.push({ rank: p.rank, face: { ...face, name: c ? face.name : p.name }, value: p.value });
  }
  const top = podium.map((p) => `${p.rank}. ${p.face.name}`).join(", ");
  return {
    kind: "ranking",
    title: `${name} · ${d.name}`,
    description: `${said(d.name, group, name)}${asOf ? `, as of ${asOf}` : ""}: ${top}.`,
    alt: `${[name, group, d.name].filter(Boolean).join(", ")}: ${top}`,
    eyebrow: said(d.name, group),
    name,
    sub: about || undefined,
    podium,
  };
}
