import type { Atlas, Competitor, Match } from "@bearing/domain";
import type { Rated } from "@bearing/domain/rating";
import { CLUB_ORGS } from "@bearing/domain/seasons";
import { FIRST, useTopRatings } from "~/data/ratings";
import { lineupOf } from "~/view/lineup";
import { type Org, orgById, orgSide, teamsOf } from "~/view/orgs";
import { positionOf } from "~/view/position";
import { sideOf, type SideView } from "~/view/side";
import { finishedOf, groundOf, type Kind, type PeopleOf, type Subject, teamOf } from "./subject";

// ---------------------------------------------------------------------------------------------
// Choosing a side

export interface Option {
  id: string;
  kind: Kind;
  name: string;
  line: string;
  side: SideView;
  /** The heading it is offered under, before anything is typed. */
  group?: string;
}

/**
 * One to choose. Where every row is of one game (`within`), the game is not said on each: a
 * team says its place by Kiming's rating, else where it is from; a player their name and team.
 */
export function optionOf(atlas: Atlas, c: Competitor, within?: boolean, place?: number): Option {
  const d = atlas.discipline(c.discipline);
  if (c.kind === "team") {
    const where = place ? `#${place} by Kiming rating` : within ? c.region : "";
    const line = within ? where : [d.name, where].filter(Boolean).join(", ");
    return { id: c.id, kind: "team", name: c.name, line, side: sideOf(atlas, c.id) };
  }
  const team = teamOf(atlas, c.id);
  const what =
    team?.name ??
    (c.rating ? `${c.title ?? ""} ${c.rating.system} ${c.rating.value}`.trim() : c.title);
  return {
    id: c.id,
    kind: "player",
    name: c.handle,
    line: [c.name, what, within ? undefined : team ? undefined : d.name].filter(Boolean).join(", "),
    side: sideOf(atlas, c.id),
  };
}

export function orgOption(atlas: Atlas, org: Org): Option {
  const teams = teamsOf(atlas, org);
  const games = [...new Set(teams.map((t) => atlas.discipline(t.discipline).short))];
  return {
    id: org.id,
    kind: "organization",
    name: org.name,
    line: games.length ? games.join(", ") : "Organisation",
    side: orgSide(atlas, org, teams),
  };
}

/**
 * The first places of Kiming's ratings, to offer: the chosen team's game, or with nothing chosen
 * the three games with most to compare. Always three asks, so the hooks stay in order; a game
 * Kiming does not rate asks nothing.
 */
export function useTop(offer: boolean, a: string | undefined, A: Subject | undefined): Rated[] {
  const rated = A?.game && A.game !== "chess" && A.game !== "trackmania" ? A.game : undefined;
  const first = useTopRatings(!offer ? "" : (rated ?? (a ? "" : "cs2")), FIRST);
  const second = useTopRatings(offer && !a ? "lol" : "", FIRST);
  const third = useTopRatings(offer && !a ? "rocket-league" : "", FIRST);
  return [...(first ?? []), ...(second ?? []), ...(third ?? [])].filter((r) => !r.kept);
}

const FOLLOWED = "You follow";

const TOP = "Top by Kiming rating";

/**
 * Who to offer before anything is typed. With nothing chosen: what the viewer follows, then the
 * first places of Kiming's ratings. For a team: whom it met lately, then its game's first
 * places. For a player: those in the same position in the teams faced lately.
 */
