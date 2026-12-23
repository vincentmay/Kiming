import { fieldPlaces, winnerOf } from "./derive.ts";
import { ordinal } from "./format.ts";
import type { Match, Stage, Tournament, World } from "./model.ts";

/**
 * Watch later: results a viewer keeps from themselves until they have seen the match. A mark is
 * the viewer's own, kept on their device or in their account, and never reaches anyone else.
 *
 * A match marked by itself is kept back whatever its state. A team, a player or an event marked
 * keeps back every match of theirs that was not over yet when the mark was set: the ones still
 * to come, the ones being played, and those that had begun or were due but had not finished.
 * The results the viewer could already have seen stay as they are.
 */
export interface Mark {
  kind: "match" | "team" | "player" | "tournament";
  id: string;
  /** When the mark was set, as an instant. */
  since: string;
  /**
   * A team, player or event: its matches that were due or under way but not over when the mark
   * was set. They are kept back with the ones still to come.
   */
  open?: string[];
  /** A match: seen, though a mark on its team or its event would keep it back. */
  watched?: boolean;
}

/** Whether a mark on a team, a player or an event reaches this match at all. */
export function reaches(
  mark: Pick<Mark, "kind" | "id">,
  match: Pick<Match, "id" | "tournamentId" | "sides">,
): boolean {
  if (mark.kind === "match") return mark.id === match.id;
  if (mark.kind === "tournament") return match.tournamentId === mark.id;
  return match.sides.some((s) => s.competitorId === mark.id);
}

/**
 * Which results the viewer hides by choice, beside their marks: every match, or those touching
 * what they follow. A result it covers is hidden once the match has begun, until the viewer
 * marks the match as watched.
 */
export type Covers = (match: Match) => boolean;

/**
 * What the viewer's marks alone say of a match's result: kept back (true), seen (false: a match
 * marked as watched, whatever else reaches it), or nothing (undefined).
 */
function marked(
  marks: Mark[],
  match: Pick<Match, "id" | "tournamentId" | "sides" | "status" | "scheduledAt">,
): boolean | undefined {
  let hidden: boolean | undefined;
  for (const mark of marks) {
    if (!reaches(mark, match)) continue;
    if (mark.kind === "match") {
      if (mark.watched) return false;
      hidden = true;
    } else if (
      match.status !== "finished" ||
      match.scheduledAt > mark.since ||
      mark.open?.includes(match.id)
    ) {
      hidden = true;
    }
  }
  return hidden;
}

/** Whether the viewer's marks keep this match's result from them. Needs only the schedule. */
export function keepsBack(
  marks: Mark[],
  match: Pick<Match, "id" | "tournamentId" | "sides" | "status" | "scheduledAt">,
): boolean {
  return marked(marks, match) === true;
}

/** Whether the viewer's marks, or what they hide by choice, keep this match's result from them. */
export function hides(marks: Mark[], match: Match, covers?: Covers): boolean {
  return marked(marks, match) ?? (!!covers && begun(match) && covers(match));
}

/**
 * The matches of a team, a player or an event that are due or under way at `now` but not over:
 * kept with a new mark, so that their results are kept back when they come in.
 */
export function openAt(matches: Match[], mark: Pick<Mark, "kind" | "id">, now: string): string[] {
  return matches
    .filter((m) => reaches(mark, m) && m.status !== "finished" && m.scheduledAt <= now)
    .map((m) => m.id)
    .slice(0, 50);
}

/** The world as the viewer sees it, and why each match in it is kept back. */
export interface Veiled {
  world: World;
  /**
   * Every match kept back, with the matches marked that keep it back: itself where it is marked,
   * or the earlier matches whose winners or losers it is played by.
   */
  causes: Map<string, string[]>;
}

/** Whether anything of a match has happened yet: a game begun, or the match itself. */
function begun(m: Match): boolean {
  return m.status !== "scheduled" || m.games.some((g) => g.status !== "scheduled");
}

/** What a match is called in a placeholder: "Semifinal 2", "Final". */
function labelOf(t: Tournament | undefined, m: Match): string {
  const stage = t?.stages.find((s) => s.id === m.stageId);
  const round = stage?.rounds.find((r) => r.matchIds.includes(m.id));
  if (!round) return "an earlier match";
  if (round.matchIds.length < 2) return round.name;
  return `${round.name.replace(/s$/, "")} ${round.matchIds.indexOf(m.id) + 1}`;
}

/** The world without the places of the events asked for that have no match in it. */
function withoutPlaces(world: World, of: (t: Tournament) => boolean): World {
  const played = new Set(world.matches.map((m) => m.tournamentId));
  let some = false;
  const tournaments = world.tournaments.map((t) => {
    if (played.has(t.id) || !t.placements?.some((p) => p.competitorIds.length) || !of(t)) return t;
    some = true;
    return {
      ...t,
      placements: t.placements.map((p) => ({
        ...p,
        competitorIds: [],
        withheld: p.competitorIds.length + (p.withheld ?? 0),
      })),
      standings: undefined,
      teams: undefined,
      blurb: undefined,
    };
  });
  return some ? { ...world, tournaments } : world;
}

