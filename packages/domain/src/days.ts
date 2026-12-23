/** Lengths of time in milliseconds, and days as they are written everywhere here: "2026-11-15". */

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const WEEK = 7 * DAY;

/** The day a moment falls on, in UTC. */
export const isoDay = (at: number | string): string => new Date(at).toISOString().slice(0, 10);

/** Noon of a day, or of the day a moment is written on, in UTC: read in any zone where people
    live it is still that day. */
export const noonOf = (day: string): number => Date.parse(`${day.slice(0, 10)}T12:00:00Z`);

/** The day so many days after (or, below zero, before) another. */
export const addDays = (day: string, days: number): string => isoDay(noonOf(day) + days * DAY);

/** Monday 00:00 UTC of the week `t` falls in. */
export function mondayOf(t: number): number {
  const day = Math.floor(t / DAY);
  // Day 0 (1970-01-01) was a Thursday, three days after a Monday.
  return (day - ((day + 3) % 7)) * DAY;
}
