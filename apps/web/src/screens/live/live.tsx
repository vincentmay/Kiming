import "./live.css";

import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type Atlas, type Follow, type Match, prominence } from "@bearing/domain";
import { Front } from "~/parts/front/front";
import { useRoom } from "~/parts/front/room";
import { GameFollows, GamePicks, onlyGame, useGame } from "~/parts/game-picks";
import { Go } from "~/parts/go";
import { EventFace } from "~/parts/marks/event";
import { Moment } from "~/ui/sky/sky";
import { useBoard } from "~/view/board";
import { families, nameParts, undated } from "~/view/events";
import { forYou, leadMatch, type Listed, upcomingForYou } from "~/view/live";
import { conditionOf } from "~/view/upcoming";
import { putWelcomeAside, welcomed } from "~/viewer/welcomed";
import { Picked } from "./picked";
import { EventLine, LiveRow, Row } from "./rows";
import { latestOf, matchesOf, nameOf, nextOf, partOf, reason, resultsOf, timeOf } from "./sections";
import { DAY, HOUR, noonOf } from "@bearing/domain/days";

/**
 * The match the page puts on top by itself. When it ends it stays a moment, saying so, before
 * the next one takes its place.
 */
function useLead(atlas: Atlas, pick: Match | undefined): Match | undefined {
  const [shown, setShown] = useState(pick?.id);
  const held = shown ? atlas.match(shown) : undefined;
  const ended = held?.status === "finished";
  useEffect(() => {
    if (pick?.id === shown) return;
    const timer = setTimeout(() => setShown(pick?.id), ended ? 3600 : 0);
    return () => clearTimeout(timer);
  }, [pick?.id, shown, ended]);
  return held ?? pick;
}

/** Names said in the line of what is idle; more of them stand on Following. */
const NAMED = 3;

/** "Nothing scheduled for Vitality, ZywOo and 2 more": said rather than left to be missed. */
function Idle({ atlas, follows }: { atlas: Atlas; follows: Follow[] }) {
  const shown = follows.slice(0, follows.length === NAMED + 1 ? NAMED + 1 : NAMED);
  const rest = follows.length - shown.length;
  return (
    <p className="lv-idle">
      Nothing scheduled for{" "}
      {shown.map((f, i) => (
        <Fragment key={`${f.kind}:${f.id}`}>
          {i ? (i === shown.length - 1 && !rest ? " or " : ", ") : null}
          {f.kind === "discipline" ? (
            nameOf(atlas, f)
          ) : (
            <Go to={{ kind: f.kind, id: f.id }}>{nameOf(atlas, f)}</Go>
          )}
        </Fragment>
      ))}
      {rest ? (
        <>
          {" "}
          or <Link to="/following">{rest} more</Link>
        </>
      ) : null}
    </p>
  );
}

