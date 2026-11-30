import { Atlas, type Discipline } from "@bearing/domain";
import { type ReactNode, useState } from "react";
import { GameIcon } from "./ui";

/** The game the viewer narrowed Live and the schedule to, kept on this device. */
const GAME = "kiming.live.game";

/**
 * The one game the viewer wants to see, or none for all of them. It is the same choice on Live
 * and on the schedule: whoever follows only Counter-Strike says so once.
 */
export function useGame(): [string | undefined, (game: string | undefined) => void] {
  const [game, setGame] = useState<string | undefined>(() => {
    try {
      return localStorage.getItem(GAME) ?? undefined;
    } catch {
      return undefined;
    }
  });
  const pick = (next: string | undefined) => {
    setGame(next);
    try {
      if (next) localStorage.setItem(GAME, next);
      else localStorage.removeItem(GAME);
    } catch {
      // Not remembered: it still holds while the page is open.
    }
  };
  return [game, pick];
}

/** The same world with only one game's matches in it. */
export function onlyGame(atlas: Atlas, game: string): Atlas {
  return new Atlas({
    ...atlas.world,
    matches: atlas.world.matches.filter(
      (m) => atlas.tournament(m.tournamentId)?.discipline === game,
    ),
  });
}

/** A row of games to narrow a page to: all of them, or one, each with its mark. */
export function GamePicks({
  games,
  game,
  onPick,
  children,
}: {
  games: Discipline[];
  game: string | undefined;
  onPick: (game: string | undefined) => void;
  /** What stands at the end of the row. */
  children?: ReactNode;
}) {
  return (
    <div className="bx-picks bx-games" role="group" aria-label="Game">
      <button type="button" aria-pressed={!game} onClick={() => onPick(undefined)}>
        All games
      </button>
      {games.map((d) => (
        <button
          type="button"
          key={d.id}
          aria-pressed={game === d.id}
          title={d.name}
          onClick={() => onPick(game === d.id ? undefined : d.id)}
        >
          <GameIcon game={d.id} size={16} />
          {d.short}
        </button>
      ))}
      {children}
    </div>
  );
}
