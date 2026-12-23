import { type Match, ordinal, type Team, type Tournament, tournamentStatus } from "@bearing/domain";
import type { useHistory } from "~/data/meetings";
import type { Board } from "./board";
import { achievements, didWin } from "./live";
import { fieldPlace } from "./match";

export type Past = ReturnType<typeof useHistory>[number];

/** An event's name as it is compared: two sources write it with other marks. */
export const plain = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Points from finished games, a win one and a draw a half, as chess counts them: "4½". */
export function points(matches: Match[], id: string): string {
  let sum = 0;
  for (const m of matches) {
    const won = didWin(m, id);
    if (won === true) sum += 1;
    else if (won === "draw") sum += 0.5;
  }
  const whole = Math.floor(sum);
  return sum % 1 ? `${whole || ""}½` : String(whole);
}

/** One event of the team's or player's, as a line of the list. */
export interface EventLine {
  t: Tournament;
  kind: "won" | "done" | "now" | "later";
  /** The outcome, large: "Won", "3rd–4th", "2–2", or the day it starts. */
  big: string;
  /** A word under it: "of 16", "so far", "Next sat 5 dec". */
  small?: string;
  live?: boolean;
}

/**
 * The events a team or player has played or will play, among those Kiming has: the ones under
 * way first, then those to come, then those over, the latest first. Each says how it went: the
 * place where the event is decided, the record so far while it is played, the day it starts.
 */
export function eventsOf(
  board: Board,
  id: string,
  discipline: string,
  all: Match[],
  /** The team's series from before the weeks Kiming keeps as matches: they count too. */
  older: Past[] = [],
): EventLine[] {
  const { atlas, now, times } = board;
  const placed = achievements(atlas, id);
  const chess = atlas.discipline(discipline as Team["discipline"]).competitor !== "team";
  const lines = atlas.world.tournaments
    .filter(
      (t) =>
        t.discipline === discipline &&
        (t.participantIds.includes(id) || placed.some((x) => x.t.id === t.id)),
    )
    .map((t): EventLine => {
      const place = placed.find((x) => x.t.id === t.id)?.p;
      // "Of how many", only where the field is known to be at least as large as the place says.
      const lowest = Number(/(\d+)\D*$/.exec(place?.place ?? "")?.[1] ?? 0);
      const field =
        t.participantIds.length > 2 && t.participantIds.length >= lowest
          ? `of ${t.participantIds.length}`
          : undefined;
      if (place)
        return {
          t,
          kind: place.rank === 1 ? "won" : "done",
          big: place.rank === 1 ? "Won" : place.place,
          // Of how many is worth saying of a place; a win says it all.
          small: place.rank === 1 ? undefined : field,
        };
      const mine = all.filter((m) => m.tournamentId === t.id);
      // A field of many as the event's last match (a Trackmania knockout): the place in it.
      const last = t.stages.at(-1)?.rounds.at(-1)?.matchIds ?? [];
      const final = mine.find(
        (m) => m.sides.length > 2 && m.status === "finished" && last.includes(m.id),
      );
      // Or of two sides: whoever won the event's one last match won the event.
      const deciding = last.length === 1 ? mine.find((m) => m.id === last[0]) : undefined;
      const took =
        deciding?.status === "finished" &&
        !deciding.veiled &&
        deciding.sides.length === 2 &&
        didWin(deciding, id) === true;
      const at = took ? 1 : final ? fieldPlace(board.view(final), id) : undefined;
      if (at) return { t, kind: at === 1 ? "won" : "done", big: at === 1 ? "Won" : ordinal(at) };
      const status = tournamentStatus(atlas, t, now);
      if (status === "upcoming" && !mine.some((m) => m.status !== "scheduled"))
        return { t, kind: "later", big: times.date(`${t.start}T12:00:00Z`), small: "Starts" };
      // Results of two sides; a field of many has no won or lost.
      const finished = mine.filter((m) => m.status === "finished" && m.sides.length === 2);
      const names = [plain(t.name), plain(t.short)];
      const before = older.filter((p) => names.includes(plain(p.event)));
      const count = (result: boolean) =>
        finished.filter((m) => didWin(m, id) === result).length +
        before.filter((p) => p.won === result).length;
      const won = count(true);
      const lost = count(false);
      // One result of several would read as the whole record: with one hidden, none is told.
      const part = mine.some((m) => m.status === "finished" && m.veiled);
      const record =
        !part && finished.length + before.length
          ? chess
            ? `${points(finished, id)}/${finished.length}`
            : `${won}–${lost}`
          : undefined;
      if (status === "completed") return { t, kind: "done", big: record ?? "Played" };
      const live = mine.some((m) => m.status === "live");
      const ahead = mine.find((m) => m.status === "scheduled");
      const day = ahead ? times.day(ahead.scheduledAt, now) : "";
      // A record of an event still going on; that it is on now is said beside its days.
      if (record) return { t, kind: "now", big: record, small: "So far", live };
      if (live) return { t, kind: "now", big: "", small: "Playing now", live };
      return ahead
        ? {
            t,
            kind: "now",
            big: day,
            small: mine.some((m) => m.status === "finished") ? "Next match" : "First match",
          }
        : { t, kind: "now", big: "", small: "Under way" };
    });
  const order = { now: 0, later: 1, won: 2, done: 2 } as const;
  return lines.sort(
    (a, b) =>
      order[a.kind] - order[b.kind] ||
      Number(!!b.live) - Number(!!a.live) ||
      (a.kind === "later" ? a.t.start.localeCompare(b.t.start) : b.t.end.localeCompare(a.t.end)),
  );
}

const SHORT_DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** An event's days: "12–18 Oct", "28 Sept – 8 Nov", with the year where it is not this one. */
export function daysOf(start: string, end: string, now: number): string {
  const a = new Date(`${start}T12:00:00Z`);
  const b = new Date(`${end}T12:00:00Z`);
  const year = new Date(now).getUTCFullYear();
  const tail = b.getUTCFullYear() === year ? "" : ` ${b.getUTCFullYear()}`;
  if (start === end) return SHORT_DAY.format(a) + tail;
  if (a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear())
    return `${a.getUTCDate()}–${SHORT_DAY.format(b)}${tail}`;
  return `${SHORT_DAY.format(a)} – ${SHORT_DAY.format(b)}${tail}`;
}

const MONTH = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });

/** The months of a stretch of days: "Aug 2026", "Aug–Sept 2026", "Dec 2025 – Jan 2026". */
export function monthsOf(start: string, end: string): string {
  const [a, b] = [new Date(`${start}T12:00:00Z`), new Date(`${end}T12:00:00Z`)];
  const till = `${MONTH.format(b)} ${end.slice(0, 4)}`;
  if (start.slice(0, 7) === end.slice(0, 7)) return till;
  return start.slice(0, 4) === end.slice(0, 4)
    ? `${MONTH.format(a)}–${till}`
    : `${MONTH.format(a)} ${start.slice(0, 4)} – ${till}`;
}
