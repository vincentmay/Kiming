import "./watch.css";

import { type CSSProperties, useState } from "react";
import type { Match } from "@bearing/domain";
import { Back } from "~/parts/back";
import { Waiting } from "~/ui/waiting";
import { useBoard } from "~/view/board";
import { isChosen, type WatchSearch } from "./address";
import { useArea } from "./area";
import { ChessFocus, ChessTile } from "./chess-tile";
import { type Choices, useChoices } from "./choices";
import { WatchHead } from "./head";
import { SectionHead } from "./headings";
import { MatchFocus, MatchTile } from "./match-tile";
import { Empty, NothingOn } from "./nothing";
import { Picker } from "./picker";
import { isChess, type Section } from "./sections";
import { type Shown, useShown } from "./shown";
import { acrossOf, fit, GAP } from "./wall";

/**
 * Many games at once: every board of a round of chess, the matches of a Major's swiss round,
 * or whatever is being played anywhere. How it is laid out follows how many games are shown:
 * one fills the screen, a few share it so that all of them are in sight at once, many become a
 * wall to scroll. Any game can be put in focus, large, with the others in a rail beside it;
 * any game can be taken off the screen and brought back; every game leads to its own page.
 */
export function WatchPage(search: WatchSearch) {
  const { e } = search;
  const base = useBoard(undefined, e ? { event: e } : undefined);
  const [picking, setPicking] = useState(false);
  const casts = useBroadcasts();
  const games = useShown(base, search);
  const choices = useChoices(search, games);
  const [area, width, height] = useArea<HTMLDivElement>();
  const { board, sections } = games;

  if (!games.all.length)
    return base.loading ? <Waiting inner at="watch" /> : <NothingOn event={e} board={board} />;

  const stage = { search, games, choices, casts, width };
  return (
    <div className="wv-root">
      {/* The way to the event is the way back; its title is no second one. */}
      <Back parent={e && board.atlas.tournament(e) ? { kind: "tournament", id: e } : undefined} />
      <WatchHead
        {...{ search, games, choices }}
        playing={casts.playing}
        onPick={() => setPicking(true)}
      />
      <div ref={area} className="wv-area">
        {games.focused ? (
          <Split {...stage} focused={games.focused} />
        ) : sections.length ? (
          <Wall {...stage} height={height} />
        ) : (
          <Empty title="Every game here is over">
            <button
              type="button"
              className="bx-btn"
              data-k="quiet"
              onClick={() => choices.showDone(true)}
            >
              Show the finished games
            </button>
          </Empty>
        )}
      </div>
      <Picker
        open={picking}
        onClose={() => setPicking(false)}
        sections={games.pickable}
        shown={games.shownIds}
        onChoose={choices.choose}
        onAll={isChosen(search) ? choices.reset : undefined}
        board={board}
      />
    </div>
  );
}

/** The broadcasts that play on the page, and the one that is heard. */
function useBroadcasts() {
  const [playing, setPlaying] = useState<Set<string>>(() => new Set());
  const [sound, setSound] = useState<string>();
  return {
    playing,
    sound,
    turnSound: (id: string) => setSound((s) => (s === id ? undefined : id)),
    play: (id: string, on: boolean) => {
      setPlaying((was) => {
        const next = new Set(was);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      });
      // The first broadcast started has its sound; the next ones start muted.
      if (on && !sound) setSound(id);
      if (!on && sound === id) setSound(undefined);
    },
  };
}

interface Stage {
  search: WatchSearch;
  games: Shown;
  choices: Choices;
  casts: ReturnType<typeof useBroadcasts>;
  /** The room there is. */
  width: number;
}

/** One game as a tile, `width` wide; `mini` beside a game in focus. */
function Tile({
  match,
  width,
  mini = false,
  games: { board },
  choices: { focus, hide },
  casts,
}: Omit<Stage, "search"> & { match: Match; mini?: boolean }) {
  const { id } = match;
  const tile = {
    match,
    board,
    mini,
    onFocus: () => focus(id),
    onHide: hide && (() => hide(id)),
  };
  return isChess(board.atlas, match) ? (
    <ChessTile {...tile} />
  ) : (
    <MatchTile
      {...tile}
      width={width}
      playing={!mini && casts.playing.has(id)}
      sound={casts.sound === id}
      onPlay={(on) => casts.play(id, on)}
      onSound={() => casts.turnSound(id)}
    />
  );
}

