import { Atlas, type Discipline } from "@bearing/domain";
import { Check, Plus, X } from "lucide-react";
import { useState } from "react";
import { useAtlas, useFollow } from "~/data/world/atlas";
import { usePickInSight } from "~/parts/rows/match-row";
import { GameIcon } from "~/parts/marks/game";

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
}: {
  games: Discipline[];
  game: string | undefined;
  onPick: (game: string | undefined) => void;
}) {
  const picked = games.find((d) => d.id === game);
  // My games come first, in the order they always have; then the rest. The order is the one
  // the page opened with: a game added just now moves up on the next visit, not under a finger.
  const atlas = useAtlas();
  const [mine] = useState(
    () => new Set(atlas.world.follows.filter((f) => f.kind === "discipline").map((f) => f.id)),
  );
  const bar = usePickInSight(game ?? "all");
  const ordered = [...games].sort((a, b) => Number(!mine.has(a.id)) - Number(!mine.has(b.id)));
  return (
    <div className="bx-games-bar">
      <div className="bx-picks bx-games" role="group" aria-label="Show one game" ref={bar}>
        <button type="button" aria-pressed={!game} onClick={() => onPick(undefined)}>
          All games
        </button>
        {ordered.map((d) => (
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
      </div>
      {/* One game picked: the row above only narrows the page. Keeping the game is another
        thing, and so it is a button of its own that says what it does. */}
      {picked ? <KeepGame game={picked} /> : null}
    </div>
  );
}

/** "Add CS2 to My games" under the row of games, once one is picked. */
function KeepGame({ game }: { game: Discipline }) {
  const [on, toggle] = useFollow({ kind: "discipline", id: game.id });
  return (
    <button
      type="button"
      className="bx-games-keep"
      aria-pressed={on}
      aria-label={on ? `Remove ${game.name} from My games` : `Add ${game.name} to My games`}
      onClick={toggle}
    >
      {on ? <X size={15} aria-hidden /> : <Plus size={15} aria-hidden />}
      {on ? `Remove ${game.short} from My games` : `Add ${game.short} to My games`}
    </button>
  );
}

/**
 * A game in My games, or not: a chip with a check or a plus. A game is interest, not news: its
 * matches and events come first everywhere, and it sends no alerts (a team, a player or an
 * event is followed with the star, and that is news). `named` writes the game's name, short
 * or in full, beside its mark, where nothing around the chip says which game it is; otherwise "My games".
 * In My games it is the filled chip, as whatever is chosen is.
 */
export function FollowGame({
  game,
  named = false,
}: {
  game: Discipline;
  named?: boolean | "full";
}) {
  const [on, toggle] = useFollow({ kind: "discipline", id: game.id });
  return (
    <button
      type="button"
      className="bx-games-follow"
      aria-pressed={on}
      aria-label={on ? `Remove ${game.name} from My games` : `Add ${game.name} to My games`}
      title={on ? "In My games: its matches come first" : "Add to My games"}
      onClick={toggle}
    >
      {on ? <Check size={15} aria-hidden /> : <Plus size={15} aria-hidden />}
      <GameIcon game={game.id} size={16} />
      {named === "full" ? game.name : named ? game.short : "My games"}
    </button>
  );
}

/** In My games or not, on a game's top card: drawn as the Follow button of a team's. */
export function MyGamesButton({ game }: { game: Discipline }) {
  const [on, toggle] = useFollow({ kind: "discipline", id: game.id });
  return (
    <button
      type="button"
      className="bx-btn bx-pp-follow"
      data-k="quiet"
      aria-pressed={on}
      aria-label={on ? `Remove ${game.name} from My games` : `Add ${game.name} to My games`}
      title={on ? "In My games: its matches come first" : "Add to My games"}
      onClick={toggle}
    >
      {on ? <Check size={17} aria-hidden /> : <Plus size={17} aria-hidden />}
      <span className="bx-pp-fl">{on ? "In My games" : "Add to My games"}</span>
    </button>
  );
}

/** Every game, each in My games or not in one tap. */
export function GameFollows({ games, full = false }: { games: Discipline[]; full?: boolean }) {
  return (
    <div className="bx-picks bx-games bx-games-all" role="group" aria-label="My games">
      {games.map((d) => (
        <FollowGame key={d.id} game={d} named={full ? "full" : true} />
      ))}
    </div>
  );
}
