import { describe, expect, test } from "vite-plus/test";
import {
  type EventFacts,
  type Fixture,
  escapeText,
  eventEntry,
  fold,
  matchEntry,
  matchMinutes,
  scoreSaid,
  writeCalendar,
} from "../src/calendar.ts";

/**
 * Matches written as a calendar file: what a calendar app reads, octet by octet, and what a
 * person sees of it on a lock screen.
 */

const lec: EventFacts = {
  id: "lol-lec-winter-2027",
  name: "LEC Winter 2027",
  short: "LEC",
  discipline: "lol",
  start: "2027-01-17",
  end: "2027-03-02",
  stages: [
    {
      id: "groups",
      name: "Groups",
      rounds: [{ id: "w1", name: "Week 1" }],
    },
    { id: "final", name: "Final", rounds: [{ id: "final", name: "Final" }] },
  ],
};

const names: Record<string, string> = { "lol-g2": "G2 Esports", "lol-fnatic": "Fnatic" };
const name = (id: string) => names[id];

const g2Fnatic: Fixture = {
  id: "lol-lec-w1-g2-fnc",
  tournamentId: lec.id,
  stageId: "groups",
  roundId: "w1",
  scheduledAt: "2027-01-17T17:00:00Z",
  bestOf: 3,
  sides: [{ competitorId: "lol-g2" }, { competitorId: "lol-fnatic" }],
};

/** The lines of a file as they were written, before unfolding. */
function rawLines(text: string): string[] {
  return text.split("\r\n").slice(0, -1);
}

/** The content lines of a file, with folded lines put back together. */
function unfolded(text: string): string[] {
  return text.replace(/\r\n /g, "").split("\r\n").slice(0, -1);
}

describe("text in a calendar", () => {
  test("backslashes, semicolons, commas and line breaks are escaped", () => {
    expect(escapeText("a\\b;c,d\ne")).toBe("a\\\\b\\;c\\,d\\ne");
    expect(escapeText("one\r\ntwo\rthree")).toBe("one\\ntwo\\nthree");
  });

  test("control characters the format does not allow are left out", () => {
    expect(escapeText("G2\u0000\u0007 Esports\u007f\tA")).toBe("G2 Esports\tA");
  });

  test("a long line is folded at 75 octets, never inside a character", () => {
    const line = `SUMMARY:${"Ö".repeat(60)}`;
    const folded = fold(line);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(1);
    for (const [i, part] of parts.entries()) {
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
      if (i > 0) expect(part.startsWith(" ")).toBe(true);
    }
    // Unfolded, it is the line it was, every character whole.
    expect(folded.replace(/\r\n /g, "")).toBe(line);
    expect(fold("SHORT:line")).toBe("SHORT:line");
  });

  test("a character outside the basic plane is kept whole across a fold", () => {
    const line = `SUMMARY:${"🏆".repeat(30)}`;
    const folded = fold(line);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
    for (const part of folded.split("\r\n"))
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
  });
});

describe("a match as an entry", () => {
  test("says who plays whom at which event, and nothing of how it went", () => {
    const entry = matchEntry(g2Fnatic, lec, name);
    expect(entry.summary).toBe("G2 Esports vs Fnatic · LEC");
    expect(entry.description).toBe(
      "LEC Winter 2027: Groups, Week 1\nBest of 3\nhttps://kiming.vincentmay.com/match/lol-lec-w1-g2-fnc",
    );
    expect(entry.url).toBe("https://kiming.vincentmay.com/match/lol-lec-w1-g2-fnc");
  });

  test("reads the same before and after it is played", () => {
    // What a finished match carries beyond the schedule never reaches the calendar.
    const finished = {
      ...g2Fnatic,
      status: "finished",
      games: [{ label: "Game 1", status: "finished", scores: [1, 0], winner: 0 }],
    } as Fixture;
    const before = matchEntry(g2Fnatic, lec, name);
    const after = matchEntry(finished, lec, name);
    expect(after).toEqual(before);
    const text = writeCalendar({ name: "LEC", description: "", stamp: 0, entries: [after] });
    expect(text).not.toMatch(/\b[0-9]+[–-][0-9]+\b|won|beat|winner/i);
  });

  test("an undecided side is called by what decides it, or TBD", () => {
    const final: Fixture = {
      ...g2Fnatic,
      id: "lol-lec-final",
      stageId: "final",
      roundId: "final",
      sides: [{ competitorId: null, placeholder: "Winner of SF1" }, { competitorId: null }],
    };
    const entry = matchEntry(final, lec, name);
    expect(entry.summary).toBe("Winner of SF1 vs TBD · LEC");
    // A round named like its stage is said once.
    expect(entry.description.split("\n")[0]).toBe("LEC Winter 2027: Final");
  });

  test("a heat of more than two is called by its round", () => {
    const heat: Fixture = {
      ...g2Fnatic,
      sides: [{ competitorId: "a" }, { competitorId: "b" }, { competitorId: "c" }],
    };
    expect(matchEntry(heat, lec, name).summary).toBe("Week 1 · LEC");
  });

  test("its UID is the same every time, and differs from match to match", () => {
    const one = matchEntry(g2Fnatic, lec, name).uid;
    expect(matchEntry({ ...g2Fnatic }, undefined, () => undefined).uid).toBe(one);
    expect(one).toBe("match-lol-lec-w1-g2-fnc@kiming.vincentmay.com");
    expect(matchEntry({ ...g2Fnatic, id: "other" }, lec, name).uid).not.toBe(one);
  });

  test("lasts as long as such a match usually takes", () => {
    expect(matchMinutes(1, "cs2")).toBe(60);
    expect(matchMinutes(3, "lol")).toBe(180);
    expect(matchMinutes(5, "cs2")).toBe(300);
    expect(matchMinutes(1, "chess")).toBe(300);
    const entry = matchEntry(g2Fnatic, lec, name);
    expect("start" in entry && entry.end - entry.start).toBe(3 * 60 * 60 * 1000);
  });
});

