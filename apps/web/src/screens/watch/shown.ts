import { useMemo, useRef } from "react";
import { Atlas, type Match } from "@bearing/domain";
import { lichessId, roundOf, useRoundsGames, withLive } from "~/data/chess-live";
import { useVeiled } from "~/data/world/veil";
import type { Board } from "~/view/board";
import { summarize } from "~/view/match";
import { rawOf } from "~/viewer/hidden-scores";
import { listOf, useWallKept, type WatchSearch } from "./address";
import { candidatesOf, defaultsOf, sectionsOf } from "./sections";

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

/** The games the view can show. One that ends while the viewer looks stays on the screen,
    decided, until they hide it. */
function useCandidates(atlas: Atlas, e: string | undefined): Match[] {
  const seen = useRef(new Set<string>());
  return useMemo(() => {
    const now = candidatesOf(atlas, e);
    const ids = new Set(now.map((x) => x.id));
    const ended = [...seen.current].flatMap((id) => {
      const x = ids.has(id) ? undefined : atlas.match(id);
      return x && x.status === "finished" && (!e || x.tournamentId === e) ? [x] : [];
    });
    for (const id of ids) seen.current.add(id);
    return [...now, ...ended];
  }, [atlas, e]);
}

const isDone = (x: Match) => x.status === "finished";

/** The games on the screen, by event, as the address and what is being played say. */
export function useShown(base: Board, search: WatchSearch) {
  const { e, m, a, x: hidden, f, only } = search;
  const first = base.atlas;
  const candidates = useCandidates(first, e);
  useWallKept(search, candidates, first);
  const defaults = useMemo(() => defaultsOf(first, candidates, e), [first, candidates, e]);
  const asked = useMemo(() => {
    if (m) return listOf(m).flatMap((id) => first.match(id) ?? []);
    const out = new Set(listOf(hidden));
    const added = listOf(a).flatMap((id) => first.match(id) ?? []);
    return [...defaults, ...added].filter(
      (x, i, list) => !out.has(x.id) && list.findIndex((y) => y.id === x.id) === i,
    );
  }, [m, a, hidden, first, defaults]);

  // The same games, as the live line has them now.
  const board = useHeardBoard(base, asked, f);
  const { atlas } = board;
  const all = useMemo(
    () => [
      ...new Map([...candidates, ...asked].map((x) => [x.id, atlas.match(x.id) ?? x])).values(),
    ],
    [candidates, asked, atlas],
  );
  const picked = useMemo(() => asked.map((x) => atlas.match(x.id) ?? x), [asked, atlas]);
  const hideDone = only === "live";
  const shown = hideDone ? picked.filter((x) => !isDone(x) || x.id === f) : picked;
  const sections = useMemo(() => sectionsOf(atlas, shown, all), [atlas, shown, all]);
  // The list to choose from holds what the wall may show: with the finished ones hidden, those
  // are not in it.
  const pickable = useMemo(
    () => sectionsOf(atlas, hideDone ? all.filter((x) => !isDone(x)) : all, all),
    [atlas, all, hideDone],
  );
  const ordered = sections.flatMap((s) => s.matches);
  const focus = f ? ordered.find((x) => x.id === f) : undefined;
  // One game on the screen is in focus by itself.
  const alone = !focus && ordered.length === 1 ? ordered[0] : undefined;
  return {
    board,
    /** What is shown where the viewer has not chosen. */
    defaults,
    all,
    /** Those chosen, the finished ones among them also while they are left out. */
    picked,
    pickedIds: useMemo(() => new Set(picked.map((x) => x.id)), [picked]),
    shown,
    shownIds: useMemo(() => new Set(shown.map((x) => x.id)), [shown]),
    sections,
    pickable,
    ordered,
    focus,
    alone: !!alone,
    focused: focus ?? alone,
  };
}

export type Shown = ReturnType<typeof useShown>;
