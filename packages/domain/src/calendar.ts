import type { DisciplineId, Match, Round, Stage, Tournament } from "./model.ts";
import { DAY } from "./days.ts";

/**
 * Matches as a calendar: the text of an iCalendar file (RFC 5545) that a calendar app
 * subscribes to and asks for again every so often, or that adds one match once.
 *
 * A calendar says when, not who won, unless its owner asked for results. An entry is written
 * from the schedule: the two sides, the event, the stage and round, the start. No score, no
 * winner and no length of play goes into it, so that a calendar on a phone's lock screen gives
 * nothing away; and an entry reads the same before, during and after the match, so that nothing
 * can be read from it having changed. Only a calendar that asks for results (`results` in
 * `matchEntry`) says the score of a match that is over.
 */

/** Where the app lives. Every entry links to its match there. */
export const SITE = "https://kiming.vincentmay.com";
/** What makes an entry's UID unique beyond this calendar, as RFC 5545 asks. */
const DOMAIN = "kiming.vincentmay.com";

/**
 * What of a match a calendar needs: the schedule and who is in it. How it went (`status`, and
 * `score` once it is over) is there for the calendars that ask for results, and read by no other.
 */
export type Fixture = Pick<
  Match,
  "id" | "tournamentId" | "stageId" | "roundId" | "scheduledAt" | "bestOf" | "sides"
> & {
  status?: Match["status"];
  /** Games won per side, or points where a game gives them; only once the match is over. */
  score?: number[];
};

/** What of an event a calendar needs: its names, its game, its dates and its rounds' names. */
export type EventFacts = Pick<
  Tournament,
  "id" | "name" | "short" | "discipline" | "start" | "end"
> & {
  stages: (Pick<Stage, "id" | "name"> & { rounds: Pick<Round, "id" | "name">[] })[];
};

/** One entry: at a time, or over whole days (`last` is the last day, not the one after it). */
export type Entry = {
  uid: string;
  summary: string;
  description: string;
  url: string;
} & ({ start: number; end: number } | { first: string; last: string });

export interface Calendar {
  /** What a calendar app calls the subscription. */
  name: string;
  description: string;
  /** When the file is written, in milliseconds. */
  stamp: number;
  entries: Entry[];
  /** Minutes before a match begins that the calendar app reminds of it. None without. */
  reminder?: number;
  /** One match added once, not a subscription: the file carries no hint to ask again. */
  once?: boolean;
}

/** A score as it is said: "2–1", chess's halves as "½": "2½–1½". */
export function scoreSaid(score: number[]): string {
  return score
    .map((n) => {
      const whole = Math.floor(n);
      return n === whole ? String(n) : whole ? `${whole}½` : "½";
    })
    .join("–");
}

/**
 * How long a match is given in a calendar, in minutes. Enough for most of it to be played;
 * it is never shortened or lengthened to what was played, which would tell how it went.
 */
export function matchMinutes(bestOf: number, discipline: DisciplineId | undefined): number {
  // A classical game of chess takes the afternoon; a Trackmania cup is raced in a couple of hours.
  if (discipline === "chess") return 300;
  if (discipline === "trackmania") return 120;
  // A game of Rocket League is five minutes of play and some more of stoppages.
  const perGame = discipline === "rocket-league" ? 20 : 60;
  return Math.max(60, perGame * Math.max(1, bestOf));
}

/**
 * A match as an entry. `name` gives the name to show for a competitor's id, where it is known.
 * The summary is "G2 vs Fnatic · LEC"; a side that is not decided yet is called by what will
 * decide it, or "TBD". A match of more than two (a heat of a cup) is called by its round.
 */
export function matchEntry(
  match: Fixture,
  event: EventFacts | undefined,
  name: (id: string) => string | undefined,
  /** Say the score of a match that is over: "G2 2–1 Fnatic". Only where the owner asked. */
  results = false,
): Entry {
  const stage = event?.stages.find((s) => s.id === match.stageId);
  const round = stage?.rounds.find((r) => r.id === match.roundId);
  const sideName = (i: number) => {
    const side = match.sides[i];
    return (side?.competitorId && name(side.competitorId)) || side?.placeholder || "TBD";
  };
  const over = results && match.status === "finished" && match.score?.length === 2;
  const who =
    match.sides.length === 2
      ? over
        ? `${sideName(0)} ${scoreSaid(match.score!)} ${sideName(1)}`
        : `${sideName(0)} vs ${sideName(1)}`
      : (round?.name ?? stage?.name ?? "Match");
  const start = Date.parse(match.scheduledAt);
  const url = `${SITE}/match/${encodeURIComponent(match.id)}`;
  // Where in the event, without repeating a round named like its stage ("Final", "Final").
  const where = [stage?.name, round && round.name !== stage?.name ? round.name : undefined]
    .filter(Boolean)
    .join(", ");
  return {
    uid: `match-${match.id}@${DOMAIN}`,
    summary: event ? `${who} · ${event.short || event.name}` : who,
    description: [
      [event?.name, where].filter(Boolean).join(": "),
      match.bestOf > 1 ? `Best of ${match.bestOf}` : "",
      url,
    ]
      .filter(Boolean)
      .join("\n"),
    url,
    start,
    end: start + matchMinutes(match.bestOf, event?.discipline) * 60_000,
  };
}

