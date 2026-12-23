import { seriesScore } from "../derive.ts";
import type { Match, OfficialStanding } from "../model.ts";
import type { TableRow } from "./types.ts";
import { byTime, paired, sidesOf } from "./units.ts";

export function tableOf(matches: Match[], field: string[], team: boolean): TableRow[] {
  const rows = new Map<string, TableRow>(
    field.map((id) => [
      id,
      {
        competitorId: id,
        rank: 0,
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        points: 0,
        gamesFor: 0,
        gamesAgainst: 0,
        results: [],
      },
    ]),
  );
  for (const m of matches.filter(paired).sort(byTime)) {
    const [a, b] = sidesOf(m).map((id) => rows.get(id)!);
    if (!a || !b) continue;
    if (m.status !== "finished" || m.veiled) {
      const result =
        m.veiled && m.status === "finished" ? "hidden" : m.status === "live" ? "live" : "next";
      a.results.push({ matchId: m.id, opponent: b.competitorId, result });
      b.results.push({ matchId: m.id, opponent: a.competitorId, result });
      continue;
    }
    const [sa = 0, sb = 0] = seriesScore(m);
    for (const [row, other, mine, theirs] of [
      [a, b, sa, sb],
      [b, a, sb, sa],
    ] as const) {
      row.played++;
      row.gamesFor += mine;
      row.gamesAgainst += theirs;
      const result = mine > theirs ? "W" : mine < theirs ? "L" : "D";
      if (result === "W") row.wins++;
      else if (result === "L") row.losses++;
      else row.draws++;
      // A single game counts what it gave; a match of several counts as won, drawn or lost.
      const points = team
        ? result === "W"
          ? 1
          : 0
        : m.bestOf === 1 || m.games.some((g) => g.points)
          ? mine
          : result === "W"
            ? 1
            : result === "D"
              ? 0.5
              : 0;
      row.points += points;
      row.results.push({ matchId: m.id, opponent: other.competitorId, result, points });
    }
  }
  const list = [...rows.values()];
  const diff = (r: TableRow) => r.gamesFor - r.gamesAgainst;
  // Level rows are told apart by what the matches between them say least about: for teams the
  // games won and lost; for players nothing more, and they share a place.
  const net = (r: TableRow) => (team ? r.wins - r.losses : r.points);
  const order = (x: TableRow, y: TableRow) =>
    net(y) - net(x) || (team ? y.wins - x.wins || diff(y) - diff(x) : 0);
  list.sort((x, y) => order(x, y) || y.wins - x.wins);
  list.forEach((r, i) => {
    const above = list[i - 1];
    r.rank = above && order(above, r) === 0 ? above.rank : i + 1;
  });
  return list;
}

/**
 * The rows of a table with the organiser's points, games played and places put in, in the
 * organiser's order. Only where the table is the organiser's whole field: a group of a larger
 * event is not ranked by the event's table.
 */
export function officialRows(
  rows: TableRow[],
  standings: OfficialStanding[] | undefined,
  over: boolean,
): TableRow[] | undefined {
  if (!standings?.length) return undefined;
  const line = new Map(standings.map((s) => [s.competitorId, s]));
  if (!rows.every((r) => line.has(r.competitorId))) return undefined;
  // The table is read less often than the games: what was won since it was read counts on.
  let behind = false;
  const out = rows.map((r) => {
    const s = line.get(r.competitorId)!;
    const since = r.results
      .filter((x) => x.result === "W" || x.result === "D" || x.result === "L")
      .slice(s.played);
    if (since.length) behind = true;
    const points = since.reduce((sum, x) => sum + (x.points ?? 0), s.score);
    return { ...r, points, played: Math.max(s.played, r.played), rank: s.rank ?? 0 };
  });
  // Its places are of the round it was read after.
  if (behind) for (const r of out) r.rank = 0;
  out.sort((x, y) => (x.rank || Infinity) - (y.rank || Infinity) || y.points - x.points);
  // A source that gives no places yet: level on points share one.
  out.forEach((r, i) => {
    const above = out[i - 1];
    // While rounds are still to be played nothing has been decided on a tie-break either.
    if (r.rank && (over || above?.points !== r.points)) return;
    r.rank = above && above.points === r.points ? above.rank : i + 1;
  });
  return out;
}

/** Groups in which everyone meets everyone: the connected parts of who plays whom. */
export function groupsOf(
  matches: Match[],
  field: string[],
): { field: string[]; times: number }[] | undefined {
  const games = matches.filter(paired);
  if (!games.length) return undefined;
  const root = new Map(field.map((id) => [id, id]));
  const find = (id: string): string => {
    let r = id;
    while (root.get(r) !== r) r = root.get(r)!;
    root.set(id, r);
    return r;
  };
  const met = new Map<string, number>();
  for (const m of games) {
    const [a, b] = sidesOf(m) as [string, string];
    root.set(find(a), find(b));
    const key = [a, b].sort().join("|");
    met.set(key, (met.get(key) ?? 0) + 1);
  }
  const groups = new Map<string, string[]>();
  for (const id of field) groups.set(find(id), [...(groups.get(find(id)) ?? []), id]);
  const out: { field: string[]; times: number }[] = [];
  for (const ids of groups.values()) {
    if (ids.length < 3) return undefined;
    const counts: number[] = [];
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++)
        counts.push(met.get([ids[i]!, ids[j]!].sort().join("|")) ?? 0);
    const times = counts[0] ?? 0;
    if (!times || counts.some((c) => c !== times)) return undefined;
    out.push({ field: ids, times });
  }
  return out;
}
