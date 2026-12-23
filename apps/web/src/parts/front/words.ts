import { winnerOf } from "@bearing/domain";
import { fact, type FactIn } from "~/ui/facts";
import type { Board } from "~/view/board";
import type { MatchView } from "~/view/match";
import { chessNow } from "./figure";

/**
 * On a match's own page, under the series: the game being played with its own score in words
 * ("Anubis 9–7", "Game 4 goals 3–2", "Game 2 kills 12–8"), then where it stands ("round 17").
 */
export function pageUnder(view: MatchView, board: Board): FactIn[] {
  const { match, game } = view;
  const length =
    match.bestOf > 1
      ? view.discipline.id === "chess"
        ? `${match.bestOf} games`
        : `Best of ${match.bestOf}`
      : "";
  if (view.veiled) {
    // Of a field only who races, in the order of their names: the table under it is the result.
    const names = view.solo ? view.sides.flatMap((s) => (s.id ? [s.name] : [])) : [];
    const day = board.times.day(match.scheduledAt, board.now);
    return [
      names.length > 1 && names.length <= 8
        ? names.sort((x, y) => x.localeCompare(y)).join(", ")
        : "",
      view.live
        ? ""
        : match.status === "scheduled"
          ? day
          : `${day}, ${board.times.clock(match.scheduledAt)}`,
      length,
    ].filter(Boolean);
  }
  if (view.live) {
    const now = chessNow(view);
    if (now)
      return [now.better && now.better !== "Level" ? now.toMove : "", now.move].filter(Boolean);
    const where = view.status.replace(/^Live( · )?/, "");
    const parts = where.split(" · ");
    // The status names the game again ("game 4 · 27:12"): it is said once, by its label.
    if (/^(game|map) \d+$/i.test(parts[0] ?? "")) parts.shift();
    const scores = game?.scores?.join("–");
    // "Game 4 3–2" would run two figures together: what they count stands between.
    const counts = { lol: "kills", "rocket-league": "goals" }[view.discipline.id as string];
    const inner = game
      ? [game.label, scores && counts ? `${counts} ${scores}` : scores].filter(Boolean).join(" ")
      : "";
    return [fact.lead(inner), parts.join(" · ")];
  }
  if (match.status === "finished") {
    const w = winnerOf(match);
    // The score itself stands right over it.
    const result =
      view.solo || view.sides.length !== 2
        ? ""
        : w === "draw"
          ? "Drawn"
          : typeof w === "number"
            ? `${view.sides[w]?.name ?? ""} won`
            : "";
    return [
      fact.lead(result),
      `${board.times.day(match.scheduledAt, board.now)}, ${board.times.clock(match.scheduledAt)}`,
    ];
  }
  return [board.times.day(match.scheduledAt, board.now), length];
}

/**
 * What stands under the figure: where the game is, when it was, or when it will be, with how long
 * unless the line over the names says that (`length`).
 */
export function under(view: MatchView, board: Board, length = true): FactIn[] {
  const { match } = view;
  if (view.live) {
    const where = view.status.replace(/^Live( · )?/, "");
    // A single game of chess leads with its move count: the line under it says the round instead.
    if (view.headline.length === 1 && view.headline[0]?.toLowerCase() === where.toLowerCase())
      // (Not where the line over the names already says it.)
      return [view.subs[1] && view.subs[1] !== view.where ? view.subs[1] : ""];
    const label = view.discipline.id === "cs2" ? view.game?.label : undefined;
    // Where nothing more is known of a map than which it is, it is said once.
    return [fact.lead(label), label?.toLowerCase() === where.toLowerCase() ? undefined : where];
  }
  if (match.status === "finished")
    return [
      `${board.times.day(match.scheduledAt, board.now)}, ${board.times.clock(match.scheduledAt)}`,
    ];
  return [
    board.times.day(match.scheduledAt, board.now),
    length ? fact.bo(match.bestOf, view.discipline.id) : null,
  ];
}
