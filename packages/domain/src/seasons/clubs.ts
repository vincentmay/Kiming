import type { Atlas } from "../derive.ts";
import type { DisciplineId } from "../model.ts";
import { CLUB_ORGS, orgOfPlayer } from "./chess-clubs.ts";
import type { SeasonRead } from "./read.ts";

/**
 * A championship of clubs across games, counted from the places Kiming has: each club's best
 * place in each game's event, worth the points the rules give it. It is only ever part of the
 * real table, since most of the games are games Kiming does not follow; the screens say so and
 * link to the organiser's own standings.
 */

export interface ClubResult {
  /** The step of the game's event. */
  step: string;
  game: DisciplineId;
  /** The team that played for the club. */
  team: string;
  place: number;
  /** The last place of the band, where several share it. */
  to: number;
  points: number;
}

export interface ClubLine {
  /** The organisation's id, or the club's name made plain where Kiming has no organisation. */
  key: string;
  name: string;
  points: number;
  results: ClubResult[];
  /** The club's place in the organiser's final order, where it is published and readable. */
  final?: { rank: number; prize: number };
}

/** A club's name without the words clubs put around it: "Team Falcons" and "Falcons" are one. */
export function clubKey(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\b(team|esports?|e-sports|gaming|club|estar|clan|gg)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

/** A known organisation by the name a team plays under: "Natus Vincere" is NAVI's. */
function orgByName(name: string): string | undefined {
  const key = clubKey(name);
  return CLUB_ORGS.find((o) => clubKey(o.name) === key || o.id === key)?.id;
}

/** The clubs' table, from the places of every game's event the season has. */
export function clubTable(read: SeasonRead, atlas: Atlas): ClubLine[] {
  const rules = read.season.clubs;
  if (!rules) return [];
  const lines = new Map<string, ClubLine>();
  for (const step of read.steps) {
    const game = step.rule.game ?? (read.season.game === "multi" ? undefined : read.season.game);
    if (!game || !step.rule.leads.some((lead) => lead.label === "Club points")) continue;
    const best = new Map<string, ClubResult & { name: string }>();
    for (const [id, band] of step.places) {
      const who = atlas.competitor(id);
      if (!who) continue;
      // A team counts for its organisation; a chess player for the club that signed them.
      const orgId =
        who.kind === "team" ? (who.orgId ?? orgByName(who.name)) : orgOfPlayer(who, step.start);
      if (who.kind === "player" && !orgId) continue;
      const org = orgId
        ? (atlas.world.organizations.find((o) => o.id === orgId) ??
          CLUB_ORGS.find((o) => o.id === orgId))
        : undefined;
      const key = orgId ?? clubKey(who.kind === "team" ? who.name : who.handle);
      // A band of places without tiebreaks is worth its first place to each in it.
      const points = rules.points[band.from - 1] ?? 0;
      if (!points) continue;
      const had = best.get(key);
      if (had && had.points >= points) continue;
      best.set(key, {
        step: step.ref,
        game,
        team: id,
        place: band.from,
        to: band.to,
        points,
        name: org?.name ?? (who.kind === "team" ? who.name : orgId!),
      });
    }
    for (const [key, { name, ...result }] of best) {
      const line = lines.get(key) ?? { key, name, points: 0, results: [] };
      line.points += result.points;
      line.results.push(result);
      lines.set(key, line);
    }
  }
  const finals = new Map((rules.final ?? []).map((f) => [clubKey(f.club), f]));
  return [...lines.values()]
    .map((line) => {
      const found = finals.get(line.key) ?? finals.get(clubKey(line.name));
      return found ? { ...line, final: { rank: found.rank, prize: found.prize } } : line;
    })
    .sort((x, y) => y.points - x.points || x.name.localeCompare(y.name));
}
