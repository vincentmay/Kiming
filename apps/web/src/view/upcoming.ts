import type { Atlas, Match } from "@bearing/domain";
import type { Upcoming } from "./live";
import { plainName } from "./side";
import { HOUR } from "@bearing/domain/days";

/** "If Vitality beat Aurora": a match that only happens for the viewer if something else goes their way. */
export function conditionOf(atlas: Atlas, item: Upcoming): string | undefined {
  const c = item.conditional;
  if (!c) return undefined;
  const who = plainName(atlas, c.competitorId);
  const team = atlas.competitor(c.competitorId)?.kind === "team";
  if (c.via.sides.length > 2) return `If ${who} ${team ? "go" : "goes"} through`;
  const other = c.via.sides.find((s) => s.competitorId !== c.competitorId);
  return `If ${who} ${team ? "beat" : "beats"} ${plainName(atlas, other?.competitorId)}`;
}

/** A match still "to come" long after its time: its source never said how it ended. */
export function isStale(m: Match, now: number): boolean {
  return (
    m.status === "scheduled" &&
    (!!m.lapsed || !!m.withdrawn || now - Date.parse(m.scheduledAt) > 12 * HOUR)
  );
}
