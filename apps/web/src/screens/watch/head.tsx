import { Link } from "@tanstack/react-router";
import { ChevronRight, LayoutGrid, ListChecks, X } from "lucide-react";
import { EventMark } from "~/parts/marks/event";
import { Ping } from "~/ui/ping";
import { usePrevious } from "~/view/trail";
import { isChosen, type WatchSearch } from "./address";
import type { Choices } from "./choices";
import { RoundBar } from "./headings";
import { isChess } from "./sections";
import type { Shown } from "./shown";

/** The multi-view's name, how many games it has, and what can be done with them. */
export function WatchHead({
  search,
  games,
  choices,
  playing,
  onPick,
}: {
  search: WatchSearch;
  games: Shown;
  choices: Choices;
  /** The games whose broadcast plays here. */
  playing: Set<string>;
  /** Opens the list to choose from. */
  onPick: () => void;
}) {
  const { atlas } = games.board;
  const { all, picked, shown, sections, focused } = games;
  const t = search.e ? atlas.tournament(search.e) : undefined;
  const live = picked.filter((x) => x.status === "live").length;
  const ended = picked.length - live;
  // One event's one part: its heading is the page's.
  const scoped = search.e && sections.length === 1 ? sections[0] : undefined;
  return (
    <header className="wv-head">
      <div>
        <h1>
          {t?.image ? <EventMark image={t.image} size={30} game={t.discipline} /> : null}
          {t ? t.name : "Multi-view"}
        </h1>
        <p>
          {/* Of everything being played, each event's heading says how many it has. */}
          {!t && focused && isChess(atlas, focused) ? (
            <span>{atlas.tournamentOf(focused).name}</span>
          ) : null}
          {t && live ? (
            <span className="wv-live">
              <Ping />
              {`${live} live`}
            </span>
          ) : live ? null : (
            <span>Nothing live</span>
          )}
          {t && ended && t.discipline !== "chess" ? <span>{ended} ended</span> : null}
          {all.length > shown.length ? <span>{all.length - shown.length} not shown</span> : null}
          {scoped?.round ? <span>{scoped.round}</span> : null}
          {scoped?.t.discipline === "chess" ? <RoundBar matches={scoped.whole} /> : null}
        </p>
      </div>
      <Controls {...{ search, games, choices, playing, onPick }} />
    </header>
  );
}

function Controls({
  search,
  games: { board, picked, focus, focused },
  choices,
  playing,
  onPick,
}: Parameters<typeof WatchHead>[0]) {
  const { atlas } = board;
  const { e } = search;
  const previous = usePrevious();
  const hideDone = search.only === "live";
  return (
    <div className="wv-acts">
      {picked.some((x) => x.status === "finished") ? (
        <button
          type="button"
          className="wv-chip"
          aria-pressed={hideDone}
          onClick={() => choices.showDone(hideDone)}
        >
          Hide finished
        </button>
      ) : null}
      {/* The card of a match in focus has its own way to the match's page; a board, or a
          broadcast that plays, has none. */}
      {focused && (isChess(atlas, focused) || playing.has(focused.id)) ? (
        <Link to="/match/$matchId" params={{ matchId: focused.id }} className="wv-chip">
          Open match
          <ChevronRight size={15} aria-hidden />
        </Link>
      ) : null}
      {focus ? (
        <button
          type="button"
          ref={choices.release}
          className="wv-chip"
          onClick={() => choices.focus(undefined)}
        >
          <LayoutGrid size={15} aria-hidden />
          Back to all matches
        </button>
      ) : null}
      {/* From the whole Multi-view the way back leads there already, and beside a match in focus
          the way back to this event's others is enough. */}
      {e &&
      !focus &&
      !previous?.startsWith("/watch") &&
      atlas.live().some((x) => x.tournamentId !== e) ? (
        <Link to="/watch" className="wv-chip">
          <LayoutGrid size={15} aria-hidden />
          All live matches
        </Link>
      ) : null}
      <button type="button" className="wv-chip" ref={choices.pick} onClick={onPick}>
        <ListChecks size={15} aria-hidden />
        Choose matches
      </button>
      {isChosen(search) ? (
        <button type="button" className="wv-chip" onClick={choices.reset}>
          <X size={15} aria-hidden />
          Clear choice
        </button>
      ) : null}
    </div>
  );
}