export function Today({ focus }: { focus?: string }) {
  const whole = useBoard();
  // Live narrowed to one game, with a row of games over the page: every game with a match at
  // hand, played or to come.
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
  const board = narrowed ? { ...whole, atlas: narrowed } : whole;
  const { atlas, now } = board;
  const room = useRoom();
  const navigate = useNavigate();
  const stage = useRef<HTMLDivElement>(null);
  const following = atlas.world.follows.length > 0;
  // While nothing is followed, a card under the live matches offers to make Live the viewer's
  // own. It stays put while they follow from it (so a tap does not pull it away) and goes once
  // closed.
  const [offering, setOffering] = useState(() => !following && !welcomed());
  const picks = whole.atlas.world.follows.flatMap((f) => (f.kind === "discipline" ? [f.id] : []));

  // On top: the match the viewer put there from the tiles, or the one that matters most now.
  const mine = useMemo(() => upcomingForYou(atlas), [atlas]);
  // With nothing on and nothing to come (one game on a quiet day), its latest result.
  const auto = useLead(atlas, leadMatch(atlas, mine, now, !!game) ?? latestOf(atlas, now));
  const asked = focus ? atlas.match(focus) : undefined;
  const picked = asked && asked.id !== auto?.id ? asked : undefined;
  const lead = picked ?? auto;
  // The card changes softly from the first press on; the page's first match simply stands.
  const [swapped, setSwapped] = useState(false);
  const setFocus = (m: Match | undefined) =>
    void navigate({ to: "/", search: m ? { m: m.id } : {}, replace: true, resetScroll: false });
  // Another game opens on its own biggest match: the one put on top belonged to the last view.
  const choose = (to: string | undefined) => {
    setWanted(to);
    if (focus) setFocus(undefined);
  };
  const onPick = (m: Match) => {
    // The viewer's own pick pressed again puts the page's own choice back on top.
    if (m.id === lead?.id) {
      if (picked && auto && auto.id !== m.id) {
        setSwapped(true);
        setFocus(undefined);
      }
      return;
    }
    setSwapped(true);
    // The page's own choice pressed again is no choice of the viewer's: the address stays clean.
    setFocus(m.id === auto?.id ? undefined : m);
    const top = stage.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) {
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      stage.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
    }
  };
  // A match the viewer put on top that has ended stays a moment, saying so, then the page's own
  // choice comes back.
  const ended = picked?.status === "finished";
  useEffect(() => {
    if (!ended) return;
    const timer = setTimeout(() => {
      setSwapped(true);
      void navigate({ to: "/", search: {}, replace: true, resetScroll: false });
    }, 3600);
    return () => clearTimeout(timer);
  }, [ended, navigate]);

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

  const { times } = board;
  // What is on the card is not listed again under it.
  const skip = lead?.id;
  const next = useMemo(
    () => nextOf({ atlas, now, times }, mine, skip, ours),
    [atlas, now, times, mine, skip, ours],
  );
  // Nothing within the day and a half: the events that begin before the next known match.
  const coming = useMemo(() => {
    const first = next[0] ? timeOf(next[0]) : undefined;
    if (first && Date.parse(first) <= now + 36 * HOUR) return [];
    const [today, until] = [times.dayKey(now), first ? times.dayKey(first) : undefined];
    // Those whose first matches are listed right under them are not said twice.
    const listed = new Set(next.map((item) => matchesOf(item)[0]!.tournamentId));
    const begins = atlas.world.tournaments
      .filter((t) => (!game || t.discipline === game) && !listed.has(t.id))
      .filter((t) => t.start > today && (!until || t.start <= until))
      .filter((t) => Date.parse(t.start) <= now + 21 * DAY)
      .sort((x, y) => x.start.localeCompare(y.start))
      .filter((t, i, all) => all.findIndex((o) => undated(o.name) === undated(t.name)) === i);
    return families(begins, (t) => t)
      .map((group) => group[0]!)
      .sort((x, y) => prominence(atlas, y) - prominence(atlas, x))
      .slice(0, 5)
      .sort((x, y) => x.start.localeCompare(y.start));
  }, [atlas, game, next, now, times]);
  const results = useMemo(() => resultsOf({ atlas, now }, skip, ours), [atlas, now, skip, ours]);
  // Both lists go a day at a time: a time alone does not say which day.
  const byDay = (items: Listed[]) => {
    const days: { key: string; label: string; items: Listed[] }[] = [];
    for (const item of items) {
      const key = times.dayKey(timeOf(item));
      const last = days.at(-1);
      if (last?.key === key) last.items.push(item);
      else days.push({ key, label: times.day(timeOf(item), now), items: [item] });
    }
    return days.map((d) => {
      // Within the day, each event's rows together under its name, in the order they begin.
      const parts = new Map<string, Listed[]>();
      for (const item of d.items) {
        const m = matchesOf(item)[0]!;
        const key = `${m.tournamentId}|${partOf(atlas, m) ?? ""}`;
        parts.set(key, [...(parts.get(key) ?? []), item]);
      }
      return (
        <div className="lv-day" key={d.key}>
          <h3 className="lv-day-h">{d.label}</h3>
          <div className="lv-list">
            {[...parts].map(([key, list]) => (
              <div className="lv-part" key={key}>
                <EventLine atlas={atlas} match={matchesOf(list[0]!)[0]!} />
                {rows(list)}
              </div>
            ))}
          </div>
        </div>
      );
    });
  };

  // The viewer's own under a heading of their own, as what is live is: what they follow and My
  // games, in both lists. What they follow with nothing on and nothing coming is said there too.
  const apart = (items: Listed[]) =>
    [items.filter((x) => ours?.(x)), items.filter((x) => !ours?.(x))] as const;
  const [ourNext, otherNext] = apart(next);
  const [ourResults, otherResults] = apart(results);
  const busy = (f: Follow) =>
    atlas.world.matches.some(
      (m) =>
        (m.status === "live" || (m.status === "scheduled" && Date.parse(m.scheduledAt) > now)) &&
        (f.kind === "discipline" ? atlas.tournamentOf(m).discipline === f.id : atlas.touches(m, f)),
    );
  const idle = game
    ? []
    : atlas.world.follows.filter((f) => f.kind !== "tournament" && !busy(f) && nameOf(atlas, f));

  const { why, mine: own } = picked
    ? // The viewer's own pick needs no reason beyond theirs, unless it is one they follow.
      reason(atlas, picked, game).mine
      ? reason(atlas, picked, game)
      : { why: undefined, mine: false }
    : lead
      ? reason(atlas, lead, game)
      : { why: undefined, mine: false };

  const rows = (items: Listed[]): ReactNode =>
    items.map((item) => (
      <Row
        key={item.kind === "match" ? item.match.id : item.key}
        board={board}
        item={item}
        note={item.kind === "match" ? notes.get(item.match.id) : undefined}
      />
    ));

  return (
    <>
      <h1 className="bx-only">Live</h1>
      {/* A first visit: the welcome leads, and its game chips are the only ones on screen, so
          that a row that picks My games is not taken for the row that filters. */}
      {offering ? (
        <section className="lv-yours" aria-labelledby="lv-yours">
          <h2 id="lv-yours">Welcome to Kiming</h2>
          <p>
            Live scores, schedules and rankings for esports and chess. Pick your games and their
            matches come first.
          </p>
          <GameFollows games={whole.atlas.world.disciplines} full />
          {picks.length ? <Picked board={whole} picks={picks} /> : null}
          <div className="lv-yours-acts">
            <Link to="/following" className="lv-yours-more">
              Follow teams and players
              <ChevronRight size={15} aria-hidden />
            </Link>
            <button
              type="button"
              className="bx-btn"
              data-k={picks.length ? "main" : undefined}
              onClick={() => {
                putWelcomeAside();
                setOffering(false);
              }}
            >
              {picks.length ? "Done" : "Not now"}
            </button>
          </div>
        </section>
      ) : null}
      {games.length > 1 && !offering ? (
        <GamePicks games={games} game={game} onPick={choose} />
      ) : null}
      <div className="lv-stage" ref={stage} data-swapped={swapped ? "" : undefined}>
        {lead ? (
          <Front
            view={board.view(lead)}
            board={board}
            size={room ? "stage" : "row"}
            why={why}
            mine={own}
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
        data-one={!results.length || !(next.length || coming.length) || undefined}
      >
        {next.length || idle.length || coming.length ? (
          <div>
            {ourNext.length || idle.length ? (
              <section aria-labelledby="lv-yours-next">
                <h2 className="bx-h2" id="lv-yours-next">
                  Yours, up next
                </h2>
                {byDay(ourNext)}
                {idle.length ? <Idle atlas={atlas} follows={idle} /> : null}
              </section>
            ) : null}
            {otherNext.length || coming.length ? (
              <section aria-labelledby="lv-next">
                <h2 className="bx-h2" id="lv-next">
                  Up next
                </h2>
                {coming.length ? (
                  <div className="lv-day">
                    <h3 className="lv-day-h">Events beginning</h3>
                    <div className="lv-list">
                      {coming.map((t) => (
                        <div className="lv-part" key={t.id}>
                          <Link
                            to="/tournament/$tournamentId"
                            params={{ tournamentId: t.id }}
                            className="lv-ev"
                            data-alone=""
                          >
                            <EventFace image={t.image} game={t.discipline} size={18} />
                            <b>{nameParts(t).head}</b>
                            <small>{times.day(noonOf(t.start), now)}</small>
                            <ChevronRight size={16} aria-hidden />
                          </Link>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                {byDay(otherNext)}
              </section>
            ) : null}
          </div>
        ) : null}
        {results.length ? (
          <div>
            {ourResults.length ? (
              <section aria-labelledby="lv-yours-results">
                <h2 className="bx-h2" id="lv-yours-results">
                  Your results
                </h2>
                {byDay(ourResults)}
              </section>
            ) : null}
            {otherResults.length ? (
              <section aria-labelledby="lv-results">
                <h2 className="bx-h2" id="lv-results">
                  Results
                </h2>
                {byDay(otherResults)}
              </section>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
