import { type Match, playerTotals } from "@bearing/domain";

/** A player's form from the matches Kiming has: a rating where the game has one, else KDA. */
export interface Form {
  value: string;
  label: string;
  /** What it is worked out from, in words. */
  title: string;
  /** Too few games to go by yet: shown, but quieter. */
  provisional?: boolean;
}

/** Games or maps from which a player's own figures are worth a line. */
export const FORM_FROM = 10;

export function formOf(matches: Match[], playerId: string, unit: string): Form | undefined {
  const totals = playerTotals(matches, playerId);
  // Over a handful of games a figure says who they last met, not how they play.
  if (!totals || totals.games < FORM_FROM) return undefined;
  const over = `${totals.games} ${totals.games === 1 ? unit.replace(/s$/, "") : unit}`;
  if (totals.rating !== undefined)
    return {
      value: totals.rating.toFixed(2),
      label: `Rating, ${over}`,
      title: `Average rating over the ${over} Kiming has`,
    };
  // Rocket League's lines count demolitions as kills: no KDA to speak of.
  if (totals.goals !== undefined) return undefined;
  const kda = (totals.kills + totals.assists) / Math.max(1, totals.deaths);
  return {
    value: kda.toFixed(1),
    label: `KDA, ${over}`,
    title: `Kills and assists for each death over the ${over} Kiming has: ${totals.kills} kills, ${totals.deaths} deaths, ${totals.assists} assists`,
  };
}
