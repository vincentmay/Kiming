import type { Atlas, Match, Player, Squad, Stint, Tenure } from "@bearing/domain";
import { teamSizeOf } from "@bearing/domain/predict";
import { positionOf } from "./position";
import { joinDated, startDay } from "./tenure";

export type Person = { stint: Stint; player: Player };

const POSITION_ORDER = ["top", "jungle", "mid", "bot", "support"];

/**
 * A team's people as they take the field: those who play, in the order of their positions;
 * those who wait behind them; and those who do not play at all. Where two hold one position,
 * the one with more games on record plays and the other waits.
 */
export function lineupOf(roster: Person[], matches: Match[]) {
  const staff = roster.filter((r) => /coach|manager|analyst/i.test(r.stint.role));
  const players = roster.filter((r) => !staff.includes(r));
  const games = new Map<string, number>();
  for (const m of matches)
    for (const g of m.games)
      for (const line of g.lines ?? [])
        if (line.playerId) games.set(line.playerId, (games.get(line.playerId) ?? 0) + 1);
  const at = (r: Person) => POSITION_ORDER.indexOf(positionOf(r.stint.role) ?? "");
  if (!players.some((r) => at(r) >= 0)) {
    // No positions to go by: more names than take the field, and whoever played the latest match
    // on record plays. Where no match says who did, nobody is called a substitute.
    const size = roster.length ? teamSizeOf(roster[0]!.player.discipline) : 0;
    const last = matches
      .filter((m) => m.status !== "scheduled")
      .map((m) => new Set(m.games.flatMap((g) => g.lines?.flatMap((l) => l.playerId ?? []) ?? [])))
      .map((ids) => players.filter((r) => ids.has(r.player.id)))
      .filter((on) => on.length === size)
      .at(-1);
    return players.length > size && last
      ? { playing: last, bench: players.filter((r) => !last.includes(r)), staff }
      : { playing: players, bench: [], staff };
  }
  const playing: Person[] = [];
  const bench: Person[] = [];
  for (const [index] of POSITION_ORDER.entries()) {
    const here = players
      .filter((r) => at(r) === index)
      .sort((x, y) => (games.get(y.player.id) ?? 0) - (games.get(x.player.id) ?? 0));
    playing.push(...here.slice(0, 1));
    bench.push(...here.slice(1));
  }
  // Someone whose position is not said is taken to play.
  playing.push(...players.filter((r) => at(r) < 0));
  return { playing, bench, staff };
}

/**
 * Who is in a team now. Where Leaguepedia keeps its squad (League), the squad decides: the
 * events' own source also lists whoever stood in for a day at an exhibition.
 */
export function peopleOf(atlas: Atlas, teamId: string, squad?: Squad | null): Person[] {
  const listed = atlas.roster(teamId);
  if (!squad) return listed;
  return squad.members.flatMap((m) => {
    const player = m.player ? atlas.player(m.player) : undefined;
    if (!player) return [];
    const had = listed.find((r) => r.player.id === player.id);
    const stint: Stint = {
      id: `squad-${m.page}`,
      playerId: player.id,
      teamId,
      role: m.role ?? "",
      ...(m.since && { from: m.since, fromBy: "leaguepedia" as const }),
    };
    return [{ player, stint: had ? { ...had.stint, role: m.role ?? had.stint.role } : stint }];
  });
}

/** Somebody the squad has, but not in its line-up: a substitute, someone inactive or on loan. */
export const onBench = (squad: Squad | null | undefined, id: string) =>
  !!squad?.members.some((m) => m.player === id && m.standing);

/**
 * The stretches of a team's history as the page draws them. A League player's stretch that the
 * records only show from their first day may be older: where Leaguepedia dates the player's
 * join earlier (the line-up's `from`), the stretch begins there.
 */
export function withStintDates(tenures: Tenure[], stints: Stint[], game: string): Tenure[] {
  if (game !== "lol") return tenures;
  return tenures.map((t) => {
    const stint = stints.find(
      (s) => s.playerId === t.player && s.teamId === t.team && !s.to && s.from,
    );
    const start = startDay(t);
    if (t.to || !stint?.from || joinDated(t) || (start && stint.from >= start)) return t;
    if (stint.fromBy && stint.fromBy !== "leaguepedia") return t;
    return { ...t, from: stint.from, fromBy: "leaguepedia" };
  });
}

/**
 * The stretches without those the squad does not know. One still open of somebody who is not in
 * the squad ended the day the squad says they left; a guest for a day at an exhibition, whom it
 * never had, was not in the team.
 */
export function membersOnly(tenures: Tenure[], squad: Squad | null): Tenure[] {
  if (!squad) return tenures;
  const here = new Set(squad.members.map((m) => m.player));
  return tenures.flatMap((t) => {
    if (t.to || here.has(t.player)) return [t];
    const left = squad.moves.find(
      (m) => m.player === t.player && (m.kind === "leave" || m.kind === "retire"),
    );
    return left ? [{ ...t, to: left.date }] : [];
  });
}
