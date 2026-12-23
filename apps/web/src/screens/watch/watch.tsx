import "./watch.css";

import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { ChevronRight, LayoutGrid, ListChecks, X } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Atlas, type Match } from "@bearing/domain";
import { lichessId, roundOf, useRoundsGames, withLive } from "~/data/chess-live";
import { useVeiled } from "~/data/world/veil";
import { Back } from "~/parts/back";
import { EventMark } from "~/parts/marks/event";
import { ListedRow } from "~/parts/rows/round-line";
import { Ping } from "~/ui/ping";
import { Waiting } from "~/ui/waiting";
import { type Board, useBoard } from "~/view/board";
import { bundle } from "~/view/live";
import { summarize } from "~/view/match";
import { usePrevious } from "~/view/trail";
import { rawOf } from "~/viewer/hidden-scores";
import { ChessFocus, ChessTile } from "./chess-tile";
import { RoundBar, SectionHead } from "./headings";
import { MatchFocus, MatchTile } from "./match-tile";
import { Picker } from "./picker";
import { useRoom } from "./room";
import { candidatesOf, defaultsOf, isChess, type Section, sectionsOf, without } from "./sections";
import { acrossOf, fit } from "./wall";

/**
 * Many games at once: every board of a round of chess, the matches of a Major's swiss round,
 * or whatever is being played anywhere. How it is laid out follows how many games are shown:
 * one fills the screen, a few share it so that all of them are in sight at once, many become a
 * wall to scroll. Any game can be put in focus, large, with the others in a rail beside it;
 * any game can be taken off the screen and brought back; every game leads to its own page.
 */

export interface WatchSearch {
  /** One event: its live games and the boards of the round under way. */
  e?: string;
  /** The games the viewer chose to see, by id, in place of all of them. */
  m?: string;
  /** Games added to those shown by themselves (a board beyond the top ones), by id. */
  a?: string;
  /** Games taken off the screen, by id. */
  x?: string;
  /** The game in focus. */
  f?: string;
  /** "live": the games that are over are left out. */
  only?: "live";
}

/** The games last chosen for the wall of everything, for as long as the tab is open. */
const WALL = "kiming.wall.v1";

type Wall = Pick<WatchSearch, "m" | "a" | "x" | "only">;

function readWall(): Wall | undefined {
  try {
    const kept = JSON.parse(sessionStorage.getItem(WALL) ?? "null") as Wall | null;
    return kept && Object.values(kept).some(Boolean) ? kept : undefined;
  } catch {
    return undefined;
  }
}

/**
 * At most this many rounds of chess are listened to: Lichess allows an address two lines at a
 * time. The boards of other rounds show the position the store last had.
 */
const ROUNDS = 2;

/** The live chess of the games shown, as Lichess has it this second. */
function useHeardBoard(base: Board, shown: Match[], focus: string | undefined): Board {
  const rounds = useMemo(() => {
    const count = new Map<string, number>();
    for (const m of shown) {
      if (m.status !== "live" || !lichessId(m.id)) continue;
      const playing = m.games.find((g) => g.status === "live" && g.ref);
      const id = playing ? roundOf(playing) : m.games[0]?.ref ? undefined : lichessId(m.roundId);
      // The game in focus is listened to first.
      if (id) count.set(id, (count.get(id) ?? 0) + (m.id === focus ? 1000 : 1));
    }
    return [...count.entries()]
      .sort((x, y) => y[1] - x[1])
      .slice(0, ROUNDS)
      .map(([id]) => id);
  }, [shown, focus]);
  const heard = useRoundsGames(rounds);
  const raw = rawOf(base.atlas);
  const whole = useMemo(() => {
    if (!Object.keys(heard).length) return raw;
    let changed = false;
    const matches = raw.world.matches.map((m) => {
      if (!lichessId(m.id)) return m;
      const next = withLive(m, heard);
      if (next !== m) changed = true;
      return next;
    });
    return changed ? new Atlas({ ...raw.world, matches }) : raw;
  }, [raw, heard]);
  const atlas = useVeiled(whole);
  return useMemo(
    () => ({
      ...base,
      atlas,
      view: (m: Match) => summarize(atlas, m, base.now, base.times),
    }),
    [base, atlas],
  );
}

const listOf = (s: string | undefined) => (s ? s.split(",").filter(Boolean) : []);

