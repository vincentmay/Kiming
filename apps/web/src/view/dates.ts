/**
 * Days of a record, as they are written on every page: always the day the source gives, in no
 * one's own time zone. Moments (when a match starts) go through `time.ts` instead.
 */

const written = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });

/** "Nov" */
export const MON = written({ month: "short" });
/** "Nov 2026" */
export const MONTH = written({ month: "short", year: "numeric" });
/** "15 Nov" */
export const DAY_MONTH = written({ day: "numeric", month: "short" });
/** "15 Nov 2026" */
export const FULL_DAY = written({ day: "numeric", month: "short", year: "numeric" });
