import type { ReactNode } from "react";
import { formatPoints, seriesScore } from "@bearing/domain";
import { said } from "~/parts/chess/judge";
import { Later, Score } from "~/parts/score/score";
import { fact, type FactIn } from "~/ui/facts";
import { Tick } from "~/ui/tick";
import type { Board } from "~/view/board";
import type { MatchView } from "~/view/match";
import { roundNamed } from "~/view/rounds";
import { prefsNow } from "~/viewer/prefs";

/** A single game of chess being played: the game itself is the match. */
export function chessNow(view: MatchView) {
  const { match, game } = view;
  if (view.discipline.id !== "chess" || match.bestOf > 1 || !game?.chess) return undefined;
  // The moves played say whose turn it is, as the board and its list show; the position a
  // source sends can lag a move behind them.
  const played = game.moves?.length;
  const black = played ? played % 2 === 1 : game.chess.fen.split(" ")[1] === "b";
  // Without the engine nothing judges: not the board, and not the card over it.
  const pawns = prefsNow().engine ? (game.chess.eval ?? game.evals?.at(-1)) : undefined;
  return {
    toMove: `${black ? "Black" : "White"} to move`,
    better: pawns === undefined ? undefined : said(pawns),
    move: `Move ${played ? Math.floor(played / 2) + 1 : game.chess.move}`,
  };
}

/**
 * On a match's own page the large figure is always the series (maps or games won), whatever the
 * game; the one being played is said under it in words. A single game leads with its own state.
 */
function headOf(view: MatchView, page: boolean): string[] {
  const { match } = view;
  if (view.solo || view.sides.length !== 2) return view.headline;
  const now = page ? chessNow(view) : undefined;
  if (now) return [now.better && now.better !== "Level" ? now.better : now.toMove];
  if (!page && !view.live) return view.headline;
  if (match.bestOf > 1 && view.discipline.id !== "chess")
    return seriesScore(match).map(formatPoints);
  return view.headline;
}

/** The score, the time of the start, or a word, with what kind it is for the size it is set in. */
export function figure(
  view: MatchView,
  board: Board,
  page = false,
): { kind?: "time" | "words"; node: ReactNode } {
  const { match } = view;
  if (match.status === "scheduled" && !view.resumes)
    return { kind: "time", node: board.times.clock(match.scheduledAt) };
  // The chess board under this card has the way to show it in its place.
  if (view.veiled && page && view.discipline.id === "chess" && !view.solo)
    return { kind: "words", node: "Hidden" };
  if (view.veiled) return { kind: "words", node: <Later size="l" id={match.id} /> };
  const head = headOf(view, page);
  if (head.length === 2) {
    // While it is played, a number that changes rises into place.
    const part = (text: string | undefined) => (view.live ? <Tick>{text ?? ""}</Tick> : text);
    return {
      node: (
        <>
          {part(head[0])}
          <i>:</i>
          {part(head[1])}
        </>
      ),
    };
  }
  if (page && head !== view.headline) return { kind: "words", node: <Tick>{head[0] ?? ""}</Tick> };
  return { kind: "words", node: <Score view={view} times={board.times} /> };
}

/**
 * A cup round of a field being raced, on its own page: who leads and what they need, then the
 * round and how many go through ("Top 2 go to the Semifinals").
 */
export function cupNow(
  view: MatchView,
  board: Board,
): { head: string; line: FactIn[] } | undefined {
  const { match } = view;
  const cup = view.game?.cup;
  const lead = view.standings[0];
  if (!view.live || view.veiled || !cup || !lead) return undefined;
  const through = view.tournament.stages.find((s) => s.id === match.stageId)?.rules
    ?.advancePerMatch;
  const next = match.next?.winner ? board.atlas.match(match.next.winner) : undefined;
  const to = next ? roundNamed(board.atlas, next)?.name : undefined;
  return {
    head: `${lead.side.name} ${lead.finalist ? "on match point" : "leads"}`,
    // What match point means stands with the table under it.
    line: [
      fact.lead(`${lead.points} points`),
      `Round ${cup.round}`,
      through ? `Top ${through} go${through === 1 ? "es" : ""} to the ${to ?? "next round"}` : "",
    ],
  };
}
