import { formatPoints, seriesScore } from "../derive.ts";
import type { Match } from "../model.ts";
import { pathOf } from "./address.ts";
import { a, esc, list, section, span, when } from "./html.ts";

/** One match as a line of a list: who, when, in which event, and how it stands. */
export interface SeoRow {
  id: string;
  at: string;
  /** The sides' names, in order; a side still open is named as its source names it. */
  names: string[];
  event?: { id: string; name: string };
  game?: string;
  bestOf?: number;
  /** "2–1", once there is one. */
  score?: string;
  live?: boolean;
}

export function rowHtml(row: SeoRow, withEvent = true): string {
  const title = row.names.length === 2 ? row.names.join(" vs ") : row.names.join(", ");
  return [
    row.live ? "<strong>Live</strong> " : "",
    a(pathOf("match", row.id), title || "Match"),
    row.score ? ` ${esc(row.score)}` : "",
    row.live ? "" : ` · ${when(row.at)}`,
    row.bestOf && row.bestOf > 1 ? ` · Best of ${row.bestOf}` : "",
    withEvent && row.event
      ? ` · ${a(pathOf("tournament", row.event.id), row.event.name)}${row.game ? ` (${esc(row.game)})` : ""}`
      : "",
  ].join("");
}

/** Where a page written out for one team or player has its coming matches put in. */
export const UPCOMING_MARK = "<!--kiming:upcoming-->";

/** The coming matches of a team or a player, to stand in for `UPCOMING_MARK`. */
export function upcomingSection(rows: SeoRow[], title = "Upcoming matches"): string {
  return section(title, list(rows.map((r) => rowHtml(r))));
}

/** A match as a line: its names from `names`, its score once it has one. */
export function rowOf(
  match: Match,
  names: Record<string, string>,
  event?: { id: string; name: string },
  gameName?: string,
): SeoRow {
  const s = seriesScore(match);
  const scored = match.status !== "scheduled" && match.sides.length === 2 && !match.withdrawn;
  return {
    id: match.id,
    at: match.scheduledAt,
    names: match.sides.map((side) =>
      side.competitorId
        ? (names[side.competitorId] ?? "To be decided")
        : (side.placeholder ?? "To be decided"),
    ),
    event,
    game: gameName,
    bestOf: match.bestOf,
    score: scored ? `${formatPoints(s[0] ?? 0)}–${formatPoints(s[1] ?? 0)}` : undefined,
    live: match.status === "live",
  };
}

/** An event as a line of a list. */
export interface EventLine {
  id: string;
  name: string;
  start: string;
  end: string;
  game?: string;
}

export function eventLines(events: EventLine[]): string {
  return list(
    events.map(
      (e) =>
        `${a(pathOf("tournament", e.id), e.name)}${e.game ? ` (${esc(e.game)})` : ""} · ${esc(span(e.start, e.end))}`,
    ),
  );
}
