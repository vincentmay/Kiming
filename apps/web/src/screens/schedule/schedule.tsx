import "./schedule.css";

import { useNavigate } from "@tanstack/react-router";
import { CalendarDays, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Atlas, Tournament } from "@bearing/domain";
import { addDays, noonOf } from "@bearing/domain/days";
import { Subscribe } from "~/parts/alerts/subscribe";
import { GamePicks, onlyGame, useGame } from "~/parts/game-picks";
import { Meta } from "~/ui/facts";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { tabSet } from "~/ui/tabs";
import { useWide } from "~/ui/wide";
import { useBoard } from "~/view/board";
import { dayNumber, families } from "~/view/events";
import { counted } from "~/view/words";
import { usePrefs } from "~/viewer/prefs";
import { Ahead, NothingAhead } from "./ahead";
import { blocksOf, dayWith, isUntimed, nearbyOf, othersSaid } from "./day";
import { EventBrief, EventCard, EventList, RunningRows, SoonRows } from "./events";
import { dayHeading, monthHeading } from "./heading";
import { Month } from "./month";
import { monthHolds } from "./month-holds";
import { ownOf } from "./own";
import { DayStrip, useSwipe } from "./strip";

const SCOPES = [
  { value: "all", label: "All" },
  { value: "mine", label: "Following" },
] as const;

/** The events opened with "Show all", by day: another day starts folded, and a day come back to
    is as it was left. */
const OPENED = tabSet("kiming.schedule.v1");

/** What the address says to show. */
interface Asked {
  day?: string;
  show?: "mine";
  view?: "month";
}

/** The games with a match in this world, and the one chosen: the same choice as on Live. */
function useOffered(atlas: Atlas) {
  const [wanted, choose] = useGame();
  const offered = useMemo(() => {
    const on = new Set<string>();
    for (const m of atlas.world.matches) {
      const d = atlas.tournament(m.tournamentId)?.discipline;
      if (d) on.add(d);
    }
    return atlas.world.disciplines.filter((d) => on.has(d.id));
  }, [atlas]);
  return { offered, game: offered.find((d) => d.id === wanted), choose };
}

/** While the one view folds away and the other opens, both are drawn: whether that is going on. */
function useTurning() {
  const [turning, setTurning] = useState(false);
  const settled = useRef(0);
  useEffect(() => () => clearTimeout(settled.current), []);
  const begin = (then: () => void) => {
    setTurning(true);
    clearTimeout(settled.current);
    settled.current = window.setTimeout(() => {
      setTurning(false);
      then();
    }, 420);
  };
  return [turning, begin] as const;
}

/**
 * The chosen day on the sky, large, with a strip of days under it that can be moved a week at a
 * time, as far as anyone likes, or as a whole month with what each day holds. Under the card each
 * event that plays that day, what the viewer follows first, then what is live, then what is
 * still to come, then what is over. An event shows what is live and next and folds the rest
 * behind one button, so that a day of three hundred chess games stays a page. The events
 * running that day, and those about to begin, stand beside the matches on a wide screen and
 * over them, as a row to swipe, on a phone.
 *
 * It answers three questions. What is on that day: the day's events. What is on in my game:
 * the row of games narrows everything, the dots under the days too. When do mine play next:
 * "What I follow" is not one day but everything ahead from the chosen day, day by day, since
 * what one person follows is a few matches a week and a day picked at random has none.
 *
 * The day and the choice of what to show are in the address: coming back from a match is
 * coming back to the same day, and a day can be sent to someone.
 */
