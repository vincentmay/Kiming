import { Atlas, type Discipline } from "@bearing/domain";
import { Check, Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useFollow } from "../lib/world";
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
  const picked = games.find((d) => d.id === game);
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
      {/* One game picked: following it is one more tap, at the very end of the row. */}
      {picked ? <FollowGame game={picked} /> : null}
    </div>
  );
}

/**
 * Follow a whole game, or stop: a chip that says which. `mark` puts the game's own mark in it,
 * where nothing else around it says which game this is.
 */
export function FollowGame({ game, mark = false }: { game: Discipline; mark?: boolean }) {
  const [on, toggle] = useFollow({ kind: "discipline", id: game.id });
  return (
    <button
      type="button"
      className="bx-games-follow"
      aria-pressed={on}
      aria-label={on ? `Stop following ${game.name}` : `Follow ${game.name}`}
      onClick={toggle}
    >
      {mark ? <GameIcon game={game.id} size={16} /> : null}
      {on ? <Check size={15} aria-hidden /> : <Plus size={15} aria-hidden />}
      {on
        ? mark
          ? game.short
          : `Following ${game.short}`
        : mark
          ? game.short
          : `Follow ${game.name}`}
    </button>
  );
}

/** Every game, each followed or not in one tap. */
export function GameFollows({ games }: { games: Discipline[] }) {
  return (
    <div className="bx-picks bx-games bx-games-all" role="group" aria-label="Follow a game">
      {games.map((d) => (
        <FollowGame key={d.id} game={d} mark />
      ))}
    </div>
  );
}
