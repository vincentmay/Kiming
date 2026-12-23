import { type Atlas, type Follow, type Tournament, tournamentStatus } from "@bearing/domain";
import { HOUR } from "@bearing/domain/days";
import type { Board } from "~/view/board";
import { fold } from "~/view/find";
import { entriesOf, type Group } from "./entries";

const TIERS = { S: 0, A: 1, B: 2, C: 3, D: 4 } as const;

/** Events with a match being played (0) or one within a day and a half (1). */
function soonOf(atlas: Atlas, now: number): Map<string, number> {
  const soon = new Map<string, number>();
  for (const m of atlas.world.matches) {
    const off = Date.parse(m.scheduledAt) - now;
    if (m.status !== "live" && (m.status !== "scheduled" || off < 0 || off > 36 * HOUR)) continue;
    if (soon.get(m.tournamentId) !== 0) soon.set(m.tournamentId, m.status === "live" ? 0 : 1);
  }
  return soon;
}

/**
 * Events on now and coming: what is being played first, then what is within a day and a half,
 * the larger before the smaller. The parts of one championship (its open, its women's, its blitz)
 * are one row.
 */
function eventsOf({ atlas, now }: Board, seen: (t: Tournament) => boolean): Tournament[] {
  const soon = soonOf(atlas, now);
  const had = new Set<string>();
  return atlas.world.tournaments
    .filter((t) => tournamentStatus(atlas, t, now) !== "completed" && !seen(t))
    .sort(
      (x, y) =>
        (soon.get(x.id) ?? 2) - (soon.get(y.id) ?? 2) ||
        TIERS[x.tier] - TIERS[y.tier] ||
        x.start.localeCompare(y.start),
    )
    .filter((t) => {
      const key = t.series ?? fold(t.name).split(" ").slice(0, 4).join(" ");
      return had.has(key) ? false : !!had.add(key);
    })
    .slice(0, 8);
}

/** What search offers with nothing typed: what the viewer looked at last, what they follow, what
    is on, and every game. Each thing once. */
export function offersFor(board: Board, recents: Follow[]): Group[] {
  const { follows, disciplines } = board.atlas.world;
  const own = (f: Follow) => follows.some((x) => x.kind === f.kind && x.id === f.id);
  const recent = entriesOf(
    board,
    recents.filter((f) => !own(f)),
  ).slice(0, 4);
  const followed = entriesOf(
    board,
    follows.filter((f) => f.kind !== "discipline"),
  ).slice(0, 6);
  const seen = new Set([...recent, ...followed].map((e) => e.key));
  const events = eventsOf(board, (t) => seen.has(`tournament:${t.id}`));
  return [
    { label: "Recently looked at", entries: recent },
    { label: "Following", entries: followed },
    {
      label: "Events on now and coming",
      entries: entriesOf(
        board,
        events.map((t) => ({ kind: "tournament", id: t.id })),
      ),
    },
    // Its rankings at a press, and in My games or not beside it.
    {
      label: "Games",
      entries: entriesOf(
        board,
        disciplines.map((d) => ({ kind: "discipline", id: d.id })),
      ),
    },
  ].filter((g, i, all) => g.entries.length || i === all.length - 1);
}