/** An event as one entry over the days it is played. */
export function eventEntry(event: EventFacts): Entry {
  const url = `${SITE}/tournament/${encodeURIComponent(event.id)}`;
  return {
    uid: `event-${event.id}@${DOMAIN}`,
    summary: event.name,
    description: url,
    url,
    first: event.start,
    last: event.end < event.start ? event.start : event.end,
  };
}

/**
 * TEXT as RFC 5545 writes it: a backslash, a semicolon and a comma are escaped, a line break
 * is written as "\n", and other control characters, which the format does not allow, are left
 * out.
 */
export function escapeText(text: string): string {
  let out = "";
  for (const ch of text.replace(/\r\n?/g, "\n")) {
    if (ch === "\\" || ch === ";" || ch === ",") out += `\\${ch}`;
    else if (ch === "\n") out += "\\n";
    else if (ch === "\t" || ch.charCodeAt(0) >= 0x20) {
      if (ch.charCodeAt(0) !== 0x7f) out += ch;
    }
  }
  return out;
}

/** How many octets a character takes in UTF-8. */
function octets(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
}

/**
 * A content line folded as RFC 5545 asks: no line longer than 75 octets, each further line
 * starting with a space. Folded between characters, never inside one, so that a name in any
 * script arrives whole.
 */
export function fold(line: string): string {
  const parts: string[] = [];
  let part = "";
  let size = 0;
  // The first line has all 75 octets; the ones after it give one to the leading space.
  let room = 75;
  for (const ch of line) {
    const n = octets(ch);
    if (size + n > room) {
      parts.push(part);
      part = "";
      size = 0;
      room = 74;
    }
    part += ch;
    size += n;
  }
  parts.push(part);
  return parts.join("\r\n ");
}

/** An instant as a UTC date-time: 20261115T174000Z. */
function utc(ms: number): string {
  return new Date(ms)
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replace(/[-:]/g, "");
}

/** A calendar date as iCalendar writes it: 20261115. */
function day(date: string): string {
  return date.slice(0, 10).replace(/-/g, "");
}

/** The day after a calendar date: the end of an all-day entry is the first day it is not on. */
function dayAfter(date: string): string {
  const next = new Date(Date.parse(`${date.slice(0, 10)}T00:00:00Z`) + DAY);
  return day(next.toISOString());
}

/** The whole file, each line folded and ended with CRLF, the entries in the order they start. */
export function writeCalendar(calendar: Calendar): string {
  const stamp = utc(calendar.stamp);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Kiming//Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(calendar.name)}`,
    `X-WR-CALDESC:${escapeText(calendar.description)}`,
  ];
  // Asked for again every hour, by the apps that listen; the others choose for themselves.
  if (!calendar.once) lines.push("REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H");
  const reminder =
    calendar.reminder && calendar.reminder > 0 ? Math.round(calendar.reminder) : undefined;
  const startOf = (e: Entry) => ("start" in e ? e.start : Date.parse(e.first));
  const entries = [...calendar.entries].sort(
    (a, b) => startOf(a) - startOf(b) || a.uid.localeCompare(b.uid),
  );
  for (const e of entries) {
    // No LAST-MODIFIED: the store does not keep when a match last changed, and a made-up one
    // would only tell every app that everything changed on every visit.
    lines.push("BEGIN:VEVENT", `UID:${escapeText(e.uid)}`, `DTSTAMP:${stamp}`);
    if ("start" in e) {
      lines.push(`DTSTART:${utc(e.start)}`, `DTEND:${utc(e.end)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${day(e.first)}`, `DTEND;VALUE=DATE:${dayAfter(e.last)}`);
    }
    lines.push(
      `SUMMARY:${escapeText(e.summary)}`,
      `DESCRIPTION:${escapeText(e.description)}`,
      `URL:${e.url}`,
      // Watching a match is not being busy: the time stays free for invitations.
      "TRANSP:TRANSPARENT",
    );
    // A reminder before a match; an event over whole days needs none.
    if (reminder && "start" in e) {
      lines.push(
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeText(e.summary)}`,
        `TRIGGER:-PT${reminder}M`,
        "END:VALARM",
      );
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