/** A game in focus, large, with the others small beside it, by event. */
function Split({ focused, ...stage }: Stage & { focused: Match }) {
  const { search, games, casts, width } = stage;
  const { board, sections, alone } = games;
  const others = sections
    .map((s) => ({ ...s, matches: s.matches.filter((x) => x.id !== focused.id) }))
    .filter((s) => s.matches.length);
  const beside = width >= 1000 && !!others.length;
  const rail = Math.min(420, Math.max(300, width * 0.3));
  const scoped = !!search.e && sections.length === 1;
  return (
    <div
      className="wv-split"
      data-wide={beside ? "" : undefined}
      style={{ "--rail": `${rail}px` } as CSSProperties}
    >
      <div className="wv-focus" data-alone={alone ? "" : undefined}>
        {isChess(board.atlas, focused) ? (
          <ChessFocus match={focused} board={board} />
        ) : (
          <MatchFocus
            match={focused}
            board={board}
            width={beside ? width - rail - 24 : width}
            playing={casts.playing.has(focused.id)}
            onPlay={(on) => casts.play(focused.id, on)}
          />
        )}
      </div>
      {others.length ? (
        <aside className="wv-rail" aria-label="The other games">
          {others.map((s) => (
            <section key={s.key} className="wv-sec">
              {others.length > 1 || !scoped ? (
                <SectionHead section={s} scoped={!!search.e} compact />
              ) : null}
              <div className="wv-grid" data-mini="">
                {s.matches.map((x) => (
                  <Tile key={x.id} {...stage} match={x} mini width={rail} />
                ))}
              </div>
            </section>
          ))}
        </aside>
      ) : null}
    </div>
  );
}

/** All of them as large as they can be together, by event. */
function Wall({ height, ...stage }: Stage & { height: number }) {
  const { search, games, width } = stage;
  const { sections, ordered } = games;
  const { atlas } = games.board;
  const boards = ordered.filter((x) => isChess(atlas, x)).length;
  // One event's one part is named by the page.
  const headed = sections.length > 1 || !search.e;
  // Events with a game or two share a row, so their headings take a row or two in all.
  const heads = headed ? 46 * Math.min(sections.length, 2) : 0;
  const phone = width < 600;
  const { cols, size } = fit(
    ordered.length,
    width,
    height - heads,
    acrossOf(boards, ordered.length - boards),
    phone ? 150 : boards >= ordered.length / 2 ? 172 : 240,
  );
  // A match's screen needs more width than a board: where a column is narrower, it takes two.
  const spanOf = (x: Match) =>
    isChess(atlas, x) ? 1 : Math.min(cols, Math.ceil((phone ? 300 : 240) / size));
  const spanOfAll = (s: Section) =>
    Math.min(
      cols,
      s.matches.reduce((n, x) => n + spanOf(x), 0),
    );
  return (
    <div
      className="wv-wall"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, ${Math.floor(size)}px))` }}
    >
      {sections.map((s) => (
        <section
          key={s.key}
          className="wv-sec"
          // In one column of several; alone in a phone's one column its heading may wrap.
          data-narrow={spanOfAll(s) < 2 && cols > 1 ? "" : undefined}
          style={{ gridColumn: `span ${spanOfAll(s)}` }}
        >
          {headed ? <SectionHead section={s} scoped={!!search.e} /> : null}
          {s.matches.map((x) => {
            const span = spanOf(x);
            return span > 1 ? (
              <div key={x.id} className="wv-cell" style={{ gridColumn: `span ${span}` }}>
                <Tile {...stage} match={x} width={size * span + GAP * (span - 1)} />
              </div>
            ) : (
              <Tile key={x.id} {...stage} match={x} width={size} />
            );
          })}
        </section>
      ))}
    </div>
  );
}
