import { dayPrecision } from "@bearing/domain/chess-history";

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const MON = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });

const LONG = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const LONG_MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** Noon of a day, of the first of a month where only the month is known, for formatting. */
export const at = (day: string) =>
  new Date(`${day.length >= 10 ? day.slice(0, 10) : `${day.slice(0, 7)}-01`}T12:00:00Z`);

/**
 * A game's day as precise as the record is, never more: "11 Jul" (and the year beside it),
 * "Jul", or nothing but the year. Old games often have only a year.
 */
export function dayLabel(day: string): { day: string; year: string } {
  const p = dayPrecision(day);
  if (p === "none") return { day: "–", year: "Undated" };
  const year = day.slice(0, 4);
  if (p === "year") return { day: year, year: "" };
  return { day: p === "day" ? DAY.format(at(day)) : MON.format(at(day)), year };
}

/** A day in full, as precise as the record is: "Tue, 11 July 1972", "July 1972", "1858". */
export function longDay(day: string): string {
  const p = dayPrecision(day);
  if (p === "none") return "Undated";
  if (p === "year") return day.slice(0, 4);
  return p === "day" ? LONG.format(at(day)) : LONG_MONTH.format(at(day));
}

/** An event's name, or nothing where the record says it does not know ("Unknown", "?"). */
export function eventName(event: string): string {
  return /^(unknown|\?+|-+)$/i.test(event.trim()) ? "" : event.replace(/\s*\|\s*/g, ", ");
}
