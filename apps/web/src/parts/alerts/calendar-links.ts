import type { Atlas, Match } from "@bearing/domain";
import type { Entry, EventFacts } from "@bearing/domain/calendar";
import { siteUrl } from "~/data/backend";

/**
 * Calendars. An account has one: everything it follows, at one address that a calendar app
 * subscribes to, which keeps answering with whatever the account chooses here. It is reached
 * from the Schedule's Subscribe button, and from nowhere else. A match can also be added to a
 * calendar by itself, once, from its page, without an account.
 */

/**
 * The ways to the account's calendar: the `webcal:` address that Apple's Calendar (and most
 * others) subscribe to, the plain one to copy, and the pages where Google Calendar and Outlook
 * subscribe by address. Null without a backend, which is where the calendars are served from.
 */
export function calendarLinks(
  token: string | null | undefined,
): { webcal: string; https: string; google: string; outlook: string } | null {
  if (!siteUrl || !token) return null;
  const https = `${siteUrl}/ics/me/${token}.ics`;
  const webcal = https.replace(/^https?:/, "webcal:");
  return {
    https,
    webcal,
    google: `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`,
    outlook: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(https)}&name=Kiming`,
  };
}

// ---------------------------------------------------------------------------------------------
// One match

/** What of an event a calendar entry names: the event, its stage and its round. */
export function factsOf(atlas: Atlas, match: Match): EventFacts | undefined {
  const t = atlas.tournament(match.tournamentId);
  if (!t) return undefined;
  return {
    id: t.id,
    name: t.name,
    short: t.short,
    discipline: t.discipline,
    start: t.start,
    end: t.end,
    stages: t.stages.map((s) => ({
      id: s.id,
      name: s.name,
      rounds: s.rounds.map((r) => ({ id: r.id, name: r.name })),
    })),
  };
}

/** An instant as Google writes it in a link: 20261115T174000Z. */
function googleTime(ms: number): string {
  return new Date(ms)
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replace(/[-:]/g, "");
}

/** Google Calendar's page that adds one event, filled in: who plays, when, and the way back. */
export function googleEvent(entry: Entry): string | null {
  if (!("start" in entry)) return null;
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: entry.summary,
    dates: `${googleTime(entry.start)}/${googleTime(entry.end)}`,
    details: entry.description,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}
