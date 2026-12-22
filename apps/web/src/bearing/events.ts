import type { Tournament } from "@bearing/domain";
import type { Times } from "./time";

/** What every list of events says of one: its name in its parts, its festival, where it stands. */

const DAY = 24 * 60 * 60 * 1000;
export const dayNumber = (date: string) => Math.round(Date.parse(`${date}T12:00:00Z`) / DAY);

/**
 * An event's name in two parts where it is one section of a series: "London Chess Classic 2026"
 * and "Masters". Several sections play on one day, and their names differ only at the end, which
 * a narrow row would cut off; the part is said on its own line so that it is never lost.
 */
export function nameParts(t: Tournament): { head: string; part?: string } {
  const series = t.series?.trim();
  // Only where a mark sets the part off, or the series ends in its year ("… 2026 Blitz: Stage
  // 1"): "PGL Major Singapore 2026" is one name, not two.
  const after = series && t.name.startsWith(series) ? t.name.slice(series.length) : "";
  if (series && (/^\s*[:–—\-|,(]/.test(after) || (/\b20\d\d$/.test(series) && /^\s/.test(after)))) {
    const part = after
      .replace(/^[\s:–—\-|,]+/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (part) return { head: series, part: part.replace(/:\s*/g, ", ") };
  }
  // A source that gives no series still sets the section off after the year.
  const [, head, part] = /^(.*\b20\d\d(?:\s*\([^)]*\))?):\s+(.+)$/.exec(t.name) ?? [];
  if (head && part) return { head, part: part.replace(/:\s*/g, ", ") };
  return { head: t.name };
}

/** An event's name without its year or day, where the place it stands in says that already. */
export function undated(name: string): string {
  return (
    name.replace(
      /(?:(?:,?\s+\d{1,2}\s+[A-Z][a-z]{2,8})?\s+20\d\d|\s+20\d\d-\d\d-\d\d(?:\s+#1)?)$/,
      "",
    ) || name
  );
}

/** The festival an event belongs to: the London Chess Classic for its Masters and its Swiss. */
export function familyOf(t: Tournament): string {
  return `${t.discipline}|${nameParts(t).head}`;
}

/** Events of one festival together, each festival where its first event comes in the list given. */
export function families<T>(items: T[], of: (item: T) => Tournament): T[][] {
  const by = new Map<string, T[]>();
  for (const item of items) {
    const k = familyOf(of(item));
    const had = by.get(k);
    if (had) had.push(item);
    else by.set(k, [item]);
  }
  return [...by.values()];
}

/** From this many days on an event is a season: which of its days it is says nothing. */
const SEASON = 32;
export const isSeason = (t: Tournament) => dayNumber(t.end) - dayNumber(t.start) + 1 >= SEASON;

/**
 * Where an event of several days stands on a day (a key, "2026-12-22"): "Day 4 of 6", and of a
 * season of months the day it ends, "Until 28 May".
 */
export function dayOf(t: Tournament, key: string, times: Times): string | undefined {
  const days = dayNumber(t.end) - dayNumber(t.start) + 1;
  if (days < 2) return undefined;
  if (isSeason(t)) {
    const end = `${t.end}T12:00:00Z`;
    const year = t.end.slice(0, 4) === key.slice(0, 4) ? "" : ` ${t.end.slice(0, 4)}`;
    return `Until ${times.dayOfMonth(end)} ${times.month(end).slice(0, 3)}${year}`;
  }
  return `Day ${Math.min(days, Math.max(1, dayNumber(key) - dayNumber(t.start) + 1))} of ${days}`;
}
