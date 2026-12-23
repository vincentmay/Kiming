import { Atlas, type Match, type Tournament } from "@bearing/domain";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { lichessId, roundOf, useRoundGames, useWrittenGame, withLive } from "~/data/chess-live";
import { rawOf } from "~/viewer/hidden-scores";
import { useOfficial } from "~/data/official";
import { useArchived, useDetailed, useListed } from "~/data/world/archive";
import { useAtlas, useVeiled } from "~/data/world/atlas";
import { useMinute } from "~/data/clock";
import { type MatchView, summarize } from "./match";
import { type Times, useTimes } from "./time";

export interface Board {
  atlas: Atlas;
  /** The current instant, to the minute. */
  now: number;
  times: Times;
  view(match: Match): MatchView;
  /** What the page asked to have whole is still on its way. */
  loading: boolean;
  /** Something on the page is GRID's official record, which the page then credits. */
  grid: boolean;
}

/**
 * What every screen starts from: the world, the time, and how to read a match. A page about one
 * team or player names it as the subject, so that matches are drawn from its point of view.
 */
export function useBoard(
  subject?: string,
  /**
   * What this page needs whole: one match, or the matches of one team or player. `official`
   * lays GRID's record of League matches over the match or the event (`useOfficial`).
   */
  whole?: { match?: string; side?: string; event?: string; official?: boolean },
): Board {
  const { match, side, event, official = false } = whole ?? {};
  // An event, team or player from before the weeks the screens read at once is read first.
  const named = useMemo(
    () => ({
      events: event ? [event] : [],
      people: [subject, side].filter((x): x is string => !!x),
    }),
    [event, subject, side],
  );
  const own = useArchived(useAtlas(), named.events, named.people);
  const light = own.atlas;
  const ids = useMemo(() => {
    if (match) return [match];
    if (event) {
      // An event's matches from before the weeks a list reaches back are asked for by name.
      const asked = light.tournament(event);
      const missing = (list: Tournament[]) =>
        list
          .flatMap((t) => t.stages)
          .flatMap((s) => s.rounds.flatMap((r) => r.matchIds))
          .filter((id) => !light.match(id));
      const own = missing(asked ? [asked] : []);
      // The other parts of the same event too (its groups, its knockout), so that the page can
      // say who went through from one to the next; not where that would be a whole league. A
      // team game's series is the league, whose events are their own.
      const parts = asked && light.discipline(asked.discipline).competitor === "player";
      const sisters =
        parts && asked.series
          ? missing(
              light.world.tournaments.filter(
                (t) =>
                  t.id !== asked.id &&
                  t.series === asked.series &&
                  t.discipline === asked.discipline,
              ),
            )
          : [];
      return own.length + sisters.length <= 600 ? [...own, ...sisters] : own;
    }
    if (!side) return [];
    // A player's games are their team's: the lines of both are wanted.
    const team = light.world.stints.find((s) => s.playerId === side && !s.to)?.teamId;
    return [side, ...(team ? [team] : [])]
      .flatMap((id) => light.matchesFor(id))
      .filter((m) => m.status === "finished")
      .sort((x, y) => y.scheduledAt.localeCompare(x.scheduledAt))
      .map((m) => m.id);
  }, [light, match, side, event]);
  // An event's page lists its matches; nothing on it needs the inside of a game, and an open
  // has hundreds of them. A match's page and a team's or player's want theirs whole.
  const inside = useDetailed(light, event ? [] : ids);
  const listed = useListed(light, event ? ids : []);
  const detailed = event ? listed : inside;
  // And what those matches name that the screens do not have: an old match's event and sides.
  const named2 = useMemo(() => {
    const asked = ids.flatMap((id) => {
      const m = detailed.atlas.match(id);
      return m ? [m] : [];
    });
    return {
      events: asked.map((m) => m.tournamentId),
      people: asked.flatMap((m) =>
        m.sides.flatMap((s) => (s.competitorId ? [s.competitorId] : [])),
      ),
    };
  }, [detailed.atlas, ids]);
  const theirs = useArchived(detailed.atlas, named2.events, named2.people);
  const heard = useHeard(theirs.atlas, match, event, !detailed.loading);
  const { atlas, grid } = useOfficial(heard, { match, event }, official);
  const loading = own.loading || detailed.loading || theirs.loading;
  const now = useMinute();
  const times = useTimes();
  const view = useCallback(
    (match: Match) => summarize(atlas, match, now, times, subject),
    [atlas, now, times, subject],
  );
  return { atlas, now, times, view, loading, grid };
}

/**
 * Chess on the page, as Lichess has it this second. A page about one game listens to the
 * round it is part of while it is being played, and reads the round once where the store has
 * the result but not the moves. A page about an event listens to the rounds under way in it.
 * What is heard goes into the whole world, and the viewer's marks are laid over it again: a
 * game kept to watch later shows none of its moves.
 */
function useHeard(
  seen: Atlas,
  match?: string,
  event?: string,
  /** The match has been read whole: what it lacks now, the store does not have. */
  read = true,
): Atlas {
  const atlas = rawOf(seen);
  const one = match ? atlas.match(match) : undefined;
  // A match of one game that is not being played and whose moves the store does not have (a
  // game of the lower tiers, kept without them; one the store lost track of): that game is read
  // once, alone, here. A match of several games has the one on the board read (`ChessStage`).
  const lone = one?.games.length === 1 ? one.games[0] : undefined;
  const once =
    read &&
    one &&
    lone &&
    one.status !== "live" &&
    (one.status === "finished" || one.lapsed) &&
    !lone.moves?.length
      ? (lone.ref ??
        (lichessId(one.roundId) && lichessId(one.id)
          ? `${lichessId(one.roundId)}/${lichessId(one.id)}`
          : undefined))
      : undefined;
  const written = useWrittenGame(once);
  // The round to listen to: the one a game of this match is being played in.
  const round = useMemo(() => {
    if (one) {
      if (one.status !== "live") return undefined;
      const playing = one.games.find((g) => g.status === "live" && g.ref);
      if (playing) return roundOf(playing);
      return one.games[0]?.ref || !lichessId(one.id) ? undefined : lichessId(one.roundId);
    }
    if (!event || !lichessId(event)) return undefined;
    // An event's page listens to the round under way in it; the latest, if there are two.
    const rounds = new Set<string>();
    for (const m of atlas.world.matches) {
      if (m.tournamentId !== event || m.status !== "live") continue;
      const playing = m.games.find((g) => g.status === "live" && g.ref);
      const id = playing ? roundOf(playing) : m.games[0]?.ref ? undefined : lichessId(m.roundId);
      if (id) rounds.add(id);
    }
    return [...rounds].sort().at(-1);
  }, [atlas, one, event]);
  const streamed = useRoundGames(round, round ? "live" : undefined);
  const heard = once ? written : streamed;
  const whole = useMemo(() => {
    if (!Object.keys(heard).length) return atlas;
    let changed = false;
    const matches = atlas.world.matches.map((m) => {
      if (!lichessId(m.id)) return m;
      const next = withLive(m, heard);
      if (next !== m) changed = true;
      return next;
    });
    return changed ? new Atlas({ ...atlas.world, matches }) : atlas;
  }, [atlas, heard]);
  return useVeiled(whole);
}

const WIDE = "(min-width: 900px)";

/** True when there is room for the wide layout. */
export function useWide(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const query = window.matchMedia(WIDE);
      query.addEventListener("change", listener);
      return () => query.removeEventListener("change", listener);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}
