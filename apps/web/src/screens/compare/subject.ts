import type { Atlas, Competitor, DisciplineId, Match } from "@bearing/domain";
import type { FidePlayer } from "~/data/fide";
import { fideSide } from "~/view/fide-side";
import type { Person } from "~/view/lineup";
import { memberOf, sideOf, type SideView } from "~/view/side";

/** What the second may be, given the first. */
export type Mode =
  | { kind: "any" }
  | { kind: "team" | "player"; game: DisciplineId }
  | { kind: "organization" };

const TITLE: Record<string, string> = {
  GM: "Grandmaster",
  WGM: "Woman Grandmaster",
  IM: "International Master",
  WIM: "Woman International Master",
  FM: "FIDE Master",
  WFM: "Woman FIDE Master",
  CM: "Candidate Master",
};

// ---------------------------------------------------------------------------------------------
// What is compared

export type Kind = "team" | "player" | "organization";

/** One of the two, as the card draws it. */
export interface Subject {
  id: string;
  kind: Kind;
  game?: DisciplineId;
  name: string;
  /** Under the name: the game, or the team a player plays for. */
  line?: string;
  side: SideView;
  to?: { kind: Kind; id: string };
}

export const year = () => String(new Date().getFullYear());

/**
 * The two colours the page draws the sides in. Where they are too alike to tell apart (two red
 * teams), the second is drawn in ink.
 */
export function colours(a: SideView | undefined, b: SideView | undefined): [string, string] {
  const ca = a?.color ?? "var(--ink)";
  const cb = b?.color ?? "var(--ink)";
  const rgb = (c: string) => {
    const m = /^#([0-9a-f]{6})$/i.exec(c.trim());
    if (!m) return undefined;
    const n = parseInt(m[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
  };
  const x = rgb(ca);
  const y = rgb(cb);
  const near = x && y ? Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 110 : ca === cb;
  return [ca, near ? (ca === "var(--ink)" ? "var(--ink3)" : "var(--ink)") : cb];
}

// ---------------------------------------------------------------------------------------------
// Teams and players

/** A competitor and the teams whose matches carry their games: a player's are their teams'. */
export function groundOf(atlas: Atlas, c: Competitor | undefined): string[] {
  if (!c) return [];
  if (c.kind === "team") return [c.id];
  const teams = atlas.world.stints.filter((s) => s.playerId === c.id).map((s) => s.teamId);
  return [c.id, ...new Set(teams)];
}

/** Finished matches of these, the latest first, each once. */
export function finishedOf(atlas: Atlas, ids: string[]): Match[] {
  const seen = new Map<string, Match>();
  for (const id of ids)
    for (const m of atlas.matchesFor(id)) if (m.status === "finished") seen.set(m.id, m);
  return [...seen.values()].sort((x, y) => y.scheduledAt.localeCompare(x.scheduledAt));
}

/** Who is in a team now. */
export type PeopleOf = (team: string) => Person[];

/** The team a player plays for now. */
export const teamOf = (atlas: Atlas, id: string) =>
  atlas.team(atlas.world.stints.find((s) => s.playerId === id && !s.to)?.teamId ?? "");

/**
 * The matches a player's figures are counted over: their team's, as on their own page, the one
 * being played with them, so that the page and Compare say the same number.
 */
export function linesOf(atlas: Atlas, c: Competitor | undefined): Match[] {
  if (!c) return [];
  const team = c.kind === "player" ? teamOf(atlas, c.id) : undefined;
  return atlas.matchesFor(team?.id ?? c.id).filter((m) => !m.veiled);
}

/** Two players of one team, in words: whose team-mates, and over how many maps Kiming has. */
export function matesOf(atlas: Atlas, a: string, b: string): string | undefined {
  const team = teamOf(atlas, a);
  if (!team || teamOf(atlas, b)?.id !== team.id) return undefined;
  let together = 0;
  for (const m of atlas.matchesFor(team.id)) {
    if (m.veiled) continue;
    for (const g of m.games) {
      const la = g.lines?.find((l) => l.playerId === a);
      const lb = g.lines?.find((l) => l.playerId === b);
      if (la && lb && la.side === lb.side) together++;
    }
  }
  const unit = atlas.discipline(team.discipline).unit;
  const word = (together === 1 ? unit.one : unit.many).toLowerCase();
  return together
    ? `Team-mates at ${team.name}, ${together} ${word} together`
    : `Team-mates at ${team.name}`;
}

/** A chess player's title in words, as the line under the name. */
const titled = (title: string | undefined, game: string) =>
  title ? (TITLE[title] ?? `${game}, ${title}`) : game;

export function subjectOf(atlas: Atlas, id: string, fide: FidePlayer | null): Subject | undefined {
  const c = atlas.competitor(id);
  if (!c) {
    if (!fide) return undefined;
    return {
      id,
      kind: "player",
      game: "chess",
      name: fide.name,
      line: titled(fide.title, "Chess"),
      // By the family name in the rows, as a player of Kiming's events is.
      side: { ...fideSide(id, fide.name, fide), label: fide.family },
      to: { kind: "player", id },
    };
  }
  const d = atlas.discipline(c.discipline);
  if (c.kind === "team")
    return {
      id,
      kind: "team",
      game: c.discipline,
      name: c.name,
      line: d.name,
      side: sideOf(atlas, id),
      to: { kind: "team", id },
    };
  const team = atlas.team(atlas.world.stints.find((s) => s.playerId === id && !s.to)?.teamId ?? "");
  return {
    id,
    kind: "player",
    game: c.discipline,
    name: (c.discipline === "chess" && c.name) || c.handle,
    line: team ? team.name : titled(c.title, d.name),
    side: team ? memberOf(atlas, id, team.id) : sideOf(atlas, id),
    to: { kind: "player", id },
  };
}

const SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

export const MONTH_YEAR = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" });

/** "3 Nov": the day a count begins, where it begins later than the year. */
export const shortDay = (at: string) => SHORT.format(new Date(at));