export function suggestionsFor(
  atlas: Atlas,
  A: Subject | undefined,
  c: Competitor | undefined,
  top: Rated[],
  people: PeopleOf,
): Option[] {
  const out = new Map<string, Option>();
  const places = new Map(top.map((r) => [r.team, r.rank]));
  const add = (id: string | null | undefined, group: string, cap = 8) => {
    if (!id || id === A?.id || out.has(id)) return;
    if ([...out.values()].filter((o) => o.group === group).length >= cap) return;
    const found = atlas.competitor(id);
    if (found && (!c || (found.kind === c.kind && found.discipline === c.discipline)))
      out.set(id, { ...optionOf(atlas, found, !!c, places.get(id)), group });
  };
  if (!A || !c) {
    for (const f of atlas.world.follows) {
      if (f.kind === "team" || f.kind === "player") add(f.id, FOLLOWED, 5);
      const org = f.kind === "organization" ? orgById(atlas, f.id) : undefined;
      if (org && !out.has(org.id) && out.size < 5)
        out.set(org.id, { ...orgOption(atlas, org), group: FOLLOWED });
    }
    // The first two of each game Kiming rates, a game at a time.
    const games = [...new Set(top.map((r) => r.game))];
    for (const g of games)
      for (const r of top.filter((x) => x.game === g && x.rank).slice(0, 3)) add(r.team, TOP, 99);
    return [...out.values()];
  }
  const recent = finishedOf(atlas, groundOf(atlas, c));
  if (c.kind === "team") {
    for (const m of recent) for (const s of m.sides) add(s.competitorId, "Met lately", 4);
    for (const r of top) if (r.rank) add(r.team, TOP, 6);
  } else if (c.discipline === "chess") {
    for (const m of recent) for (const s of m.sides) add(s.competitorId, "Met lately", 4);
    const ranking = atlas.world.rankings.find((r) => r.discipline === c.discipline);
    for (const e of ranking?.entries.slice(0, 10) ?? []) add(e.competitorId, ranking!.title, 6);
  } else if (c.discipline === "trackmania") {
    // Whoever drove in the same races lately, the best placed first.
    const field = (m: Match) => {
      const order = m.ranking ?? [];
      return [...order.map((i) => m.sides[i]), ...m.sides.filter((_, i) => !order.includes(i))];
    };
    for (const m of recent) for (const s of field(m)) add(s?.competitorId, "Raced lately");
    const ranking = atlas.world.rankings.find((r) => r.discipline === c.discipline);
    for (const e of ranking?.entries.slice(0, 10) ?? []) add(e.competitorId, ranking!.title, 6);
  } else {
    // A player of a team game: those in the same position in the teams faced lately.
    const pos = positionOf(
      atlas.world.stints.find((s) => s.playerId === c.id && !s.to)?.role ?? c.role,
    );
    const teams = groundOf(atlas, c).slice(1);
    for (const m of recent)
      for (const s of m.sides) {
        if (!s.competitorId || teams.includes(s.competitorId)) continue;
        for (const r of atlas.roster(s.competitorId))
          if (!pos || positionOf(r.stint.role) === pos) add(r.player.id, "Faced lately");
      }
    if (pos)
      for (const t of top)
        for (const r of lineupOf(atlas.roster(t.team), atlas.matchesFor(t.team)).playing)
          if (t.rank && positionOf(r.stint.role) === pos)
            add(r.player.id, "Same position in the top teams", 6);
    // Their own team-mates last: a comparison within one team.
    // Those who take the field: a team's list also keeps guests of a show match.
    for (const t of teams)
      for (const r of lineupOf(people(t), atlas.matchesFor(t)).playing)
        add(r.player.id, "Team-mates", 5);
  }
  return [...out.values()];
}

/**
 * Organisations to offer: those the viewer follows, then those with teams Kiming has, the ones
 * that play the first's games before the rest, the ones in most games first. One without a team
 * here would be a comparison with nothing in it.
 */
export function orgSuggestions(atlas: Atlas, A: Org | undefined): Option[] {
  const seen = new Set<string>();
  const mine = new Set(A ? teamsOf(atlas, A).map((t) => t.discipline) : []);
  const followed = new Set(
    atlas.world.follows.filter((f) => f.kind === "organization").map((f) => f.id),
  );
  const rows: { o: Option; follows: boolean; shared: number; teams: number }[] = [];
  for (const o of [...atlas.world.organizations, ...CLUB_ORGS]) {
    if (o.id === A?.id || seen.has(o.id)) continue;
    seen.add(o.id);
    const teams = teamsOf(atlas, o);
    if (!teams.length) continue;
    rows.push({
      o: orgOption(atlas, o),
      follows: followed.has(o.id),
      shared: teams.filter((t) => mine.has(t.discipline)).length,
      teams: teams.length,
    });
  }
  return rows
    .sort(
      (x, y) => Number(y.follows) - Number(x.follows) || y.shared - x.shared || y.teams - x.teams,
    )
    .slice(0, 8)
    .map((r) => r.o);
}

/** How well a name answers what was typed: 0 best, 3 not at all. */
export function score(words: string, typed: string): number {
  if (words.startsWith(typed)) return 0;
  if (words.includes(` ${typed}`)) return 1;
  if (words.includes(typed)) return 2;
  return 3;
}
