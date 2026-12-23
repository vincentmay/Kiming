import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
} from "lucide-react";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { Ping } from "~/ui/ping";
import { BoardMenu } from "./board-menu";
import type { Walk } from "./walk";

/** The board that the keyboard speaks to: the one last touched, or the first on the page. */
let spoken: symbol | undefined;

/** The arrow keys walk through the game, F turns the board. Returns what to do when it is touched. */
export function useBoardKeys(walk: Walk, turnBoard: () => void): () => void {
  const me = useRef(Symbol("board"));
  useEffect(() => {
    const mine = me.current;
    spoken ??= mine;
    return () => {
      if (spoken === mine) spoken = undefined;
    };
  }, []);
  const keys = useRef({ walk, turnBoard });
  keys.current = { walk, turnBoard };
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (spoken !== me.current || event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      const { walk, turnBoard } = keys.current;
      const at = target?.closest(".bx-chess-main, .bx-chess-keys");
      if (event.key === "ArrowLeft") walk.step(-1);
      else if (event.key === "ArrowRight") walk.step(1);
      // Up and Down scroll the page as everywhere, unless the board itself is being used.
      else if (at && event.key === "ArrowUp") walk.go(0);
      else if (at && event.key === "ArrowDown") walk.go(walk.plies.length);
      else if (event.key === "f") turnBoard();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);
  return () => {
    spoken = me.current;
  };
}

function Key({
  name,
  main,
  ...button
}: { name: string; main?: boolean } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label={name}
      title={name}
      data-main={main ? "" : undefined}
      {...button}
    />
  );
}

/** The keys under the board: through the game, the board turned, its settings, back to live. */
export function BoardKeys({
  walk,
  live,
  turned,
  onTurn,
  pgn,
}: {
  walk: Walk;
  live: boolean;
  turned: boolean;
  onTurn: () => void;
  /** The game as text, to copy. */
  pgn: () => string;
}) {
  const { plies, own, base, played, playing, atEnd, go, step } = walk;
  const [menu, setMenu] = useState(false);
  const behind = plies.length - base;
  return (
    <div className="bx-chess-keys">
      <Key name="To the start" onClick={() => go(0)} disabled={played === 0}>
        <SkipBack size={15} />
      </Key>
      <Key name="One move back" onClick={() => step(-1)} disabled={played === 0}>
        <ChevronLeft size={19} />
      </Key>
      <Key name={playing ? "Pause" : "Play the game through"} onClick={walk.togglePlay} main>
        {playing ? <Pause size={15} /> : <Play size={15} />}
      </Key>
      <Key
        name="One move on"
        onClick={() => step(1)}
        disabled={own ? own.at >= own.plies.length : behind <= 0}
      >
        <ChevronRight size={19} />
      </Key>
      {/* In a game being played the way to its latest move is "Back to live", in words. */}
      {live ? null : (
        <Key name="To the end" onClick={() => go(plies.length)} disabled={atEnd}>
          <SkipForward size={15} />
        </Key>
      )}
      <span className="bx-chess-keys-gap" />
      <Key name="Turn the board" onClick={onTurn} aria-pressed={turned}>
        <ArrowUpDown size={15} />
      </Key>
      <Key
        name="Board, pieces and engine"
        onClick={() => setMenu((on) => !on)}
        data-menu=""
        aria-expanded={menu}
      >
        <SlidersHorizontal size={15} />
      </Key>
      {menu ? <BoardMenu fen={walk.fen} pgn={pgn} onClose={() => setMenu(false)} /> : null}
      {live ? (
        <button
          type="button"
          className="bx-chess-live"
          data-with={atEnd ? "" : undefined}
          onClick={() => go(plies.length)}
          aria-label={
            atEnd
              ? `Following the game as it is played, ${walk.toMove ? "Black" : "White"} to move`
              : "Back to the live move"
          }
        >
          <Ping />
          {atEnd ? (
            "Live"
          ) : (
            <>
              Back to live
              {behind > 0 ? <span className="bx-hush">+{behind}</span> : null}
            </>
          )}
        </button>
      ) : null}
    </div>
  );
}
