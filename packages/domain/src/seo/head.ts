import { formatPoints, seriesScore } from "../derive.ts";
import type { Competitor, Discipline, Match, Player, Team, Tournament } from "../model.ts";
import { cleanPath, partsOf } from "./address.ts";
import { money, placeOf, span, utc } from "./html.ts";
import { BRAND, type Head } from "./site.ts";

const branded = (title: string) => `${title} · ${BRAND}`;

/** A head with its spaces put right: a source's name may come with two in a row. */
function tidy(head: Head): Head {
  const clean = (text: string) => text.replace(/\s+/g, " ").trim();
  return { ...head, title: clean(head.title), description: clean(head.description) };
}

/** The games Kiming follows, as a sentence names them. */
const GAMES =
  "Counter-Strike 2, League of Legends, Valorant, Dota 2, Rainbow Six Siege, Rocket League, Trackmania and chess";

/** The pages that are the same whatever the store holds. */
export const STATIC_HEADS: Record<string, Head> = {
  "/": {
    title: `${BRAND} · Esports and chess: schedule, live scores and rankings`,
    description: `Live scores, schedules, brackets, results and rankings for ${GAMES}. Every match in your own time, in one place.`,
  },
  "/schedule": {
    title: branded("Esports and chess schedule: upcoming matches and events"),
    description: `What is played today and in the coming weeks in ${GAMES}: every match and event with its time in your time zone.`,
  },
  "/rankings": {
    title: branded("Esports and chess rankings"),
    description: `Team and player rankings for ${GAMES}: the official standings and Kiming's own ratings, side by side.`,
  },
  "/compare": {
    title: branded("Compare teams"),
    description: "Two teams side by side: ratings, form, head-to-head record and chances to win.",
    noindex: true,
  },
  "/watch": {
    title: branded("Multi-view: every live game at once"),
    description: `Every board of a chess round and every live match of ${GAMES}, side by side and live.`,
    noindex: true,
  },
  "/search": {
    title: branded("Search"),
    description: "Find a team, a player or an event.",
    noindex: true,
  },
  "/following": {
    title: branded("Following"),
    description: "The teams, players and events you follow.",
    noindex: true,
  },
  "/following/add": {
    title: branded("Follow"),
    description: "Pick the teams, players and events to follow.",
    noindex: true,
  },
  "/settings": { title: branded("Settings"), description: "Your settings.", noindex: true },
  "/sign-in": { title: branded("Sign in"), description: "Sign in to Kiming.", noindex: true },
  "/privacy": {
    title: branded("Privacy policy"),
    description: "What Kiming keeps about you, where, why and for how long, and your rights.",
  },
  "/imprint": { title: branded("Imprint"), description: "Who runs Kiming, and how to reach them." },
};

/** What `headOf` asks about the things a page names. The app's atlas answers; so does the store. */
export interface SeoLookup {
  discipline(id: string): Discipline | undefined;
  competitor(id: string): Competitor | undefined;
  tournament(id: string): Tournament | undefined;
  match(id: string): Match | undefined;
  organization(id: string): { name: string } | undefined;
  season?(id: string): { name: string } | undefined;
}

/** A team's or a player's name as a heading writes it. */
export function nameOfCompetitor(c: Competitor): string {
  if (c.kind === "team") return c.name;
  // A chess player is known by their name, a player of an esport by their handle.
  return c.discipline === "chess" ? (c.name ?? c.handle) : c.handle;
}

export const noun = (d: Discipline | undefined) => (d?.competitor === "player" ? "player" : "team");

const game = (d: Discipline | undefined) => d?.short ?? d?.name ?? "";

export function teamHead(team: Team, d: Discipline | undefined): Head {
  const g = game(d);
  return tidy({
    title: branded(`${team.name} – ${g} team: matches, results and roster`.replace("–  ", "– ")),
    description:
      `${team.name}${team.region ? ` (${team.region})` : ""}: upcoming ${d?.name ?? ""} matches, latest results, the current line-up, roster history, rating and events.`.replace(
        /\s+/g,
        " ",
      ),
  });
}

export function playerHead(player: Player, d: Discipline | undefined, team?: string): Head {
  const name = nameOfCompetitor(player);
  if (player.discipline === "chess") {
    const rating = player.rating ? `, ${player.rating.system} ${player.rating.value}` : "";
    return tidy({
      title: branded(`${name} – chess player: rating, games and results`),
      description: `${[player.title, name].filter(Boolean).join(" ")}${rating}: live and recent games move by move, tournaments, results and head-to-head records.`,
    });
  }
  const real = player.name && player.name !== player.handle ? ` (${player.name})` : "";
  return tidy({
    title: branded(`${name} – ${game(d)} player: team, matches and career`),
    description:
      `${name}${real}${team ? `, ${player.role ? `${player.role} for ` : "plays for "}${team}` : ""}: upcoming ${d?.name ?? ""} matches, results, teams played for and career.`.replace(
        /\s+/g,
        " ",
      ),
  });
}

