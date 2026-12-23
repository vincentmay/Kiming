/**
 * Roster history on the pages: a team's moves and who played when, a player's career, and the
 * latest moves of the games the viewer follows. Days a source dates are said as joins and
 * leaves; days worked out from playing are said as days played.
 */

export const MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export const noon = (day: string) => new Date(`${day}T12:00:00Z`);

export const DAY = 86_400_000;
