import { type Match, type Player, playerTotals } from "@bearing/domain";
import type { Figures } from "~/parts/people/figures";
import type { Board } from "~/view/board";
import { FORM_FROM, formOf } from "~/view/form";
import { rankingLabel } from "~/view/ranking/systems";
import type { CareerSeason } from "./career-seasons";

type Figure = Parameters<typeof Figures>[0]["figs"][number];

/** The place in the game's ranking. A chess place is a place by the rating beside it, and says
    whose. */
export const rankFigure = (board: Board, player: Player, rank: number): Figure => ({
  value: `#${rank}`,
  label:
    player.discipline === "chess"
      ? "FIDE classical ranking"
      : rankingLabel(board.atlas, player.discipline),
  to: { discipline: player.discipline, at: player.id },
});

/** This year's season as Leaguepedia counts it whole: the matches at hand are often one series. */
export const seasonFigures = (season: CareerSeason): Figure[] => [
  { value: season.games, label: `Games in ${season.year}` },
  { value: `${Math.round((100 * season.wins) / season.games)}%`, label: "Won" },
  ...(season.kda !== undefined ? [{ value: season.kda.toFixed(1), label: "KDA" }] : []),
];

/** What the player did over the matches at hand. A few games add up to nothing: undefined. */
export function countedFigures(
  board: Board,
  player: Player,
  matches: Match[],
): Figure[] | undefined {
  const totals = playerTotals(matches, player.id);
  if (!totals) return [];
  if (totals.games < FORM_FROM) return undefined;
  const { unit } = board.atlas.discipline(player.discipline);
  // Over how many maps or games the figures are counted, said with the first of them: from the
  // first match at hand that says what the player did, not all time.
  const counted = matches.find((m) =>
    m.games.some((g) => g.lines?.some((l) => l.playerId === player.id)),
  );
  const since = counted
    ? `since ${board.times.date(counted.scheduledAt).replace(/^\S+ /, "")}`
    : "";
  const over = `${totals.games} ${totals.games === 1 ? unit.one : unit.many.toLowerCase()} ${since}`;
  const each = (n: number) => (n / Math.max(1, totals.games)).toFixed(1);
  if (totals.goals !== undefined)
    return [
      { value: totals.goals, label: `Goals in ${over}` },
      { value: totals.saves!, label: "Saves" },
      { value: totals.score!, label: `Score a ${unit.one}` },
    ];
  if (totals.rating !== undefined)
    return [
      { value: totals.rating.toFixed(2), label: "Map rating, 1.00 is average" },
      { value: each(totals.kills), label: `Kills a ${unit.one}, ${since}` },
      { value: each(totals.deaths), label: `Deaths a ${unit.one}` },
      ...(totals.adr !== undefined
        ? [{ value: Math.round(totals.adr), label: "Damage a round" }]
        : []),
    ];
  // League and Dota 2 never lead with one number (P2): what was counted, each named.
  if (player.discipline === "lol" || player.discipline === "dota2")
    return [
      { value: totals.kills, label: `Kills in ${over}` },
      { value: totals.deaths, label: "Deaths" },
      { value: totals.assists, label: "Assists" },
      {
        value: ((totals.kills + totals.assists) / Math.max(1, totals.deaths)).toFixed(1),
        label: "KDA",
      },
    ];
  const form = formOf(matches, player.id, unit.many.toLowerCase());
  return [
    ...(form ? [{ value: form.value, label: `KDA over ${over}` }] : []),
    { value: totals.kills, label: "Kills" },
    { value: totals.deaths, label: "Deaths" },
  ];
}