export function eventHead(t: Tournament, d: Discipline | undefined): Head {
  const bracket = t.stages.some((s) => s.format === "single-elim" || s.format === "double-elim");
  const where = placeOf(t);
  return tidy({
    title: branded(
      `${t.name} – ${game(d)}: schedule, ${bracket ? "bracket" : "standings"} and results`,
    ),
    description: `${t.name} (${d?.name ?? ""}), ${span(t.start, t.end)}${where ? `, ${where}` : ""}: every stage, match and result${
      t.participantIds.length ? `, ${t.participantIds.length} ${noun(d)}s` : ""
    }${t.prize ? `, ${money(t.prize)} prize pool` : ""}.`,
  });
}

/** A match's two names where both are known. */
function versus(match: Match, look: SeoLookup): [string, string] | null {
  if (match.sides.length !== 2) return null;
  const names = match.sides.map((s) => {
    const c = s.competitorId ? look.competitor(s.competitorId) : undefined;
    return c ? nameOfCompetitor(c).replace(/^Team /, "") : undefined;
  });
  return names[0] && names[1] ? [names[0], names[1]] : null;
}

/** "Quarterfinals" or "Group A · Round 3": where in its event a match is played. */
export function placeInEvent(match: Match, event: Tournament): string {
  const stage = event.stages.find((s) => s.id === match.stageId);
  const round = stage?.rounds.find((r) => r.id === match.roundId);
  return [stage?.name, round?.name && round.name !== stage?.name ? round.name : undefined]
    .filter(Boolean)
    .join(" · ");
}

/**
 * A match's head. The title names who plays and where, never the score: the app shows it in the
 * browser's tab, where a viewer who keeps results back would read it.
 */
export function matchHead(match: Match, event: Tournament, look: SeoLookup): Head {
  const d = look.discipline(event.discipline);
  const names = versus(match, look);
  const where = placeInEvent(match, event);
  const title = names
    ? `${names[0]} vs ${names[1]} – ${event.name} (${game(d)})`
    : `${event.name}${where ? `: ${where}` : ""} (${game(d)})`;
  const who = names ? `${names[0]} vs ${names[1]}` : where || "Match";
  const best = match.bestOf > 1 ? `, best of ${match.bestOf}` : "";
  let lead: string;
  // A result the viewer keeps back is not said here either.
  if (match.status === "finished" && names && !match.withdrawn && !match.veiled) {
    const s = seriesScore(match);
    lead = `Result: ${names[0]} ${formatPoints(s[0] ?? 0)}–${formatPoints(s[1] ?? 0)} ${names[1]}`;
  } else if (match.status === "live") lead = `Live now: ${who}${best}`;
  else lead = `${who}, ${utc(match.scheduledAt)}${best}`;
  return tidy({
    title: branded(title),
    description: `${lead}. ${[d?.name, event.name, where].filter(Boolean).join(" · ")}: score, ${
      d?.unit.many ?? "games"
    }, ${d?.competitor === "player" ? "" : "line-ups, "}head-to-head and where to watch.`,
    // A pairing nobody is in yet says nothing a search could look for.
    noindex: !names || match.withdrawn ? true : undefined,
  });
}

export function rankingHead(d: Discipline): Head {
  const who = noun(d);
  return tidy({
    title: branded(`${d.name} ${who} rankings${d.short !== d.name ? ` (${d.short})` : ""}`),
    description: `The best ${d.name} ${who}s right now: the official ranking and Kiming's own rating, updated daily, with every ${who}'s matches and results.`,
  });
}

export function orgHead(org: { name: string }): Head {
  return tidy({
    title: branded(`${org.name} – esports organisation: teams and players`),
    description: `${org.name} across every game: its teams, players, matches and results.`,
  });
}

export function seasonHead(season: { name: string }): Head {
  return tidy({
    title: branded(`${season.name}: format, events and qualification`),
    description: `${season.name}: how the season works, its events in order, the standings, and what each place leads to.`,
  });
}

/**
 * The head of the page at `path`. Null where the page names something `look` does not have
 * (not loaded yet, or not there at all): the caller keeps what it had.
 */
export function headOf(path: string, look: SeoLookup): Head | null {
  const clean = cleanPath(path);
  const fixed = STATIC_HEADS[clean];
  if (fixed) return fixed;
  const { kind, id } = partsOf(clean);
  if (kind === "team" || kind === "player") {
    const c = look.competitor(id);
    if (!c) return null;
    const d = look.discipline(c.discipline);
    return c.kind === "team" ? teamHead(c, d) : playerHead(c, d);
  }
  if (kind === "tournament") {
    const t = look.tournament(id);
    return t ? eventHead(t, look.discipline(t.discipline)) : null;
  }
  if (kind === "match") {
    const m = look.match(id);
    const t = m ? look.tournament(m.tournamentId) : undefined;
    return m && t ? matchHead(m, t, look) : null;
  }
  if (kind === "ranking") {
    const d = look.discipline(id);
    return d ? rankingHead(d) : null;
  }
  if (kind === "org") {
    const org = look.organization(id);
    return org ? orgHead(org) : null;
  }
  if (kind === "season") {
    const season = look.season?.(id);
    return season ? seasonHead(season) : null;
  }
  return null;
}
