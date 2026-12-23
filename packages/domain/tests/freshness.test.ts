import { DAY, MINUTE } from "../src/days.ts";
import { describe, expect, test } from "vite-plus/test";
import {
  BUCKET,
  LINGER,
  SLOT,
  bucketOf,
  eventsSince,
  matchSpans,
  matchesSince,
  mergeMatches,
  nextBucketAt,
  recentWindow,
  stillShown,
} from "../src/freshness.ts";
import type { MatchStatus } from "../src/model.ts";

const NOW = Date.parse("2026-11-28T18:42:31Z");

type M = { id: string; status: MatchStatus; score?: string };
const m = (id: string, status: MatchStatus, score?: string): M => ({ id, status, score });

describe("buckets", () => {
  test("everyone asking within the same five minutes asks for the same snapshot", () => {
    const start = Date.parse("2026-11-28T18:40:00Z");
    expect(bucketOf(start)).toBe(bucketOf(start + BUCKET - 1));
    expect(bucketOf(start + BUCKET)).toBe(bucketOf(start) + 1);
    expect(bucketOf(start - 1)).toBe(bucketOf(start) - 1);
  });

  test("the next snapshot is due at the end of the five minutes", () => {
    expect(nextBucketAt(NOW)).toBe(Date.parse("2026-11-28T18:45:00Z"));
    expect(nextBucketAt(Date.parse("2026-11-28T18:45:00Z"))).toBe(
      Date.parse("2026-11-28T18:50:00Z"),
    );
  });

  test("the windows are the same all day", () => {
    const morning = Date.parse("2026-11-28T00:00:01Z");
    const night = Date.parse("2026-11-28T23:59:59Z");
    expect(eventsSince(morning)).toBe(eventsSince(night));
    expect(eventsSince(NOW)).toBe("2026-09-29");
    expect(matchesSince(morning)).toBe(matchesSince(night));
    expect(matchesSince(NOW)).toBe(Date.parse("2026-10-14T00:00:00Z"));
  });
});

describe("the spans the matches are read in", () => {
  const since = matchesSince(NOW);
  const spans = matchSpans(since, NOW);
  const today = Date.parse("2026-11-28T00:00:00Z");

  test("cover the whole window once, without gaps, and end open", () => {
    expect(spans[0]!.from).toBe(since);
    for (let i = 1; i < spans.length; i++) expect(spans[i]!.from).toBe(spans[i - 1]!.to);
    expect(spans.at(-1)!.to).toBeUndefined();
  });

  test("read yesterday, today and tomorrow day by day", () => {
    for (const day of [today - DAY, today, today + DAY])
      expect(spans).toContainEqual({ from: day, to: day + DAY });
  });

  test("are few, so that a snapshot asks the store some dozen questions", () => {
    expect(spans.length).toBeLessThanOrEqual(14);
  });

  test("of the weeks before stay the same from one day to the next, but at the edges", () => {
    const tomorrow = matchSpans(matchesSince(NOW + DAY), NOW + DAY);
    const key = (s: { from: number; to?: number }) => `${s.from}-${s.to}`;
    const kept = new Set(tomorrow.map(key));
    const old = spans.filter((s) => s.to !== undefined && s.to <= today - DAY);
    // The first is cut short by the window, the last by yesterday; those in between stay.
    expect(old.slice(1, -1).every((s) => kept.has(key(s)))).toBe(true);
    expect(old.length).toBeGreaterThan(2);
  });
});

describe("the live window", () => {
  test("reaches six hours back and half an hour ahead, at least", () => {
    const { from, to } = recentWindow(NOW);
    expect(NOW - from).toBeGreaterThanOrEqual(6 * 60 * MINUTE);
    expect(to - NOW).toBeGreaterThanOrEqual(30 * MINUTE);
  });

  test("is the same question for half an hour", () => {
    const start = Date.parse("2026-11-28T18:30:00Z");
    expect(recentWindow(start)).toEqual(recentWindow(start + SLOT - 1));
    expect(recentWindow(start + SLOT)).not.toEqual(recentWindow(start));
  });

  test("reaches further back than a snapshot can be old", () => {
    // A match that ended just after a snapshot was made is in the live window until the next
    // snapshot, which has it, is read.
    const { from } = recentWindow(NOW);
    expect(NOW - from).toBeGreaterThan(2 * BUCKET);
  });
});

