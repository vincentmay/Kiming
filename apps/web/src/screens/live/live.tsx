import "./live.css";

import { Link } from "@tanstack/react-router";
import { type ReactNode, useMemo, useState } from "react";
import type { Match } from "@bearing/domain";
import { Front } from "~/parts/front/front";
import { useRoom } from "~/parts/front/room";
import { GamePicks, onlyGame, useGame } from "~/parts/game-picks";
import { Moment } from "~/ui/sky/sky";
import { type Board, useBoard } from "~/view/board";
import { forYou, type Listed, matchesOf, upcomingForYou } from "~/view/live";
import { conditionOf } from "~/view/upcoming";
import { welcomed } from "~/viewer/welcomed";
import { Beginning, Days, Idle } from "./days";
import { useOnTop } from "./on-top";
import { LiveRow } from "./rows";
import { beginningOf, idleOf, nextOf, reason, resultsOf } from "./sections";
import { Welcome } from "./welcome";

/** Live narrowed to one game: every game with a match at hand, played or to come, can be picked. */
function useNarrowed(whole: Board) {
  const [wanted, setWanted] = useGame();
  const games = useMemo(() => {
    const on = new Set<string>();
    for (const m of whole.atlas.world.matches) {
      const d = whole.atlas.tournament(m.tournamentId)?.discipline;
      if (d) on.add(d);
    }
    return whole.atlas.world.disciplines.filter((d) => on.has(d.id));
  }, [whole.atlas]);
  const game = games.some((d) => d.id === wanted) ? wanted : undefined;
  const narrowed = useMemo(
    () => (game ? onlyGame(whole.atlas, game) : undefined),
    [whole.atlas, game],
  );
  return { games, game, setWanted, board: narrowed ? { ...whole, atlas: narrowed } : whole };
}

export function Today({ focus }: { focus?: string }) {
  const whole = useBoard();
  const { games, game, setWanted, board } = useNarrowed(whole);
  const { atlas, now, times } = board;
  const room = useRoom();
  const following = atlas.world.follows.length > 0;
  // While nothing is followed, a card over the live matches offers to make Live the viewer's
  // own. It stays put while they follow from it (so a tap does not pull it away) and goes once
  // closed.
  const [offering, setOffering] = useState(() => !following && !welcomed());

  const mine = useMemo(() => upcomingForYou(atlas), [atlas]);
  const { lead, picked, auto, onPick, clear, swapped, stage } = useOnTop(atlas, mine, now, {
    focus,
    game,
  });
  // Another game opens on its own biggest match: the one put on top belonged to the last view.
  const choose = (to: string | undefined) => {
    setWanted(to);
    if (focus) clear();
  };

  // Notes for the matches the viewer's side only reaches by winning another.
  const notes = useMemo(() => {
    const out = new Map<string, string>();
    for (const u of mine) {
      const note = conditionOf(atlas, u);
      if (note) out.set(u.match.id, note);
    }
    return out;
  }, [atlas, mine]);
  // The viewer's own: what they follow and My games.
  const ours = useMemo(
    () =>
      following
        ? (item: Listed) => {
            const m = matchesOf(item)[0]!;
            return notes.has(m.id) || forYou(atlas, m);
          }
        : undefined,
    [atlas, following, notes],
  );

  // What is on the card is not listed again under it.
  const skip = lead?.id;
  const next = useMemo(
    () => nextOf({ atlas, now, times }, mine, skip, ours),
    [atlas, now, times, mine, skip, ours],
  );
  const beginning = useMemo(
    () => beginningOf({ atlas, now, times }, next, game),
    [atlas, game, next, now, times],
  );
  const results = useMemo(() => resultsOf({ atlas, now }, skip, ours), [atlas, now, skip, ours]);
  // The viewer's own stand under a heading of their own, as what is live does, in both lists.
  // What they follow with nothing on and nothing coming is said there too.
  const apart = (items: Listed[]) =>
    [items.filter((x) => ours?.(x)), items.filter((x) => !ours?.(x))] as const;
  const [ourNext, otherNext] = apart(next);
  const [ourResults, otherResults] = apart(results);
  const idle = game ? [] : idleOf(atlas, now);
  const days = (items: Listed[]) => <Days items={items} notes={notes} board={board} />;

  return (
    <>
      <h1 className="bx-only">Live</h1>
      {offering ? <Welcome board={whole} onDone={() => setOffering(false)} /> : null}
      {games.length > 1 && !offering ? (
        <GamePicks games={games} game={game} onPick={choose} />
      ) : null}
      <div className="lv-stage" ref={stage} data-swapped={swapped ? "" : undefined}>
        {lead ? (
          <Front
            view={board.view(lead)}
            board={board}
            size={room ? "stage" : "row"}
            {...reasonFor(board, lead, !!picked, game)}
          />
        ) : (
          <Moment
            title="Clear horizon."
            action={
              <Link to="/schedule" className="bx-ghost">
                See the schedule
              </Link>
            }
          >
            Nothing is live and nothing is scheduled.
          </Moment>
        )}
      </div>
      <LiveRow board={board} lead={lead} auto={auto} onPick={onPick} />

      <div
        className="lv-board"
        data-one={!results.length || !(next.length || beginning.length) || undefined}
      >
        {next.length || idle.length || beginning.length ? (
          <div>
            {ourNext.length || idle.length ? (
              <Section id="lv-yours-next" title="Yours, up next">
                {days(ourNext)}
                {idle.length ? <Idle atlas={atlas} follows={idle} /> : null}
              </Section>
            ) : null}
            {otherNext.length || beginning.length ? (
              <Section id="lv-next" title="Up next">
                <Beginning events={beginning} board={board} />
                {days(otherNext)}
              </Section>
            ) : null}
          </div>
        ) : null}
        {results.length ? (
          <div>
            {ourResults.length ? (
              <Section id="lv-yours-results" title="Your results">
                {days(ourResults)}
              </Section>
            ) : null}
            {otherResults.length ? (
              <Section id="lv-results" title="Results">
                {days(otherResults)}
              </Section>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}

/** Why the match is on top. The viewer's own pick needs no reason beyond theirs, unless it is one
    they follow. */
function reasonFor(board: Board, lead: Match, picked: boolean, game: string | undefined) {
  const said = reason(board.atlas, lead, game);
  return picked && !said.mine ? { mine: false } : said;
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 className="bx-h2" id={id}>
        {title}
      </h2>
      {children}
    </section>
  );
}