export function WatchPage({ e, m, a, x: hidden, f, only }: WatchSearch) {
  const base = useBoard(undefined, e ? { event: e } : undefined);
  const navigate = useNavigate();
  const [picking, setPicking] = useState(false);
  const hideDone = only === "live";
  const [playing, setPlaying] = useState<Set<string>>(() => new Set());
  const [sound, setSound] = useState<string>();

  const first = base.atlas;
  // A game that ends while the viewer looks stays on the screen, decided, until they hide it.
  const seen = useRef(new Set<string>());
  const candidates = useMemo(() => {
    const now = candidatesOf(first, e);
    const ids = new Set(now.map((x) => x.id));
    const ended = [...seen.current].flatMap((id) => {
      const x = ids.has(id) ? undefined : first.match(id);
      return x && x.status === "finished" && (!e || x.tournamentId === e) ? [x] : [];
    });
    for (const id of ids) seen.current.add(id);
    return [...now, ...ended];
  }, [first, e]);
  const chosen = !!(m || a || hidden);
  // Coming back to the wall by its plain address finds it as it was left. Of games that are gone
  // by then nothing is asked: an exact list of which none is left is dropped.
  const settled = useRef(false);
  useEffect(() => {
    if (e || !candidates.length) return;
    if (!settled.current) {
      settled.current = true;
      const kept = chosen || only ? undefined : readWall();
      const left = kept?.m ? listOf(kept.m).filter((id) => first.match(id)) : [];
      if (kept && (!kept.m || left.length)) {
        void navigate({
          to: "/watch",
          search: (s: WatchSearch) => ({ ...s, ...kept, ...(kept.m && { m: left.join(",") }) }),
          replace: true,
        });
        return;
      }
    }
    try {
      sessionStorage.setItem(WALL, JSON.stringify({ m, a, x: hidden, only }));
    } catch {
      // Private windows keep nothing: the wall then starts over.
    }
  }, [e, m, a, hidden, only, chosen, candidates.length, first, navigate]);
  const defaults = useMemo(() => defaultsOf(first, candidates, e), [first, candidates, e]);
  const shownFirst = useMemo(() => {
    if (m) return listOf(m).flatMap((id) => first.match(id) ?? []);
    const out = new Set(listOf(hidden));
    const added = listOf(a).flatMap((id) => first.match(id) ?? []);
    return [...defaults, ...added].filter(
      (x, i, list) => !out.has(x.id) && list.findIndex((y) => y.id === x.id) === i,
    );
  }, [m, a, hidden, first, defaults]);
  const board = useHeardBoard(base, shownFirst, f);
  const { atlas } = board;

  // The same games, as the live line has them now.
  const all = useMemo(
    () => [
      ...new Map(
        [...candidates, ...shownFirst].map((x) => [x.id, atlas.match(x.id) ?? x]),
      ).values(),
    ],
    [candidates, shownFirst, atlas],
  );
  const shownAll = useMemo(
    () => shownFirst.map((x) => atlas.match(x.id) ?? x),
    [shownFirst, atlas],
  );
  const done = (x: Match) => x.status === "finished";
  const anyDone = shownAll.some(done);
  const shown = hideDone ? shownAll.filter((x) => !done(x) || x.id === f) : shownAll;
  const shownIds = useMemo(() => new Set(shownAll.map((x) => x.id)), [shownAll]);
  const sections = useMemo(() => sectionsOf(atlas, shown, all), [atlas, shown, all]);
  // The list holds what the wall may show: with the finished ones hidden, those are not in it.
  const pickable = useMemo(
    () => sectionsOf(atlas, hideDone ? all.filter((x) => x.status !== "finished") : all, all),
    [atlas, all, hideDone],
  );
  const visible = useMemo(() => new Set(shown.map((x) => x.id)), [shown]);
  const ordered = sections.flatMap((s) => s.matches);
  const focus = f ? ordered.find((x) => x.id === f) : undefined;
  // One game on the screen is in focus by itself.
  const alone = !focus && ordered.length === 1 ? ordered[0] : undefined;
  const focused = focus ?? alone;

  // ---- What the viewer does ----
  const set = (next: Partial<WatchSearch>) =>
    void navigate({
      to: "/watch",
      search: (s: WatchSearch) => {
        const out = { ...s, ...next };
        for (const k of Object.keys(out) as (keyof WatchSearch)[]) if (!out[k]) delete out[k];
        return out;
      },
      replace: true,
    });
  const router = useRouter();
  const previous = usePrevious();
  const stepped = useRef(false);
  const gone = useRef<string>(undefined);
  const act = useRef({
    focus: (_id: string | undefined) => {},
    hide: (_id: string) => {},
  });
  act.current = {
    // Focusing a game is a step the way back undoes: from the grid it is a new entry, and
    // letting go of it goes back to that grid, where the step was taken here.
    focus: (id) => {
      if (id && !f) {
        stepped.current = true;
        void navigate({ to: "/watch", search: (s: WatchSearch) => ({ ...s, f: id }) });
        return;
      }
      if (!id && f && stepped.current) {
        stepped.current = false;
        return router.history.back();
      }
      set({ f: id });
    },
    // The address keeps what changed from what is shown by itself, so that it stays short.
    hide: (id) => {
      if (shownAll.length <= 1) return;
      const at = ordered.findIndex((x) => x.id === id);
      gone.current = (ordered[at + 1] ?? ordered[at - 1])?.id;
      const out = f === id ? undefined : f;
      if (m) return set({ m: without(listOf(m), id), f: out });
      if (listOf(a).includes(id)) return set({ a: without(listOf(a), id), f: out });
      set({ x: [...listOf(hidden), id].join(","), f: out });
    },
  };
  // Games put on or taken off the screen. The address keeps only what differs from what is shown
  // by itself, unless the viewer chose an exact list.
  const choose = (ids: string[], on: boolean) => {
    const next = new Set(shownIds);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    if (!next.size) return;
    const out = f && !next.has(f) ? undefined : f;
    if (m) return set({ m: [...next].join(","), f: out });
    const usual = new Set(defaults.map((x) => x.id));
    set({
      a: [...next].filter((id) => !usual.has(id)).join(",") || undefined,
      x: [...usual].filter((id) => !next.has(id)).join(",") || undefined,
      f: out,
    });
  };
  const choice = useRef<HTMLButtonElement>(null);
  const reset = () => {
    set({ m: undefined, a: undefined, x: undefined });
    // The button pressed goes with the choice: a keyboard goes on from the one beside it.
    choice.current?.focus({ preventScroll: true });
  };
  const play = (id: string, on: boolean) => {
    setPlaying((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
    // The first broadcast started has its sound; the next ones start muted.
    if (on && !sound) setSound(id);
    if (!on && sound === id) setSound(undefined);
  };

  // A tile that is pressed goes, and another view comes: the keyboard goes on from the way back
  // out of the focus, and after it from the tile it came from.
  const out = useRef<HTMLButtonElement>(null);
  const last = useRef<string>(undefined);
  // A game taken off the screen by the keyboard leaves it on the next one.
  useEffect(() => {
    const next = gone.current;
    gone.current = undefined;
    if (!next || (document.activeElement && document.activeElement !== document.body)) return;
    document
      .querySelector<HTMLElement>(`.wv-hit[data-match="${CSS.escape(next)}"]`)
      ?.focus({ preventScroll: true });
  }, [shownIds]);
  useEffect(() => {
    const lost = !document.activeElement || document.activeElement === document.body;
    if (f && lost) out.current?.focus({ preventScroll: true });
    if (!f && last.current && lost)
      document
        .querySelector<HTMLElement>(`.wv-hit[data-match="${CSS.escape(last.current)}"]`)
        ?.focus();
    last.current = f;
  }, [f]);

  // Escape lets go of the game in focus, where no sheet or menu is open.
  useEffect(() => {
    if (!focus) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      act.current.focus(undefined);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [focus]);

  // ---- How it is laid out ----
  const [area, width, height] = useRoom<HTMLDivElement>();
  const boards = ordered.filter((x) => isChess(atlas, x)).length;
  const chessMost = boards >= ordered.length / 2;
  // Events with a game or two share a row, so their headings take a row or two in all.
  const headed = sections.length > 1 || !(e && sections.length === 1);
  const heads = headed ? 46 * Math.min(sections.length, 2) : 0;
  const phone = width < 600;
  const grid = fit(
    ordered.length,
    width,
    height - heads,
    acrossOf(boards, ordered.length - boards),
    phone ? 150 : chessMost ? 172 : 240,
    12,
  );
  // A match's screen needs more width than a board: where a column is narrower, it takes two.
  const spanOf = (x: Match) =>
    isChess(atlas, x) ? 1 : Math.min(grid.cols, Math.ceil((phone ? 300 : 240) / grid.size));
  const wide = width >= 1000;
  const rail = Math.min(420, Math.max(300, width * 0.3));

  const tile = (x: Match, mini: boolean, size: number) =>
    isChess(atlas, x) ? (
      <ChessTile
        key={x.id}
        match={x}
        board={board}
        mini={mini}
        onFocus={() => act.current.focus(x.id)}
        onHide={shownAll.length > 1 ? () => act.current.hide(x.id) : undefined}
      />
    ) : (
      <MatchTile
        key={x.id}
        match={x}
        board={board}
        mini={mini}
        width={size}
        playing={!mini && playing.has(x.id)}
        sound={sound === x.id}
        onPlay={(on) => play(x.id, on)}
        onSound={() => setSound((s) => (s === x.id ? undefined : x.id))}
        onFocus={() => act.current.focus(x.id)}
        onHide={shownAll.length > 1 ? () => act.current.hide(x.id) : undefined}
      />
    );

  // ---- The page ----
  const t = e ? atlas.tournament(e) : undefined;
  const title = t ? t.name : "Multi-view";
  const liveCount = shownAll.filter((x) => x.status === "live").length;
  const doneCount = shownAll.length - liveCount;

  if (!candidates.length && !shownFirst.length) {
    if (base.loading) return <Waiting inner at="watch" />;
    const soon = (e ? atlas.matchesOf(e) : atlas.upcoming())
      .filter((x) => x.status === "scheduled")
      .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt));
    return (
      <>
        <Back />
        <div className="wv-empty">
          <LayoutGrid size={28} aria-hidden />
          <h1>
            {t ? `Nothing of ${t.short || t.name} is being played` : "Nothing is being played"}
          </h1>
          <p>Every game being played shows up here, side by side, as soon as it starts.</p>
          <div className="wv-ways">
            {e && atlas.live().length ? (
              <Link to="/watch" className="bx-btn" data-k="main">
                <LayoutGrid size={15} aria-hidden />
                Everything being played
              </Link>
            ) : null}
            {t ? (
              <Link
                to="/tournament/$tournamentId"
                params={{ tournamentId: t.id }}
                className="bx-btn"
                data-k="quiet"
              >
                {t.short || t.name}
                <ChevronRight size={15} aria-hidden />
              </Link>
            ) : null}
          </div>
        </div>
        {soon.length ? (
          <>
            <h2 className="bx-h2">Next</h2>
            <div className="bx-rows">
              {/* A round of many boards is one line, not the whole of what is next. */}
              {bundle(atlas, soon)
                .slice(0, 6)
                .map((item) => (
                  <ListedRow
                    key={item.kind === "match" ? item.match.id : item.key}
                    item={item}
                    board={board}
                  />
                ))}
            </div>
          </>
        ) : null}
      </>
    );
  }

  const controls: ReactNode = (
    <div className="wv-acts">
      {anyDone ? (
        <button
          type="button"
          className="wv-chip"
          aria-pressed={hideDone}
          onClick={() => set({ only: hideDone ? undefined : "live" })}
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
          ref={out}
          className="wv-chip"
          onClick={() => act.current.focus(undefined)}
        >
          <LayoutGrid size={15} aria-hidden />
          Back to all matches
        </button>
      ) : null}
      {/* From the whole Multi-view the way back leads there already. */}
      {/* Beside a match in focus the way back to this event's others is enough. */}
      {e &&
      !focus &&
      !previous?.startsWith("/watch") &&
      atlas.live().some((x) => x.tournamentId !== e) ? (
        <Link to="/watch" className="wv-chip">
          <LayoutGrid size={15} aria-hidden />
          All live matches
        </Link>
      ) : null}
      <button type="button" className="wv-chip" ref={choice} onClick={() => setPicking(true)}>
        <ListChecks size={15} aria-hidden />
        Choose matches
      </button>
      {chosen ? (
        <button type="button" className="wv-chip" onClick={reset}>
          <X size={15} aria-hidden />
          Clear choice
        </button>
      ) : null}
    </div>
  );

  const scoped = !!e && sections.length === 1;
  const wallSpan = (s: Section) =>
    Math.min(
      grid.cols,
      s.matches.reduce((n, x) => n + spanOf(x), 0),
    );
  // Beside a game in focus, the others small, by event.
  const railList = (list: Section[]) =>
    list.map((s) => (
      <section key={s.key} className="wv-sec">
        {list.length > 1 || !scoped ? <SectionHead section={s} scoped={!!e} compact /> : null}
        <div className="wv-grid" data-mini="">
          {s.matches.map((x) => tile(x, true, rail))}
        </div>
      </section>
    ));

  const others = sections
    .map((s) => ({ ...s, matches: s.matches.filter((x) => x.id !== focused?.id) }))
    .filter((s) => s.matches.length);

  const focusPanel = focused ? (
    <div className="wv-focus" data-alone={alone ? "" : undefined}>
      {isChess(atlas, focused) ? (
        <ChessFocus match={focused} board={board} />
      ) : (
        <MatchFocus
          match={focused}
          board={board}
          width={wide && others.length ? width - rail - 24 : width}
          playing={playing.has(focused.id)}
          onPlay={(on) => play(focused.id, on)}
        />
      )}
    </div>
  ) : null;

  return (
    <div className="wv-root">
      {/* The way to the event is the way back; its title is no second one. */}
      <Back parent={t ? { kind: "tournament", id: t.id } : undefined} />
      <header className="wv-head">
        <div>
          <h1>
            {t?.image ? <EventMark image={t.image} size={30} game={t.discipline} /> : null}
            {title}
          </h1>
          <p>
            {/* Of everything being played, each event's heading says how many it has. */}
            {!t && focused && isChess(atlas, focused) ? (
              <span>{atlas.tournamentOf(focused).name}</span>
            ) : null}
            {t && liveCount ? (
              <span className="wv-live">
                <Ping />
                {`${liveCount} live`}
              </span>
            ) : liveCount ? null : (
              <span>Nothing live</span>
            )}
            {t && doneCount && t.discipline !== "chess" ? <span>{doneCount} ended</span> : null}
            {all.length > shown.length ? <span>{all.length - shown.length} not shown</span> : null}
            {scoped && sections[0]?.round ? <span>{sections[0].round}</span> : null}
            {scoped && sections[0] && sections[0].t.discipline === "chess" ? (
              <RoundBar matches={sections[0].whole} />
            ) : null}
          </p>
        </div>
        {controls}
      </header>

      <div ref={area} className="wv-area">
        {focused ? (
          <div
            className="wv-split"
            data-wide={wide && others.length ? "" : undefined}
            style={{ "--rail": `${rail}px` } as CSSProperties}
          >
            {focusPanel}
            {others.length ? (
              <aside className="wv-rail" aria-label="The other games">
                {railList(others)}
              </aside>
            ) : null}
          </div>
        ) : !sections.length ? (
          <div className="wv-empty">
            <LayoutGrid size={28} aria-hidden />
            <h1>Every game here is over</h1>
            <button
              type="button"
              className="bx-btn"
              data-k="quiet"
              onClick={() => set({ only: undefined })}
            >
              Show the finished games
            </button>
          </div>
        ) : (
          <div
            className="wv-wall"
            style={{
              gridTemplateColumns: `repeat(${grid.cols}, minmax(0, ${Math.floor(grid.size)}px))`,
            }}
          >
            {sections.map((s) => (
              <section
                key={s.key}
                className="wv-sec"
                // In one column of several; alone in a phone's one column its heading may wrap.
                data-narrow={wallSpan(s) < 2 && grid.cols > 1 ? "" : undefined}
                style={{ gridColumn: `span ${wallSpan(s)}` }}
              >
                {sections.length > 1 || !scoped ? <SectionHead section={s} scoped={!!e} /> : null}
                {s.matches.map((x) => {
                  const span = spanOf(x);
                  return span > 1 ? (
                    <div key={x.id} className="wv-cell" style={{ gridColumn: `span ${span}` }}>
                      {tile(x, false, grid.size * span + 12 * (span - 1))}
                    </div>
                  ) : (
                    tile(x, false, grid.size)
                  );
                })}
              </section>
            ))}
          </div>
        )}
      </div>

      <Picker
        open={picking}
        onClose={() => setPicking(false)}
        sections={pickable}
        shown={visible}
        onChoose={choose}
        onAll={chosen ? reset : undefined}
        board={board}
      />
    </div>
  );
}
