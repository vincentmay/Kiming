import { type Match, playerTotals } from "@bearing/domain";

/**
 * A player's lines added up over the matches at hand. The totals (how many maps, the map rating,
 * kills, deaths and assists) are `playerTotals`', as on the player's page and in the roster, so
 * that one player has one figure everywhere; a map still being played does not count yet.
 */
export function statsOf(matches: Match[], id: string) {
  const totals = playerTotals(matches, id);
  if (!totals) return undefined;
  const games = totals.games;
  let decided = 0;
  let won = 0;
  let share = 0;
  let shareGames = 0;
  let minutes = 0;
  let cs = 0;
  let gold = 0;
  let damage = 0;
  let goals = 0;
  let saves = 0;
  let shots = 0;
  let score = 0;
  let rlGames = 0;
  const pool = new Map<string, { games: number; won: number; key?: string; patch?: string }>();
  for (const m of matches)
    for (const g of m.games) {
      const line = g.lines?.find((l) => l.playerId === id);
      if (!line || g.status !== "finished") continue;
      if (typeof g.winner === "number") {
        decided++;
        if (g.winner === line.side) won++;
      }
      const team = (g.lines ?? [])
        .filter((l) => l.side === line.side)
        .reduce((s, l) => s + l.kills, 0);
      if (team > 0) {
        share += (line.kills + line.assists) / team;
        shareGames++;
      }
      if (g.clock && line.cs !== undefined && line.gold !== undefined) {
        minutes += g.clock / 60;
        cs += line.cs;
        gold += line.gold;
        damage += line.damage ?? 0;
      }
      if (line.goals !== undefined) {
        rlGames++;
        goals += line.goals;
        saves += line.saves ?? 0;
        shots += line.shots ?? 0;
        score += line.score ?? 0;
      }
      if (line.champion) {
        const pick = g.draft?.picks[line.side]?.find((c) => c.name === line.champion);
        const was = pool.get(line.champion) ?? { games: 0, won: 0 };
        pool.set(line.champion, {
          games: was.games + 1,
          won: was.won + (g.winner === line.side ? 1 : 0),
          key: was.key ?? pick?.key,
          patch: was.patch ?? g.draft?.patch,
        });
      }
    }
  const per = (n: number) => n / games;
  return {
    games,
    decided,
    won,
    kda: (totals.kills + totals.assists) / Math.max(1, totals.deaths),
    kills: per(totals.kills),
    deaths: per(totals.deaths),
    assists: per(totals.assists),
    kp: shareGames ? share / shareGames : undefined,
    csm: minutes ? cs / minutes : undefined,
    gpm: minutes ? gold / minutes : undefined,
    dpm: minutes && damage ? damage / minutes : undefined,
    goals: rlGames ? goals / rlGames : undefined,
    saves: rlGames ? saves / rlGames : undefined,
    shots: rlGames ? shots / rlGames : undefined,
    score: rlGames && score ? score / rlGames : undefined,
    adr: totals.adr,
    rating: totals.rating,
    pool: [...pool.entries()]
      .map(([name, p]) => ({ name, ...p }))
      .sort((x, y) => y.games - x.games || y.won - x.won)
      .slice(0, 5),
  };
}