describe("laying the live part over the snapshot", () => {
  test("the newer reading wins", () => {
    const snapshot = { matches: [m("a", "scheduled"), m("b", "finished", "2-0")], asOf: 100 };
    const live = { matches: [m("a", "live", "1-0")], asOf: 200 };
    expect(mergeMatches([snapshot, live])).toEqual([
      m("a", "live", "1-0"),
      m("b", "finished", "2-0"),
    ]);
  });

  test("a snapshot made after the live part was last heard from wins over it", () => {
    // The connection to the store was lost: its last word was that the match was on.
    const live = { matches: [m("a", "live", "1-1")], asOf: 100 };
    const snapshot = { matches: [m("a", "finished", "2-1")], asOf: 300 };
    expect(mergeMatches([snapshot, live])).toEqual([m("a", "finished", "2-1")]);
  });

  test("a match that ended since the snapshot is shown as over, with its last score", () => {
    const snapshot = { matches: [m("c", "scheduled")], asOf: 100 };
    const live = { matches: [], asOf: 400 };
    const recent = { matches: [m("c", "finished", "2-1")], asOf: 400 };
    expect(mergeMatches([snapshot, recent, live])).toEqual([m("c", "finished", "2-1")]);
  });

  test("read at the same moment, the copy further along wins, whatever the order", () => {
    const one = { matches: [m("a", "live")], asOf: 100 };
    const two = { matches: [m("a", "finished")], asOf: 100 };
    const three = { matches: [m("a", "scheduled")], asOf: 100 };
    expect(mergeMatches([one, two, three])).toEqual([m("a", "finished")]);
    expect(mergeMatches([two, one, three])).toEqual([m("a", "finished")]);
    expect(mergeMatches([three, one])).toEqual([m("a", "live")]);
  });

  test("a match that went back to being played is shown as played, when that is newer", () => {
    const snapshot = { matches: [m("a", "finished")], asOf: 100 };
    const live = { matches: [m("a", "live")], asOf: 200 };
    expect(mergeMatches([snapshot, live])).toEqual([m("a", "live")]);
  });

  test("keeps the snapshot's order, and adds the new ones after it", () => {
    const snapshot = { matches: [m("x", "finished"), m("y", "scheduled")], asOf: 1 };
    const live = { matches: [m("z", "live"), m("y", "live")], asOf: 2 };
    expect(mergeMatches([snapshot, live]).map((x) => x.id)).toEqual(["x", "y", "z"]);
  });
});

describe("a match that leaves the live part", () => {
  const before = { matches: [m("a", "live", "1-1"), m("b", "live")], asOf: 1_000 };
  const after = { matches: [m("b", "live")], asOf: 2_000 };

  test("is kept as last seen until a newer reading has it", () => {
    const kept = stillShown([], before, after, 2_000);
    expect(kept).toEqual([{ match: m("a", "live", "1-1"), asOf: 1_000, left: 2_000 }]);
    // An older snapshot, made while it was on, does not have it; it is still shown.
    const old = { matches: [m("x", "finished")], asOf: 500 };
    const shown = mergeMatches([
      old,
      ...kept.map((k) => ({ matches: [k.match], asOf: k.asOf })),
      after,
    ]);
    expect(shown.map((x) => x.id).sort()).toEqual(["a", "b", "x"]);
    // The live window then says it is over, and that is what is shown.
    const recent = { matches: [m("a", "finished", "2-1")], asOf: 2_100 };
    const later = mergeMatches([
      old,
      ...kept.map((k) => ({ matches: [k.match], asOf: k.asOf })),
      recent,
      after,
    ]);
    expect(later.find((x) => x.id === "a")).toEqual(m("a", "finished", "2-1"));
  });

  test("is let go once it is being played again, or after half an hour", () => {
    const kept = stillShown([], before, after, 2_000);
    expect(stillShown(kept, after, before, 2_500)).toEqual([]);
    expect(stillShown(kept, after, after, 2_000 + LINGER)).toEqual([]);
    expect(stillShown(kept, after, after, 2_000 + LINGER - 1)).toHaveLength(1);
  });

  test("nothing is kept on the first reading", () => {
    expect(stillShown([], undefined, after, 0)).toEqual([]);
  });
});