/**
 * The world with the viewer's marks applied, as one change that every screen reads. A match kept
 * back keeps its state (to come, live, over) and loses its games, its score and who won it. What
 * follows from its result goes with it:
 * - a later match one of its sides was sent to by it is kept back too once it has begun, and so
 *   on down the bracket, up to a match the viewer has watched. With `teams` its slot there shows
 *   again whom it waits for ("Winner of Semifinal 1", and in `maybe` who that can be); without,
 *   it names who plays, as any broadcast does;
 * - an event with a result kept back keeps back the places of whoever played in it, the
 *   organiser's own tables, which count every result, and the source's line about it, which
 *   often names the winner; its own count leaves the result out.
 *
 * `covers` hides, besides, the results of every match it says, once begun (a live score as well
 * as a final one), except those marked as watched.
 *
 * `coversEvent` hides the places of the events it says that have no match at hand: one over
 * for longer than matches are kept has a result all the same.
 *
 * `named` are matches that say who plays them all the same: the viewer asked for the names, and
 * the results that led there stay hidden.
 *
 * The world given is not changed. Without marks, or with none that reach anything, it comes
 * back as it was.
 */
export function veil(
  given: World,
  marks: Mark[],
  covers?: Covers,
  teams = true,
  coversEvent?: (t: Tournament) => boolean,
  named?: ReadonlySet<string>,
): Veiled {
  const causes = new Map<string, string[]>();
  if (!marks.length && !covers) return { world: given, causes };
  const world = coversEvent ? withoutPlaces(given, coversEvent) : given;
  const direct = world.matches.filter((m) => hides(marks, m, covers));
  if (!direct.length) return { world, causes };

  const byId = new Map(world.matches.map((m) => [m.id, m]));
  const events = new Map(world.tournaments.map((t) => [t.id, t]));
  const stageOf = (m: Match): Stage | undefined =>
    events.get(m.tournamentId)?.stages.find((s) => s.id === m.stageId);
  // The matches of each stage in the order they are played, read once.
  const stages = new Map<string, Match[]>();
  const played = (m: Match) => {
    const key = `${m.tournamentId}/${m.stageId}`;
    let list = stages.get(key);
    if (!list) {
      list = world.matches
        .filter((x) => x.tournamentId === m.tournamentId && x.stageId === m.stageId)
        .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
      stages.set(key, list);
    }
    return list;
  };
  // A stage that knocks out: told by its format, or where its source says only "rounds", by
  // nobody who lost a match playing again in it.
  const knocks = new Map<string, boolean>();
  const knockout = (m: Match): boolean => {
    const key = `${m.tournamentId}/${m.stageId}`;
    const known = knocks.get(key);
    if (known !== undefined) return known;
    const format = stageOf(m)?.format;
    let out =
      format === "single-elim" ||
      format === "double-elim" ||
      format === "cup" ||
      played(m).some((x) => x.next);
    if (!out && format === "rounds") {
      const list = played(m);
      const after = (x: Match, id: string) =>
        list.some(
          (y) => y.scheduledAt > x.scheduledAt && y.sides.some((s) => s.competitorId === id),
        );
      let on = false;
      out = list.every((x) => {
        const w = x.sides.length === 2 ? winnerOf(x) : undefined;
        if (typeof w !== "number") return true;
        const lost = x.sides[1 - w]?.competitorId;
        const won = x.sides[w]?.competitorId;
        if (won && after(x, won)) on = true;
        return !lost || !after(x, lost);
      });
      out &&= on;
    }
    knocks.set(key, out);
    return out;
  };
  // Where a side of a finished match went next: the match its source links, or in a stage that
  // knocks out, the next match it played there. Sources often link the winner only.
  const nextFor = (m: Match, id: string, won: boolean): Match | undefined => {
    const to = won ? m.next?.winner : m.next?.loser;
    const f = to ? byId.get(to) : undefined;
    if (f?.sides.some((s) => s.competitorId === id)) return f;
    if (!knockout(m)) return undefined;
    return played(m).find(
      (x) => x.scheduledAt > m.scheduledAt && x.sides.some((s) => s.competitorId === id),
    );
  };
  // Who went where from a finished match, and what to call the place they left.
  const sent = (m: Match): { id: string; won: boolean; says: string }[] => {
    const label = labelOf(events.get(m.tournamentId), m);
    if (m.sides.length === 2) {
      const w = winnerOf(m);
      if (typeof w !== "number") return [];
      return m.sides.flatMap((s, i) =>
        s.competitorId
          ? [
              {
                id: s.competitorId,
                won: i === w,
                says: `${i === w ? "Winner" : "Loser"} of ${label}`,
              },
            ]
          : [],
      );
    }
    const through = stageOf(m)?.rules?.advancePerMatch ?? 1;
    return fieldPlaces(m).flatMap(({ index, place }) => {
      const id = m.sides[index]?.competitorId;
      return id ? [{ id, won: place <= through, says: `${label} · ${ordinal(place)}` }] : [];
    });
  };

  // A match the viewer has watched is shown as it is, and what led to it with it.
  const watched = new Set(marks.filter((k) => k.kind === "match" && k.watched).map((k) => k.id));
  /** The slots of later matches that a hidden result filled: by match, from which one. */
  const slots = new Map<string, Map<number, { from: Match; says: string }>>();
  const queue: Match[] = [];
  for (const m of direct) {
    causes.set(m.id, [m.id]);
    queue.push(m);
  }
  while (queue.length) {
    const m = queue.shift()!;
    if (m.status !== "finished") continue;
    const roots = causes.get(m.id)!;
    for (const { id, won, says } of sent(m)) {
      const f = nextFor(m, id, won);
      if (!f || watched.has(f.id)) continue;
      const at = f.sides.findIndex((s) => s.competitorId === id);
      if (at < 0) continue;
      if (teams && !named?.has(f.id)) {
        const filled = slots.get(f.id) ?? new Map<number, { from: Match; says: string }>();
        filled.set(at, { from: m, says });
        slots.set(f.id, filled);
      }
      if (!begun(f)) continue;
      const had = causes.get(f.id);
      causes.set(f.id, [...new Set([...(had ?? []), ...roots])]);
      if (!had) queue.push(f);
    }
  }

  // Everyone who may stand in a slot: both sides of the match before it, or, where one of those
  // is itself open, whoever may stand there.
  const mayBe = (m: Match): string[] =>
    m.sides.flatMap((s, i) => {
      const slot = slots.get(m.id)?.get(i);
      return slot ? mayBe(slot.from) : s.competitorId ? [s.competitorId] : [];
    });
  const sidesOf = (m: Match): Match["sides"] | undefined => {
    const open = slots.get(m.id);
    return (
      open &&
      m.sides.map((s, i) => {
        const slot = open.get(i);
        return slot
          ? { competitorId: null, placeholder: slot.says, maybe: [...new Set(mayBe(slot.from))] }
          : s;
      })
    );
  };

  // Whoever played a result kept back, by event: their places there are kept back too.
  const kept = new Map<string, Set<string>>();
  for (const id of causes.keys()) {
    const m = byId.get(id)!;
    if (m.status !== "finished") continue;
    const set = kept.get(m.tournamentId) ?? new Set<string>();
    for (const s of m.sides) if (s.competitorId) set.add(s.competitorId);
    kept.set(m.tournamentId, set);
  }

  // Lists of who takes part often come in the order they finished, which says it all.
  const nameOf = new Map(world.competitors.map((c) => [c.id, "handle" in c ? c.handle : c.name]));
  const byName = (x: string | null | undefined, y: string | null | undefined) =>
    (nameOf.get(x ?? "") ?? "~").localeCompare(nameOf.get(y ?? "") ?? "~");
  // Who sits for which team is no result; the teams' own table, which says it, is one.
  const seats = new Map<string, Map<string, string>>();
  for (const id of kept.keys()) {
    const t = events.get(id);
    const by = new Map<string, string>();
    for (const s of t?.standings ?? []) if (s.team) by.set(s.competitorId, s.team);
    for (const team of t?.teams ?? []) for (const p of team.playerIds) by.set(p, team.name);
    if (by.size) seats.set(id, by);
  }
  const matches = world.matches.map((whole) => {
    const by = whole.teams ? undefined : seats.get(whole.tournamentId);
    const teamed = by ? whole.sides.map((s) => by.get(s.competitorId ?? "")) : [];
    const m =
      teamed.length && teamed.every((x) => x) ? { ...whole, teams: teamed as string[] } : whole;
    const own = sidesOf(m);
    const hidden = causes.has(m.id);
    if (!own && !hidden) return m;
    const sides = own ?? m.sides;
    const next = {
      ...m,
      sides:
        hidden && begun(m) && sides.length > 2
          ? [...sides].sort((x, y) => byName(x.competitorId, y.competitorId))
          : sides,
    };
    const white = (m.games.find((g) => g.status === "live") ?? m.games[0])?.firstSide;
    return hidden
      ? {
          ...next,
          games: begun(m) ? [] : m.games,
          ranking: undefined,
          veiled: true,
          // The first game's recordings stay: where it begins says nothing of how it went.
          ...(begun(m) && m.games[0]?.vods?.length ? { replay: m.games[0].vods } : {}),
          ...(begun(m) && m.bestOf === 1 && white !== undefined ? { firstSide: white } : {}),
        }
      : next;
  });
  const tournaments = world.tournaments.map((t) => {
    const set = kept.get(t.id);
    if (!set) return t;
    return {
      ...t,
      participantIds: [...t.participantIds].sort(byName),
      placements: t.placements?.map((p) => {
        const ids = p.competitorIds.filter((id) => !set.has(id));
        const withheld = p.competitorIds.length - ids.length;
        return withheld ? { ...p, competitorIds: ids, withheld } : p;
      }),
      standings: undefined,
      teams: undefined,
      // A source's line on a finished event often says who won it.
      blurb: undefined,
    };
  });
  return { world: { ...world, matches, tournaments }, causes };
}