describe("a calendar that asked for results", () => {
  const over: Fixture = { ...g2Fnatic, status: "finished", score: [2, 1] };

  test("says the score of a match that is over, and only then", () => {
    expect(matchEntry(over, lec, name, true).summary).toBe("G2 Esports 2–1 Fnatic · LEC");
    expect(matchEntry({ ...over, status: "live" }, lec, name, true).summary).toBe(
      "G2 Esports vs Fnatic · LEC",
    );
  });

  test("by default says who played, not who won", () => {
    expect(matchEntry(over, lec, name).summary).toBe("G2 Esports vs Fnatic · LEC");
  });

  test("writes chess's halves as they are said", () => {
    expect(scoreSaid([1.5, 0.5])).toBe("1½–½");
    expect(scoreSaid([0.5, 0.5])).toBe("½–½");
    expect(scoreSaid([3, 0])).toBe("3–0");
  });
});

describe("reminders, and one match added once", () => {
  const entries = [matchEntry(g2Fnatic, lec, name), eventEntry(lec)];
  const stamp = Date.parse("2027-01-10T08:00:00Z");

  test("a reminder goes on each match, before it begins, and not on an event's days", () => {
    const lines = unfolded(
      writeCalendar({ name: "Kiming", description: "", stamp, entries, reminder: 15 }),
    );
    expect(lines.filter((l) => l === "BEGIN:VALARM")).toHaveLength(1);
    expect(lines).toContain("TRIGGER:-PT15M");
    expect(lines).toContain("ACTION:DISPLAY");
    // Inside its entry.
    const alarm = lines.indexOf("BEGIN:VALARM");
    expect(
      lines
        .slice(0, alarm)
        .reverse()
        .find((l) => l.startsWith("UID:")),
    ).toBe("UID:match-lol-lec-w1-g2-fnc@kiming.vincentmay.com");
    expect(lines.indexOf("END:VALARM")).toBeLessThan(lines.lastIndexOf("END:VEVENT"));
  });

  test("without a reminder there is none", () => {
    const lines = unfolded(writeCalendar({ name: "Kiming", description: "", stamp, entries }));
    expect(lines.some((l) => l.startsWith("BEGIN:VALARM"))).toBe(false);
  });

  test("a match added once carries no hint to ask again", () => {
    const once = unfolded(
      writeCalendar({ name: "Kiming", description: "", stamp, entries, once: true }),
    );
    expect(once.some((l) => l.startsWith("REFRESH-INTERVAL"))).toBe(false);
    const kept = unfolded(writeCalendar({ name: "Kiming", description: "", stamp, entries }));
    expect(kept).toContain("REFRESH-INTERVAL;VALUE=DURATION:PT1H");
  });
});

describe("the calendar file", () => {
  const text = writeCalendar({
    name: "G2 Esports · Kiming",
    description: "Every match of G2 Esports, from Kiming.",
    stamp: Date.parse("2027-01-10T08:00:00Z"),
    entries: [matchEntry(g2Fnatic, lec, name), eventEntry(lec)],
  });

  test("ends every line with CRLF and no line is longer than 75 octets", () => {
    expect(text.endsWith("\r\n")).toBe(true);
    expect(text.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    for (const line of rawLines(text))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });

  test("is one calendar with a name, and an entry per match and per event", () => {
    const lines = unfolded(text);
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(lines.at(-1)).toBe("END:VCALENDAR");
    expect(lines).toContain("VERSION:2.0");
    expect(lines).toContain("X-WR-CALNAME:G2 Esports · Kiming");
    expect(lines).toContain("X-WR-CALDESC:Every match of G2 Esports\\, from Kiming.");
    expect(lines.filter((l) => l === "BEGIN:VEVENT")).toHaveLength(2);
  });

  test("writes a match in UTC and an event over whole days", () => {
    const lines = unfolded(text);
    expect(lines).toContain("DTSTART:20270117T170000Z");
    expect(lines).toContain("DTEND:20270117T200000Z");
    expect(lines).toContain("DTSTAMP:20270110T080000Z");
    expect(lines).toContain("SUMMARY:G2 Esports vs Fnatic · LEC");
    expect(lines).toContain("URL:https://kiming.vincentmay.com/match/lol-lec-w1-g2-fnc");
    // The last day of an event is in it: the entry ends the day after.
    expect(lines).toContain("DTSTART;VALUE=DATE:20270117");
    expect(lines).toContain("DTEND;VALUE=DATE:20270303");
    expect(lines).toContain("UID:event-lol-lec-winter-2027@kiming.vincentmay.com");
  });

  test("is written the same way twice", () => {
    const again = writeCalendar({
      name: "G2 Esports · Kiming",
      description: "Every match of G2 Esports, from Kiming.",
      stamp: Date.parse("2027-01-10T08:00:00Z"),
      entries: [eventEntry(lec), matchEntry(g2Fnatic, lec, name)],
    });
    expect(again).toBe(text);
  });
});
