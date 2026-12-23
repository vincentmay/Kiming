import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { Match } from "@bearing/domain";
import type { Board } from "~/view/board";
import type { MatchView } from "~/view/match";

/**
 * The tools on a tile, at the end of its foot: open the match, take it off the screen. By touch,
 * where they are always there, the tile itself leads to the game and from there to its page.
 */
export function TileTools({
  match,
  name,
  onHide,
  children,
}: {
  match: Match;
  name: string;
  onHide?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="wv-tools">
      {children}
      <Link
        to="/match/$matchId"
        params={{ matchId: match.id }}
        className="wv-tool"
        data-word="open"
        aria-label={`Open ${name}`}
      >
        Open
      </Link>
      {onHide ? (
        <button
          type="button"
          className="wv-tool"
          data-word=""
          onClick={onHide}
          aria-label={`Hide ${name}`}
        >
          Hide
        </button>
      ) : null}
    </div>
  );
}

export function nameOfView(view: MatchView): string {
  const [a, b] = view.sides;
  return a && b && !view.solo ? `${a.name} vs ${b.name}` : view.tournament.name;
}

export interface TileProps {
  match: Match;
  board: Board;
  onFocus: () => void;
  onHide?: () => void;
  /** The tile is small, in the rail beside a game in focus. */
  mini?: boolean;
}