export function Schedule({ day: asked, show, view }: Asked) {
  const board = useBoard();
  const { now, times } = board;
  const { zone } = usePrefs();
  const wide = useWide();
  const { offered, game: picked, choose: chooseGame } = useOffered(board.atlas);
  const game = picked?.id;
  const atlas = useMemo(
    () => (game ? onlyGame(board.atlas, game) : board.atlas),
    [board.atlas, game],
  );
  const longDay = useMemo(
    () => new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: zone ?? undefined }),
    [zone],
  );
  const mineOnly = show === "mine";
  const monthly = view === "month";
  const today = times.dayKey(now);
  const offset = asked ? dayNumber(asked) - dayNumber(today) : 0;
  const key = addDays(today, offset);
  const month = key.slice(0, 7);

  const navigate = useNavigate();
  // Back from another day returns to today, however many days were looked at on the way there:
  // the first step away from it is kept, the next ones take its place. The month is a place of
  // its own: back from a day picked there returns to it.
  const go = (to: Asked, replace = true) =>
    void navigate({
      to: "/schedule",
      // Only the schedule's own choices: another page's (a match's view) is not carried over.
      search: { day: asked, show, view, ...to },
      replace,
      resetScroll: false,
    });
  const toDay = (k: string, replace = !!asked) => go({ day: k === today ? undefined : k }, replace);

  const strip = useRef<HTMLDivElement>(null);
  const focusDay = () =>
    strip.current
      ?.querySelector<HTMLElement>('[aria-pressed="true"]')
      ?.focus({ preventScroll: true });
  const toToday = () => {
    toDay(today);
    // The button leaves with the press.
    if (!monthly) window.setTimeout(focusDay);
  };
  // The month shown is the chosen day's: leafing a month moves the day with it, so that the
  // card, the list under it and the address always say the same day.
  const [turning, beginTurn] = useTurning();
  const turn = (to: { day?: string } = {}) => {
    beginTurn(() => {
      // The day picked in the month is where a keyboard goes on from: its cell folded away.
      if (monthly && document.activeElement === document.body) focusDay();
    });
    go({ ...to, view: monthly ? undefined : "month" }, false);
  };

  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set(OPENED));
  const toggle = (t: Tournament) => {
    const k = `${key}|${t.id}`;
    if (!OPENED.delete(k)) OPENED.add(k);
    setOpened(new Set(OPENED));
  };
  const [more, setMore] = useState(0);

  const own = useMemo(() => ownOf(atlas), [atlas]);
  // Every match the choice of what to show leaves, with the day it is on.
  const wanted = useMemo(
    () =>
      atlas.world.matches
        .filter((m) => !mineOnly || own.yours(m))
        .map((match) => ({ match, on: times.dayKey(match.scheduledAt) })),
    [atlas, own, mineOnly, times],
  );
  const counts = useMemo(() => {
    const all = new Map<string, number>();
    const yours = new Map<string, number>();
    for (const { match, on } of wanted) {
      all.set(on, (all.get(on) ?? 0) + 1);
      if (own.yours(match)) yours.set(on, (yours.get(on) ?? 0) + 1);
    }
    return { all, own: yours };
  }, [wanted, own]);
  /** The days with a match, in order. */
  const played = [...counts.all.keys()].sort();
  const matchesOn = (is: (on: string) => boolean) =>
    wanted
      .filter((w) => is(w.on))
      .map((w) => w.match)
      .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt));
  const day = dayWith({
    key,
    today,
    now,
    times,
    atlas,
    own,
    matches: matchesOn((on) => on === key),
  });
  const ahead = mineOnly ? matchesOn((on) => on >= key) : [];
  // The browser holds the matches of the last weeks: of a day before the first of them nothing
  // is known here, which is not the same as nothing played.
  const heldFrom = useMemo(() => {
    const starts = atlas.world.matches.map((m) => m.scheduledAt);
    return times.dayKey(starts.reduce((a, b) => (b < a ? b : a), new Date(now).toISOString()));
  }, [atlas, now, times]);
  const before = key < heldFrom;

  /** The month before or after. */
  const leaf = (by: number) => {
    const to = new Date(noonOf(`${month}-15`));
    to.setUTCMonth(to.getUTCMonth() + by);
    // Another month opens on its first day with matches (today, in this month), not on the
    // same day of the month as before, which may hold nothing.
    const next = to.toISOString().slice(0, 7);
    toDay(
      next === today.slice(0, 7) ? today : (played.find((k) => k.startsWith(next)) ?? `${next}-01`),
    );
  };
  const monthSwipes = useSwipe((by) => {
    if (by > 0 || month > heldFrom.slice(0, 7)) leaf(by);
  });
  // Only worked out while the month is in sight.
  const holds =
    monthly || turning
      ? monthHolds({
          atlas,
          own,
          times,
          month,
          game,
          mineOnly,
          wanted: wanted.map((w) => w.match),
        })
      : undefined;

  const { leads, others } = blocksOf(day);
  // The sections of one festival stand together, under its name said once.
  const cards = families(leads, (b) => b.t);
  const briefs = families(others, (b) => b.t);
  const { shown, running, soon } = nearbyOf(day, game, mineOnly);
  const untimed = isUntimed(day, running);

  const heading = monthly
    ? monthHeading({ month, today, heldFrom, perDay: counts.all, spans: holds?.spans ?? [] })
    : dayHeading({
        day,
        offset,
        longDay,
        ahead: mineOnly ? ahead.length : undefined,
        count: before
          ? ""
          : untimed
            ? "Times not known yet"
            : day.matches.length
              ? counted(day.matches.length, game === "chess" ? "game" : "match")
              : `No ${game === "chess" ? "games" : "matches"}`,
        yours: counts.own.get(key) ?? 0,
      });

  // The other events: beside the matches with room, else under them as rows to swipe. On a day
  // with no match in sight they are what there is, and stand in its place.
  const nearby =
    running.length || soon.length ? (
      <>
        {running.length ? (
          <EventList said={mineOnly ? "Your events running" : "Also running"}>
            <RunningRows day={day} events={running} shown={shown} />
          </EventList>
        ) : null}
        {soon.length ? (
          <EventList
            said={
              mineOnly
                ? "Your events beginning"
                : key === today
                  ? "Beginning soon"
                  : "Beginning in the week after"
            }
          >
            <SoonRows day={day} events={soon} />
          </EventList>
        ) : null}
      </>
    ) : null;
  const bare = !mineOnly && !day.matches.length;

  /** Where a day without a match leads: the next one that has something, or else the last. */
  const onward = () => {
    if (before) return { word: "Go to", to: played.find((k) => k >= heldFrom) };
    const later = played.find((k) => k > key);
    if (later) return { word: "Next matches:", to: later };
    // The events that begin until then, whose times are not known yet, are listed under it.
    const begins = shown
      .map((t) => t.start)
      .filter((k) => k > key)
      .sort()[0];
    if (begins) return { word: "Next:", to: begins };
    return { word: "Last matches:", to: played.filter((k) => k < key).at(-1) };
  };
  const drawn = {
    day,
    board,
    isOpen: (t: Tournament) => opened.has(`${key}|${t.id}`),
    onToggle: toggle,
  };

  return (
    <>
      {offered.length > 1 ? <GamePicks games={offered} game={game} onPick={chooseGame} /> : null}
      <TopCard className="bx-stage bx-dayc">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <div>
              <h1>{heading.name}</h1>
              <p>
                <Meta facts={heading.line} />
              </p>
            </div>
            <div className="bx-eh-acts">
              {/* Its place is kept while today is shown, so that nothing beside it jumps. */}
              <button
                type="button"
                className="bx-btn bx-today"
                data-k="quiet"
                disabled={!offset}
                aria-hidden={!offset}
                onClick={toToday}
              >
                Today
              </button>
              <button
                type="button"
                className="bx-jump"
                aria-pressed={monthly}
                onClick={() => turn()}
              >
                <CalendarDays size={17} strokeWidth={2.2} aria-hidden />
                Month
              </button>
              <div className="bx-scope" role="group" aria-label="Which matches">
                {SCOPES.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    aria-pressed={(o.value === "mine") === mineOnly}
                    onClick={() => go({ show: o.value === "mine" ? "mine" : undefined })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <Subscribe />
            </div>
          </div>
          {/* The week of days and the month fold into one another: the one closes as the
              other opens, and only the one in sight can be reached. */}
          <div className="bx-cal" data-moving={turning ? "" : undefined}>
            <div className="bx-fold" data-open={monthly ? undefined : ""} inert={monthly}>
              <div>
                <DayStrip
                  row={strip}
                  offset={offset}
                  keyAt={(i) => addDays(today, i)}
                  first={heldFrom}
                  counts={counts}
                  now={now}
                  times={times}
                  onPick={(i) => toDay(addDays(today, i))}
                />
              </div>
            </div>
            <div className="bx-fold" data-open={monthly ? "" : undefined} inert={!monthly}>
              <div {...monthSwipes}>
                {holds ? (
                  <Month
                    board={board}
                    month={month}
                    chosen={key}
                    today={today}
                    facts={holds.facts}
                    spans={holds.spans}
                    lanes={wide ? 4 : 3}
                    wide={wide}
                    // A day picked opens it: the month folds into its week, the day's matches
                    // right under it.
                    onPick={(k) => turn({ day: k === today ? undefined : k })}
                    onMonth={leaf}
                    first={heldFrom.slice(0, 7)}
                  />
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </TopCard>
      {/* The month is a way to pick a day: the day's matches come once one is picked. With nobody
          followed there is nothing in it to pick, and what to do about it is said. */}
      {monthly && !(mineOnly && !atlas.world.follows.length) ? null : (
        <div className="bx-one bx-sched" data-alone={wide && (bare || !nearby) ? "" : undefined}>
          <div>
            {!mineOnly ? (
              <>
                {cards.map((group) => (
                  <EventCard key={group[0]!.t.id} group={group} {...drawn} />
                ))}
                {briefs.length ? (
                  <>
                    <div className="bx-cap">
                      <span>{othersSaid(day, leads, others)}</span>
                      <span>{counted(briefs.length, "event")}</span>
                    </div>
                    <div className="bx-sevls">
                      {briefs.map((group) => (
                        <EventBrief key={group[0]!.t.id} group={group} {...drawn} />
                      ))}
                    </div>
                  </>
                ) : null}
              </>
            ) : ahead.length ? (
              <Ahead
                day={day}
                board={board}
                matches={ahead}
                longDay={longDay}
                more={more}
                onMore={() => setMore(more + 1)}
              />
            ) : (
              <NothingAhead
                follows={!!atlas.world.follows.length}
                onToday={offset > 0 ? toToday : undefined}
              />
            )}
            {bare ? (
              <>
                <NoMatches
                  said={
                    before
                      ? `The schedule goes back to ${times.date(noonOf(heldFrom))}. Older results are on the pages of events, teams and players.`
                      : untimed
                        ? "No match times are known for this day yet."
                        : `No ${picked?.name ?? "matches"} on this day.`
                  }
                  {...onward()}
                  sayDay={(k) => times.day(noonOf(k), now)}
                  onGo={(k) => toDay(k, false)}
                />
                {nearby}
              </>
            ) : null}
          </div>
          {wide && !bare && nearby ? <div>{nearby}</div> : null}
        </div>
      )}
      {/* On a phone the day's own matches come first; events beginning soon follow them. */}
      {wide || monthly || bare ? null : nearby}
    </>
  );
}

/** A day with nothing on it says so, and leads to one that has something (`to`). */
function NoMatches({
  said,
  word,
  to,
  sayDay,
  onGo,
}: {
  said: string;
  word: string;
  to?: string;
  sayDay: (day: string) => string;
  onGo: (day: string) => void;
}) {
  return (
    <div className="bx-none">
      <p>{said}</p>
      {to ? (
        <button type="button" className="bx-btn" data-k="quiet" onClick={() => onGo(to)}>
          {`${word} ${sayDay(to)}`}
          <ChevronRight size={16} strokeWidth={2.4} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
