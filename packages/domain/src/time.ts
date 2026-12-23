import { noonOf } from "./days.ts";

/** Time helpers. All display goes through the viewer's own zone via Intl. */

export function ms(iso: string): number {
  return Date.parse(iso);
}

/** Time of day in the viewer's locale; `h23` forces a 24-hour clock for dense, instrument-style views. */
export function clock(iso: string, h23 = false): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    ...(h23 ? { hourCycle: "h23" as const } : {}),
  }).format(ms(iso));
}

export function dateRange(start: string, end: string): string {
  const s = new Date(noonOf(start));
  const e = new Date(noonOf(end));
  // formatRange collapses shared parts per locale: "Nov 5 – 16", "5.–16. Nov.", "5–16 Nov".
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).formatRange(s, e);
}

export function money(amount: number, currency: string): string {
  const compact = amount >= 1_000_000;
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    notation: compact ? "compact" : "standard",
    // Never round a prize pool away: $1.25M stays $1.25M.
    ...(compact ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: 0 }),
  }).format(amount);
}

/** Codes that stand for something other than a country with a two-letter code. */
const OTHER_PLACES: Record<string, string> = {
  FID: "FIDE",
  ENG: "England",
  SCO: "Scotland",
  WLS: "Wales",
};

export function countryName(country: string | undefined): string {
  if (!country) return "";
  const other = OTHER_PLACES[country.toUpperCase()];
  if (other) return other;
  try {
    return (
      new Intl.DisplayNames(undefined, { type: "region" }).of(country.toUpperCase()) ?? country
    );
  } catch {
    return country;
  }
}

/** A Trackmania time in milliseconds as racers write it: 38.106, or 1:02.345. */
export function raceTime(ms: number): string {
  if (!(ms >= 0)) return "–";
  const minutes = Math.floor(ms / 60_000);
  const seconds = ((ms % 60_000) / 1000).toFixed(3);
  return minutes ? `${minutes}:${seconds.padStart(6, "0")}` : seconds;
}
