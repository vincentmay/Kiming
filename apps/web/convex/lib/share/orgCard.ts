import type { Competitor, Organization, Team } from "@bearing/domain";
import { clubKey } from "@bearing/domain/seasons";
import { markOf } from "./face";
import { Reader } from "./reader";
import type { ShareCard, ShareFact } from "./types";
import { hex, listed } from "./words";

/** The words the store's search is asked for an organisation's teams: its name, plainly. */
function searchWords(name: string): string {
  return name
    .replace(/\b(team|esports?|e-sports|gaming|club|estar|clan|gg)\b/gi, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * An organisation and its teams, found as the app finds them (`orgs.ts`): a known one by its id
 * or its plain name, or one made of the teams that play under the name. A team that points to
 * an organisation counts first; the others belong to it by the name they play under.
 */
async function orgOf(
  r: Reader,
  id: string,
): Promise<{
  name: string;
  colors?: Organization["colors"];
  image?: string;
  teams: Team[];
  signed: number;
} | null> {
  const key = clubKey(id);
  const known = (await r.organizations()).find(
    (o) => o.id === id || (key && (clubKey(o.name) === key || clubKey(o.id) === key)),
  );
  const ownId = known?.id ?? id;
  const pointed = await r.ctx.db
    .query("competitors")
    .withIndex("by_doc_orgId", (q) => q.eq("doc.orgId", ownId))
    .take(40);
  const words = searchWords(known?.name ?? id);
  const found = words
    ? await r.ctx.db
        .query("competitors")
        .withSearchIndex("search_doc_name", (q) => q.search("doc.name", words))
        .take(40)
    : [];
  const keys = new Set([clubKey(known?.name ?? ""), key].filter(Boolean));
  const teams = new Map<string, Team>();
  for (const row of [...pointed, ...found]) {
    const c = row.doc as Competitor;
    if (c.kind !== "team") continue;
    if (c.orgId ? c.orgId === ownId : keys.has(clubKey(c.name))) teams.set(c.id, c);
  }
  const signed = pointed.filter((row) => (row.doc as Competitor).kind === "player").length;
  const list = [...teams.values()];
  const name =
    known?.name ??
    list
      .filter((t) => !t.orgId)
      .map((t) => t.name)
      .sort((x, y) => y.length - x.length)[0];
  if (!name || (!list.length && !signed && !known)) return null;
  return {
    name,
    colors: known?.colors,
    image: known?.image ?? known?.imageDark,
    teams: list,
    signed,
  };
}

export async function orgCard(r: Reader, id: string): Promise<ShareCard | null> {
  const org = await orgOf(r, id);
  if (!org) return null;
  const order = (await r.disciplines()).map((d) => d.id as string);
  const teams = [...org.teams].sort(
    (x, y) =>
      order.indexOf(x.discipline) - order.indexOf(y.discipline) || x.name.localeCompare(y.name),
  );
  // One team a game: the first, which is the main one more often than not.
  const byGame = new Map<string, Team>();
  for (const t of teams) if (!byGame.has(t.discipline)) byGame.set(t.discipline, t);
  // The mark: the club's own, else its best-drawn team's, as the app draws the club.
  const flagship = [...teams].sort(
    (x, y) =>
      (y.image ? 2 : 0) + (y.imageDark ? 1 : 0) - ((x.image ? 2 : 0) + (x.imageDark ? 1 : 0)),
  )[0];
  const facts: ShareFact[] = [];
  const games: string[] = [];
  const ranked: string[] = [];
  for (const [game, team] of byGame) {
    const d = await r.discipline(game);
    const rank = (await r.rating(team.id))?.rank;
    games.push(d?.name ?? game);
    if (rank) ranked.push(`#${rank} in ${d?.short ?? game}`);
    facts.push({
      value: d?.short ?? game,
      label: rank ? `#${rank} Kiming rating` : (d?.name ?? game),
      image: markOf(team),
    });
  }
  if (org.signed && !byGame.has("chess")) {
    games.push("Chess");
    facts.push({
      value: "Chess",
      label: `${org.signed} ${org.signed === 1 ? "player" : "players"}`,
    });
  }
  const short = org.name
    .replace(/^Team /, "")
    .split(/[\s.]+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 3)
    .toUpperCase();
  return {
    kind: "org",
    title: `${org.name} · Club`,
    description: `${org.name}${games.length ? ` plays ${listed(games)}` : ""}${ranked.length ? ` (${ranked.join(", ")} in Kiming's rating)` : ""}.`,
    alt: `${org.name}${games.length ? `: ${listed(games)}` : ""}`,
    eyebrow: games.length > 1 ? `Club · ${games.length} games` : "Club",
    hero: {
      name: org.name,
      short,
      image: org.image ?? (flagship ? markOf(flagship) : undefined),
      color: hex(org.colors?.primary) ?? hex(flagship?.colors?.primary),
    },
    name: org.name,
    facts: facts.slice(0, 4),
  };
}
