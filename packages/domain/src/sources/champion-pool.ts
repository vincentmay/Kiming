import { cargoUrl, quoted } from "./cargo.ts";

/**
 * The question to Leaguepedia for the champions a League player has played in a year for a team,
 * the eight most played, with games and wins. Kiming's edge asks it, and a browser itself only
 * where there is no edge (`origin`, which the wiki wants from another site's page).
 */
export function poolUrl(
  { handle, team, year }: { handle: string; team: string; year: number },
  origin?: "*",
): string {
  return cargoUrl({
    ...(origin && { origin }),
    tables: "ScoreboardPlayers",
    fields: { champion: "Champion", games: "COUNT(*)", wins: "SUM(PlayerWin='Yes')" },
    where: `Name=${quoted(handle)} AND Team=${quoted(team)} AND DateTime_UTC >= '${year}-01-01'`,
    group_by: "Champion",
    order_by: "COUNT(*) DESC",
    limit: "8",
  });
}
