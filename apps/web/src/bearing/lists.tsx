import {
  type Atlas,
  type DisciplineId,
  type Follow,
  type Match,
  type Move,
  type Tournament,
  champion,
  dateRange,
  crestImage,
  form,
  inkFor,
  signatureOf,
  winnerOf,
} from "@bearing/domain";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Star,
  Users,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { usePrefs } from "../lib/prefs";
import { FollowAlerts } from "./alerts";
import {
  type Listed,
  bundle,
  didWin,
  gamesOf as followedGames,
  scoreLine,
  upcomingForYou,
} from "../lib/view";
import { useMoves } from "../lib/rosters";
import { useFollow } from "../lib/world";
import { useAccount, useOwnCalendar } from "../lib/account";
import { siteUrl } from "../lib/backend";
import { AddToCalendar } from "./calendar";
import { type Board, useBoard, useWide } from "./board";
import { Go } from "./links";
import { type Dot, type SideView, heat, fieldPlace, plainName, sideOf } from "./model";
import { orgById, orgSide, teamsOf } from "./orgs";
import { GameFollows, GamePicks, onlyGame, useGame } from "./games";
import { type DayFacts, type EventSpan, Month } from "./month";
import { MatchRow, RoundLine, conditionOf } from "./rows";
import { CardSky } from "./sky";
import { type Times, until } from "./time";
import {
  Disc,
  Dots,
  EventFace,
  GameIcon,
  Flag,
  FollowStar,
  Later,
  type FactIn,
  Meta,
  Ping,
  Tick,
  TopCard,
  fact,
} from "./ui";
import { MoveRow } from "./roster";
import { type FidePlayer, useFidePlayer } from "../lib/fide";
import "./pages-lists.css";

const DAY = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------------------------
// Schedule

const SCOPES = [
  { value: "all", label: "Everything" },
  { value: "mine", label: "Following" },
] as const;

const dayNumber = (date: string) => Math.round(Date.parse(`${date}T12:00:00Z`) / DAY);

/** How many small dots stand under a day for its number of matches: a busy day has three. */
const busy = (count: number) => (count === 0 ? 0 : count <= 2 ? 1 : count <= 6 ? 2 : 3);

/**
 * An event's name in two parts where it is one section of a series: "London Chess Classic 2026"
 * and "Masters". Several sections play on one day, and their names differ only at the end, which
 * a narrow row would cut off; the part is said on its own line so that it is never lost.
 */
function nameParts(t: Tournament): { head: string; part?: string } {
  const series = t.series?.trim();
  // Only where a mark sets the part off: "PGL Major Singapore 2026" is one name, not two.
  const after = series && t.name.startsWith(series) ? t.name.slice(series.length) : "";
  if (series && /^\s*[:–—\-|,(]/.test(after)) {
    const part = after
      .replace(/^[\s:–—\-|,]+/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (part) return { head: series, part };
  }
  return { head: t.name };
}

/** The small line under an event's name: its game as a chip, its part in bold, then the rest. */
function EventLine({ game, part, rest }: { game?: string; part?: string; rest: string[] }) {
  return (
    <small>
      <Meta facts={[fact.tag(game), fact.lead(part), ...rest]} />
    </small>
  );
}

/** The matches one list line holds: one match, or a whole round. */
const held = (item: Listed): Match[] => (item.kind === "match" ? [item.match] : item.matches);

/** "Round 9", "Rounds 1–6", or "6 rounds" where they are not numbered in a run. */
function roundsSaid(names: string[]): string {
  // A stage that is not told in rounds ("Matches") says nothing a count of games does not.
  if (!names.some((n) => n.startsWith("Round"))) return "";
  const numbers = names.map((n) => /^Round (\d+)$/.exec(n)?.[1]).map(Number);
  if (names.length === 1) return names[0] || "1 round";
  const run = numbers.every((n, i) => n > 0 && (i === 0 || n === numbers[i - 1]! + 1));
  return run ? `Rounds ${numbers[0]}–${numbers.at(-1)}` : `${names.length} rounds`;
}

/** "30 games" of chess, "8 matches" of anything else. */
function gamesOf(t: Tournament, n: number): string {
  return t.discipline === "chess" ? counted(n, "game", "games") : counted(n, "match", "matches");
}

/** How many of what is next an event shows before the rest waits behind "Show all". */
const NEXT_SHOWN = 2;

/** How many matches of the viewer's own the list of what is ahead holds. */
const AHEAD = 40;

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
export function Schedule({
  day: asked,
  show: showing,
  view: looking,
}: {
  day?: string;
  show?: "mine";
  view?: "month";
}) {
  const board = useBoard();
  const { now, times } = board;
  const { zone } = usePrefs();
  const wide = useWide();
  const navigate = useNavigate();
  // One game, or all of them: the same choice as on Live.
  const [wantedGame, chooseGame] = useGame();
  const offered = useMemo(() => {
    const on = new Set<string>();
    for (const m of board.atlas.world.matches) {
      const d = board.atlas.tournament(m.tournamentId)?.discipline;
      if (d) on.add(d);
    }
    return board.atlas.world.disciplines.filter((d) => on.has(d.id));
  }, [board.atlas]);
  const game = offered.some((d) => d.id === wantedGame) ? wantedGame : undefined;
  const atlas = useMemo(
    () => (game ? onlyGame(board.atlas, game) : board.atlas),
    [board.atlas, game],
  );
  const scope: (typeof SCOPES)[number]["value"] = showing === "mine" ? "mine" : "all";
  const todayKey = times.dayKey(now);
  /** The date so many days from today, as a day's key. */
  const keyAt = (i: number) =>
    new Date(Date.parse(`${todayKey}T12:00:00Z`) + i * DAY).toISOString().slice(0, 10);
  const offset = asked ? dayNumber(asked) - dayNumber(todayKey) : 0;
  // A change of day or of what is shown replaces the address: back leaves the schedule, and
  // does not step through every day that was looked at.
  const go = (to: { day?: string; show?: "mine"; view?: "month" }) =>
    void navigate({
      to: "/schedule",
      search: (prev) => ({ ...prev, ...to }),
      replace: true,
      resetScroll: false,
    });
  const setOffset = (to: number) => go({ day: to === 0 ? undefined : keyAt(to) });
  const setScope = (to: (typeof SCOPES)[number]["value"]) =>
    go({ show: to === "mine" ? "mine" : undefined });
  // The month shown is the chosen day's, moved by as many months as the viewer leafed.
  const monthly = looking === "month";
  const [shift, setShift] = useState(0);
  // While the one view folds away and the other opens, both are drawn.
  const [moving, setMoving] = useState(false);
  const settled = useRef(0);
  useEffect(() => () => clearTimeout(settled.current), []);
  const turn = () => {
    setShift(0);
    setMoving(true);
    clearTimeout(settled.current);
    settled.current = window.setTimeout(() => setMoving(false), 420);
    go({ view: monthly ? undefined : "month" });
  };
  // The events opened with "Show all", by day, so that another day starts folded again.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const span = wide ? 10 : 7;
  // The first day shown; today sits a few days in, so that yesterday is at hand.
  const lead = wide ? 3 : 2;
  const [first, setFirst] = useState<number>();
  // A day asked for by the address that the strip does not hold moves the strip to it.
  const start = first ?? (offset >= -lead && offset < span - lead ? -lead : offset - lead);
  const offsets = Array.from({ length: span }, (_, i) => start + i);
  const day = now + offset * DAY;
  const key = keyAt(offset);
  const move = (by: number) => {
    setFirst(start + by);
    setOffset(offset + by);
  };
  const show = (to: number) => {
    setOffset(to);
    setFirst(to < start || to >= start + span ? to - lead : start);
  };
  const today = () => {
    setFirst(undefined);
    setOffset(0);
  };
  const toggle = (id: string) => {
    const next = new Set(opened);
    const k = `${key}|${id}`;
    if (!next.delete(k)) next.add(k);
    setOpened(next);
  };
  const longDay = useMemo(
    () => new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: zone ?? undefined }),
    [zone],
  );

  // The chosen day stays in sight in the strip, which scrolls where it does not fit.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = strip.current;
    const on = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !on || box.scrollWidth <= box.clientWidth) return;
    box.scrollTo({
      left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2,
      behavior: "smooth",
    });
  }, [offset, start]);

  // What the viewer follows includes matches a followed team only reaches by winning first.
  const coming = upcomingForYou(atlas);
  const maybe = new Set(coming.map((u) => u.match.id));
  const ifs = new Map(coming.map((u) => [u.match.id, conditionOf(atlas, u)]));
  const mine = (m: Match) => atlas.isFollowed(m) || maybe.has(m.id);
  const wanted = atlas.world.matches.filter((m) => scope === "all" || mine(m));
  const perDay = new Map<string, number>();
  const ownPerDay = new Map<string, number>();
  for (const m of wanted) {
    const k = times.dayKey(m.scheduledAt);
    perDay.set(k, (perDay.get(k) ?? 0) + 1);
    if (mine(m)) ownPerDay.set(k, (ownPerDay.get(k) ?? 0) + 1);
  }
  // The month: each of its days with what it holds, and the events that run through it, each
  // to be drawn as one bar over its days. Only worked out while the month is in sight.
  const at = new Date(Date.parse(`${key.slice(0, 7)}-15T12:00:00Z`));
  at.setUTCMonth(at.getUTCMonth() + shift);
  const month = at.toISOString().slice(0, 7);
  const facts = new Map<string, DayFacts>();
  const spans: EventSpan[] = [];
  if (monthly || moving) {
    const following = new Set(
      atlas.world.follows.filter((f) => f.kind === "tournament").map((f) => f.id),
    );
    // The month and the ends of its neighbours that the grid shows.
    const from = new Date(at.getTime() - 24 * DAY).toISOString().slice(0, 10);
    const to = new Date(at.getTime() + 24 * DAY).toISOString().slice(0, 10);
    const playing = new Set<string>();
    for (const m of wanted) {
      const k = times.dayKey(m.scheduledAt);
      if (k < from || k > to) continue;
      playing.add(m.tournamentId);
      const d = facts.get(k) ?? { n: 0, own: [] };
      d.n += 1;
      for (const side of m.sides) {
        const id = side.competitorId;
        if (id && atlas.followsCompetitor(id) && !d.own.includes(id)) d.own.push(id);
      }
      facts.set(k, d);
    }
    // A festival's sections (Masters, Swiss, Juniors) are one thing on a calendar.
    const families = new Map<string, EventSpan & { tier: number }>();
    for (const t of atlas.world.tournaments) {
      if (game && t.discipline !== game) continue;
      if (t.end < from || t.start > to) continue;
      const own = following.has(t.id);
      if (scope === "mine" && !own && !playing.has(t.id)) continue;
      // A league of months is the ground a month stands on, not something on in it: its match
      // days say so, each on its day.
      if (!own && dayNumber(t.end) - dayNumber(t.start) > 45) continue;
      // The year is the calendar's own.
      const name = nameParts(t).head.replace(/\s+20\d\d(?:[/-]\d{2,4})?$/, "");
      const k = `${t.discipline}|${name}`;
      const tier = "SABCD".indexOf(t.tier);
      const had = families.get(k);
      if (!had) families.set(k, { t, name, start: t.start, end: t.end, own, tier });
      else {
        if (t.start < had.start) had.start = t.start;
        if (t.end > had.end) had.end = t.end;
        if (tier < had.tier) Object.assign(had, { t, tier });
        had.own ||= own;
      }
    }
    spans.push(
      ...[...families.values()].sort(
        (x, y) =>
          Number(y.own) - Number(x.own) || x.tier - y.tier || x.start.localeCompare(y.start),
      ),
    );
  }
  const matches = wanted
    .filter((m) => times.dayKey(m.scheduledAt) === key)
    .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt));
  const own = ownPerDay.get(key) ?? 0;
  // What I follow: everything of the viewer's from the chosen day on, day by day.
  const ahead =
    scope === "mine"
      ? wanted
          .filter((m) => times.dayKey(m.scheduledAt) >= key)
          .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt))
          .slice(0, AHEAD)
      : [];
  const agenda = new Map<string, Match[]>();
  for (const m of ahead) {
    const k = times.dayKey(m.scheduledAt);
    agenda.set(k, [...(agenda.get(k) ?? []), m]);
  }
  // On a day with nothing, the way to the next day that has something.
  const later = [...perDay.keys()].filter((k) => k > key).sort()[0];

  const followed = new Set(
    atlas.world.follows.filter((f) => f.kind === "tournament").map((f) => f.id),
  );
  // The viewer's own games come before the rest, as their own leagues do in a football app;
  // within them, and then among the rest, the bigger events first.
  const games = followedGames(atlas);
  const tier = (t: Tournament) =>
    (games.size && !games.has(t.discipline) ? 5 : 0) + "SABCD".indexOf(t.tier);

  // The day's matches, event by event, the way a sports app lists its leagues: what the viewer
  // follows, then the biggest events, and among events of a size what is live, then what is
  // still to come, then what is over.
  const groups = new Map<string, Match[]>();
  for (const m of matches) groups.set(m.tournamentId, [...(groups.get(m.tournamentId) ?? []), m]);
  const blocks = [...groups]
    .flatMap(([id, list]) => {
      const t = atlas.tournament(id);
      if (!t) return [];
      const own = followed.has(id) || list.some(mine);
      const state = list.some((m) => m.status === "live")
        ? 0
        : list.some((m) => m.status === "scheduled")
          ? 1
          : 2;
      return [{ t, list, own, state }];
    })
    .sort(
      (x, y) =>
        Number(y.own) - Number(x.own) ||
        tier(x.t) - tier(y.t) ||
        x.state - y.state ||
        x.list[0]!.scheduledAt.localeCompare(y.list[0]!.scheduledAt),
    );
  // What leads the day in full: what the viewer follows and the top events, and on a day without
  // either the first two. Every other event is one line, opened in place.
  const leads = blocks.filter((b, i) => b.own || tier(b.t) === 0 || i < 2);
  const others = blocks.filter((b) => !leads.includes(b));

  // The events with nothing on this day, which no block leads to: those running, and those
  // about to begin. The events that play today are under their own names above.
  const shown = atlas.world.tournaments.filter(
    (t) =>
      !groups.has(t.id) &&
      (!game || t.discipline === game) &&
      (scope === "all" || followed.has(t.id) || wanted.some((m) => m.tournamentId === t.id)),
  );
  const running = shown
    .filter((t) => t.start <= key && key <= t.end)
    .sort((x, y) => tier(x) - tier(y) || x.start.localeCompare(y.start));
  const soon = shown
    .filter((t) => t.start > key && dayNumber(t.start) - dayNumber(key) <= 14)
    .sort((x, y) => tier(x) - tier(y) || x.start.localeCompare(y.start))
    .slice(0, 8)
    .sort((x, y) => x.start.localeCompare(y.start));

  /** Where an event stands on the chosen day: its stage, and which of its days this is. */
  const standingOn = (t: Tournament) => {
    const stage = t.stages.find((s) => s.start <= key && key <= s.end);
    const days = dayNumber(t.end) - dayNumber(t.start) + 1;
    return [
      stage && t.stages.length > 1 ? stage.name : undefined,
      days > 1 ? `Day ${dayNumber(key) - dayNumber(t.start) + 1} of ${days}` : undefined,
    ].filter((x): x is string => !!x);
  };
  const eventRow = (t: Tournament, note: string[]) => {
    const { head, part } = nameParts(t);
    return (
      <Go key={t.id} to={{ kind: "tournament", id: t.id }} className="bx-evl">
        <EventFace image={t.image} game={t.discipline} size={30} />
        <span>
          <b>{head}</b>
          <EventLine game={atlas.discipline(t.discipline).short} part={part} rest={note} />
        </span>
      </Go>
    );
  };

  const startsOf = (t: Tournament) => {
    const day = times.day(`${t.start}T12:00:00Z`, now);
    return [`Starts ${/^(Today|Tomorrow)$/.test(day) ? day.toLowerCase() : day}`];
  };

  /** One event's matches of the day: what matters in rows, the rest behind one button. */
  const block = (t: Tournament, list: Match[]) => {
    const items = bundle(atlas, list);
    let next = 0;
    const kept = items.map((item) => {
      const ms = held(item);
      if (ms.some(mine) || ms.some((m) => m.status === "live")) return true;
      if (ms.some((m) => m.status === "scheduled") && next < NEXT_SHOWN) {
        next += 1;
        return true;
      }
      return false;
    });
    const hidden = items.filter((_, i) => !kept[i]);
    const rest = hidden.flatMap(held);
    const played = rest.filter((m) => m.status === "finished").length;
    const ahead = rest.length - played;
    const games = (n: number) => gamesOf(t, n);
    // An event whose whole day is played rounds says so under its name: each round would only
    // lead to the event's page, which the name already does.
    const rounds = hidden.flatMap((item) => (item.kind === "round" ? [item] : []));
    const quiet = !hidden.some((item) => item.kind === "match") && kept.every((k) => !k);
    const over = quiet
      ? [
          roundsSaid(rounds.map((r) => atlas.roundOf(r.matches[0]!)?.name ?? "")),
          `${games(played)} played`,
        ].filter(Boolean)
      : [];
    // One row behind a button is no shorter than the row itself.
    const folds = !quiet && hidden.length > 1;
    const open = !folds || opened.has(`${key}|${t.id}`);
    const rows = quiet ? [] : open ? items : items.filter((_, i) => kept[i]);
    const summary =
      played && ahead
        ? `${played} played, ${ahead} later`
        : played
          ? `${games(played)} played`
          : `${ahead} later`;
    const { head, part } = nameParts(t);
    return (
      <section key={t.id} className="bx-sev" data-quiet={rows.length ? undefined : ""}>
        <Go to={{ kind: "tournament", id: t.id }} className="bx-sev-h">
          <EventFace image={t.image} game={t.discipline} size={30} />
          <span>
            <b>{head}</b>
            <EventLine
              game={atlas.discipline(t.discipline).short}
              part={part}
              rest={quiet ? over : standingOn(t)}
            />
          </span>
          <ChevronRight size={18} strokeWidth={2.4} aria-hidden />
        </Go>
        {rows.length ? (
          <div className="bx-rows">
            {rows.map((item) =>
              item.kind === "match" ? (
                <MatchRow
                  key={item.match.id}
                  match={item.match}
                  board={board}
                  inEvent
                  above={standingOn(t)}
                />
              ) : (
                <RoundLine key={item.key} matches={item.matches} board={board} inEvent />
              ),
            )}
          </div>
        ) : null}
        {folds ? (
          <button
            type="button"
            className="bx-sev-more"
            aria-expanded={open}
            onClick={() => toggle(t.id)}
          >
            <span>{open ? "" : summary}</span>
            <b>
              {open ? "Show less" : `Show all ${list.length}`}
              <ChevronDown size={16} strokeWidth={2.6} aria-hidden />
            </b>
          </button>
        ) : null}
      </section>
    );
  };

  /** A smaller event of the day as one line: its name, and how its day stands, opened in place. */
  const brief = (t: Tournament, list: Match[]) => {
    const open = opened.has(`${key}|${t.id}`);
    const live = list.filter((m) => m.status === "live").length;
    const next = list.find((m) => m.status === "scheduled");
    const played = list.filter((m) => m.status === "finished").length;
    const state = live ? `${live} live` : next ? times.clock(next.scheduledAt) : "Final";
    const { head, part } = nameParts(t);
    return (
      <section key={t.id} className="bx-sevl" data-open={open ? "" : undefined}>
        <div className="bx-sevl-h">
          <Go to={{ kind: "tournament", id: t.id }} className="bx-sevl-go">
            <EventFace image={t.image} game={t.discipline} size={30} />
            <span>
              <b>{head}</b>
              <EventLine
                game={atlas.discipline(t.discipline).short}
                part={part}
                rest={live || next ? [] : [`${gamesOf(t, played)} played`]}
              />
            </span>
          </Go>
          <button
            type="button"
            className="bx-sevl-t"
            aria-expanded={open}
            aria-label={`${gamesOf(t, list.length)} of ${t.name}`}
            onClick={() => toggle(t.id)}
          >
            <span data-live={live ? "" : undefined}>
              {live ? <Ping /> : null}
              {state}
            </span>
            <ChevronDown size={18} strokeWidth={2.6} aria-hidden />
          </button>
        </div>
        {open ? (
          <div className="bx-rows">
            {bundle(atlas, list).map((item) =>
              item.kind === "match" ? (
                <MatchRow key={item.match.id} match={item.match} board={board} inEvent />
              ) : (
                <RoundLine key={item.key} matches={item.matches} board={board} inEvent />
              ),
            )}
          </div>
        ) : null}
      </section>
    );
  };

  const said = times.day(day, now);
  const name = /^(Today|Tomorrow|Yesterday)$/.test(said) ? said : longDay.format(day);
  const count = `${matches.length || "No"} ${matches.length === 1 ? "match" : "matches"}`;
  const line = [
    fact.lead(`${times.dayOfMonth(day)} ${times.month(day)}`),
    scope === "mine" ? (ahead.length ? `${ahead.length} of yours from here on` : "") : count,
    scope === "all" && own ? `${own} of yours` : "",
  ];
  const moved = offset !== 0 || first !== undefined;

  return (
    <>
      <TopCard className="bx-stage bx-dayc">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <div>
              <h1>{name}</h1>
              <p>
                <Meta facts={line} />
              </p>
            </div>
            <div className="bx-eh-acts">
              {moved ? (
                <button type="button" className="bx-btn" data-k="quiet" onClick={today}>
                  Today
                </button>
              ) : null}
              <button
                type="button"
                className="bx-jump"
                aria-pressed={monthly}
                aria-label={monthly ? "Show the week" : "Show the month"}
                title={monthly ? "Week" : "Month"}
                onClick={turn}
              >
                <CalendarDays size={18} strokeWidth={2.2} aria-hidden />
              </button>
              <div className="bx-scope" role="group" aria-label="Which matches">
                {SCOPES.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    aria-pressed={o.value === scope}
                    onClick={() => setScope(o.value)}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {/* The week of days and the month fold into one another: the one closes as the
              other opens, and only the one in sight can be reached. */}
          <div className="bx-cal" data-moving={moving ? "" : undefined}>
            <div className="bx-fold" data-open={monthly ? undefined : ""} inert={monthly}>
              <div>
                <div className="bx-strip">
                  <button
                    type="button"
                    className="bx-wk"
                    data-to="back"
                    aria-label="A week earlier"
                    onClick={() => move(-7)}
                  >
                    <ChevronLeft size={18} strokeWidth={2.4} aria-hidden />
                  </button>
                  <div className="bx-picks" role="group" aria-label="Day" ref={strip}>
                    {offsets.map((i) => {
                      const d = now + i * DAY;
                      const k = keyAt(i);
                      const n = perDay.get(k) ?? 0;
                      const dots = busy(n);
                      const amber = ownPerDay.get(k) ? 1 : 0;
                      return (
                        <button
                          key={i}
                          type="button"
                          aria-pressed={i === offset}
                          aria-label={`${times.date(d)}, ${n} ${n === 1 ? "match" : "matches"}`}
                          onClick={() => setOffset(i)}
                        >
                          <small>{i === 0 ? "Today" : times.weekday(d)}</small>
                          {times.dayOfMonth(d)}
                          <span className="bx-pdots" aria-hidden>
                            {Array.from({ length: dots }, (_, j) => (
                              <i key={j} data-k={j >= dots - amber ? "mine" : undefined} />
                            ))}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="bx-wk"
                    data-to="on"
                    aria-label="A week later"
                    onClick={() => move(7)}
                  >
                    <ChevronRight size={18} strokeWidth={2.4} aria-hidden />
                  </button>
                </div>
              </div>
            </div>
            <div className="bx-fold" data-open={monthly ? "" : undefined} inert={!monthly}>
              <div>
                {monthly || moving ? (
                  <Month
                    board={board}
                    month={month}
                    chosen={key}
                    today={todayKey}
                    facts={facts}
                    spans={spans}
                    lanes={wide ? 3 : 2}
                    wide={wide}
                    onPick={(k) => {
                      setShift(0);
                      show(dayNumber(k) - dayNumber(todayKey));
                    }}
                    onMonth={(by) => setShift(shift + by)}
                  />
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </TopCard>
      {offered.length > 1 ? <GamePicks games={offered} game={game} onPick={chooseGame} /> : null}
      <div className="bx-one bx-sched">
        <div>
          {scope === "mine" ? (
            agenda.size ? (
              [...agenda].map(([k, list]) => {
                const at = `${k}T12:00:00Z`;
                const said = times.day(at, now);
                const near = /^(Today|Tomorrow|Yesterday)$/.test(said);
                return (
                  <section key={k} className="bx-agd">
                    <h2 className="bx-agd-h">
                      <b>{near ? said : longDay.format(Date.parse(at))}</b>
                      <span>
                        {times.dayOfMonth(at)} {times.month(at)}
                      </span>
                    </h2>
                    <div className="bx-rows">
                      {list.map((m) => (
                        <MatchRow key={m.id} match={m} board={board} note={ifs.get(m.id)} />
                      ))}
                    </div>
                  </section>
                );
              })
            ) : (
              <div className="bx-none">
                <p>
                  {atlas.world.follows.length
                    ? "Nothing you follow is scheduled from this day on."
                    : "You follow no one yet."}
                </p>
                {atlas.world.follows.length ? (
                  offset > 0 ? (
                    <button type="button" className="bx-btn" data-k="quiet" onClick={today}>
                      Today
                    </button>
                  ) : null
                ) : (
                  <Link to="/following" className="bx-btn" data-k="quiet">
                    Find a team or a player
                    <ChevronRight size={16} strokeWidth={2.4} aria-hidden />
                  </Link>
                )}
              </div>
            )
          ) : (
            <>
              {leads.map(({ t, list }) => block(t, list))}
              {others.length ? (
                <>
                  <div className="bx-cap">
                    <span>{leads.length ? "More events" : "Events"}</span>
                    <span>{others.length}</span>
                  </div>
                  <div className="bx-sevls">{others.map(({ t, list }) => brief(t, list))}</div>
                </>
              ) : null}
              {matches.length ? null : (
                <div className="bx-none">
                  <p>
                    {game
                      ? `No ${offered.find((d) => d.id === game)?.name ?? "matches"} on this day.`
                      : "Nothing is on this day."}
                  </p>
                  {later ? (
                    <button
                      type="button"
                      className="bx-btn"
                      data-k="quiet"
                      onClick={() => show(dayNumber(later) - dayNumber(times.dayKey(now)))}
                    >
                      {times.day(`${later}T12:00:00Z`, now)}
                      <ChevronRight size={16} strokeWidth={2.4} aria-hidden />
                    </button>
                  ) : null}
                </div>
              )}
            </>
          )}
        </div>
        {wide ? (
          <div>
            {running.length ? (
              <>
                <div className="bx-cap">
                  <span>Also running</span>
                </div>
                <div className="bx-panel">{running.map((t) => eventRow(t, standingOn(t)))}</div>
              </>
            ) : null}
            {soon.length ? (
              <>
                <div className="bx-cap">
                  <span>Beginning soon</span>
                </div>
                <div className="bx-panel">{soon.map((t) => eventRow(t, startsOf(t)))}</div>
              </>
            ) : null}
          </div>
        ) : running.length || soon.length ? (
          // On a phone one row to swipe, under the day: the events running with nothing on it,
          // then those about to begin, each saying when.
          <div className="bx-sched-evs">
            <div className="bx-cap">
              <span>{running.length ? "Also running" : "Beginning soon"}</span>
            </div>
            <div className="bx-panel">
              {running.map((t) => eventRow(t, standingOn(t)))}
              {soon.map((t) => eventRow(t, startsOf(t)))}
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Things that can be followed: a team, a player, an event, a whole game, an organisation

export interface Target {
  follow: Follow;
  name: string;
  /** What kind of thing it is, in words, with its game as a chip. */
  kind: FactIn[];
  /** The game's short name, for a team or player: two teams of one organisation share a name. */
  game?: string;
  /** Its disc: a colour for teams, players and organisations; an icon for the rest. */
  disc: ReactNode;
  side?: SideView;
}

export function target(atlas: Atlas, follow: Follow): Target | undefined {
  const plain = (icon: ReactNode) => (
    <span className="bx-disc bx-disc-plain" style={{ "--s": "26px" } as never} aria-hidden>
      {icon}
    </span>
  );
  switch (follow.kind) {
    case "team":
    case "player": {
      const c = atlas.competitor(follow.id);
      if (!c) return undefined;
      // A small disc is too small for letters beside a mark; one with no mark keeps its
      // letters, or it would be an empty circle (dark on a dark ground).
      const own = sideOf(atlas, follow.id);
      const side = { ...own, short: own.image ? "" : own.short };
      const game = atlas.discipline(c.discipline).short;
      return {
        follow,
        name: side.name,
        kind: [fact.tag(game), c.kind === "team" ? "Team" : "Player"],
        game,
        disc: <Disc side={side} size={26} />,
        side,
      };
    }
    case "organization": {
      const o = orgById(atlas, follow.id);
      if (!o) return undefined;
      // An organisation has no mark of its own: its best team's stands for it (`orgs.ts`).
      const teams = teamsOf(atlas, o);
      const games = [...new Set(teams.map((c) => atlas.discipline(c.discipline).short))];
      const side: SideView = { ...orgSide(atlas, o, teams), short: "" };
      return {
        follow,
        name: o.name,
        kind: [...games.map(fact.tag), "Organisation"],
        disc: <Disc side={side} size={26} />,
      };
    }
    case "tournament": {
      const t = atlas.tournament(follow.id);
      if (!t) return undefined;
      return {
        follow,
        name: t.name,
        kind: [fact.tag(atlas.discipline(t.discipline).short), "Event"],
        game: atlas.discipline(t.discipline).short,
        // The event's own mark where it has one, as on its page; its game's sign where not.
        disc: <EventFace image={t.image} game={t.discipline} size={26} />,
      };
    }
    case "discipline": {
      const d = atlas.world.disciplines.find((x) => x.id === follow.id);
      if (!d) return undefined;
      return {
        follow,
        name: d.name,
        kind: ["Game"],
        disc: plain(<GameIcon game={d.id} size={14} />),
      };
    }
  }
}

/** "Quarterfinal B" inside a sentence: "quarterfinal B". The letter of a heat stays a capital. */
function inSentence(name: string): string {
  return name.slice(0, 1).toLowerCase() + name.slice(1);
}

function when(times: Times, at: string, now: number): string {
  const day = times.day(at, now);
  return `${/^(Today|Tomorrow)/.test(day) ? day.toLowerCase() : day} at ${times.clock(at)}`;
}

/**
 * What a match is called depends on what is being followed: the opponent for a team, the round
 * for an event, the game and the opponent for an organisation.
 */
function against(atlas: Atlas, follow: Follow, m: Match): string {
  const t = atlas.tournamentOf(m);
  const names = m.sides.flatMap((s) => (s.competitorId ? [s.competitorId] : []));
  if (follow.kind === "tournament") return inSentence(heat(atlas, m));
  if (m.sides.length !== 2) return `${t.short}, ${inSentence(heat(atlas, m))}`;
  if (follow.kind === "discipline")
    return names.map((id) => plainName(atlas, id)).join(" v ") || t.short;
  const own = (id: string) =>
    id === follow.id ||
    (follow.kind === "organization" && atlas.team(id)?.orgId === follow.id) ||
    atlas.roster(id).some((r) => r.player.id === follow.id);
  const other = names.filter((id) => !own(id));
  const versus = other.length === 1 ? `v ${plainName(atlas, other[0])}` : t.short;
  return follow.kind === "organization"
    ? `${atlas.discipline(t.discipline).short} ${versus}`
    : versus;
}

/** One plain sentence on what is next for a followed thing, or that nothing is. */
export function standing(board: Board, follow: Follow): string {
  const { atlas, now, times } = board;
  const relevant = atlas.world.matches.filter((m) => atlas.touches(m, follow));
  const live = relevant.filter((m) => m.status === "live");
  const next = relevant
    .filter((m) => m.status === "scheduled")
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
  const single = follow.kind === "team" || follow.kind === "player";
  if (live.length) {
    return single || live.length === 1
      ? `Live now: ${against(atlas, follow, live[0]!)}`
      : `${live.length} ${atlas.tournamentOf(live[0]!).discipline === "chess" ? "games" : "matches"} live now`;
  }
  if (next) return `Next: ${against(atlas, follow, next)}, ${when(times, next.scheduledAt, now)}`;
  if (follow.kind === "tournament") {
    const t = atlas.tournament(follow.id);
    if (t && relevant.length && relevant.every((m) => m.status === "finished")) {
      const winner = champion(t);
      return winner ? `Finished. Won by ${plainName(atlas, winner)}.` : "Finished.";
    }
    return t ? `Starts ${times.date(`${t.start}T12:00:00Z`)}. No matches are scheduled yet.` : "";
  }
  const last = relevant
    .filter((m) => m.status === "finished")
    .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))[0];
  if (single && last) {
    const stage = atlas.stageOf(last);
    const w = winnerOf(last);
    const lost = typeof w === "number" && last.sides[w]?.competitorId !== follow.id;
    if (lost && (stage.format === "single-elim" || stage.format === "cup")) {
      const team = atlas.competitor(follow.id)?.kind === "team";
      return `${plainName(atlas, follow.id)} ${team ? "are" : "is"} out of the ${atlas.tournamentOf(last).short}. Nothing else is scheduled.`;
    }
  }
  return "Nothing is scheduled.";
}

/** Last five, newest first: a filled dot is a win, an open one a loss, a shared one a draw. */
function LastFive({ atlas, side }: { atlas: Atlas; side: SideView & { id: string } }) {
  const dots: Dot[] = form(atlas, side.id).map((r) =>
    r === "W"
      ? { k: "won", side: 0, label: "Won" }
      : r === "D"
        ? { k: "shared", label: "Draw" }
        : { k: "open" },
  );
  return <Dots dots={dots} sides={[side, { ...side, color: "var(--surface)" }]} size={9} fix />;
}

export function defined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

// ---------------------------------------------------------------------------------------------
// Following

/** The side of a match that is the followed thing: the team, the player, or the player's team. */
function ownSide(atlas: Atlas, follow: Follow, m: Match): number {
  return m.sides.findIndex(
    (s) =>
      !!s.competitorId &&
      (s.competitorId === follow.id ||
        (follow.kind === "organization" && atlas.team(s.competitorId)?.orgId === follow.id) ||
        (follow.kind === "player" &&
          atlas.roster(s.competitorId).some((r) => r.player.id === follow.id))),
  );
}

/** How a followed thing stands right now: what it plays, what it played, what comes after. */
interface Watch {
  item: Target;
  state: "live" | "soon" | "next" | "done" | "none";
  live: Match[];
  /** The match the card is about: the one being played, or else the next. */
  focus?: Match;
  /** What comes after the focus. */
  after?: Match;
  last?: Match;
}

function watch(board: Board, item: Target): Watch {
  const { atlas, now } = board;
  const relevant = atlas.world.matches.filter((m) => atlas.touches(m, item.follow));
  const byTime = (a: Match, b: Match) => a.scheduledAt.localeCompare(b.scheduledAt);
  const live = relevant.filter((m) => m.status === "live").sort(byTime);
  const next = relevant.filter((m) => m.status === "scheduled").sort(byTime);
  const last = relevant
    .filter((m) => m.status === "finished")
    .sort(byTime)
    .at(-1);
  const focus = live[0] ?? next[0];
  const after = live.length ? next[0] : next[1];
  const left = next[0] ? Date.parse(next[0].scheduledAt) - now : Infinity;
  const state = live.length
    ? "live"
    : next[0]
      ? left <= 3_600_000
        ? "soon"
        : "next"
      : item.follow.kind === "tournament" && last
        ? "done"
        : "none";
  return { item, state, live, focus, after, last };
}

const ORDER = { live: 0, soon: 1, next: 2, done: 3, none: 4 } as const;

function byState(x: Watch, y: Watch): number {
  return (
    ORDER[x.state] - ORDER[y.state] ||
    (x.focus?.scheduledAt ?? "").localeCompare(y.focus?.scheduledAt ?? "")
  );
}

/** The score of a match that has begun, the followed side's first. */
function scoreOf(board: Board, m: Match, own: number): string | undefined {
  const view = board.view(m);
  if (view.solo || view.veiled || (m.status === "scheduled" && !view.resumes)) return undefined;
  const marks =
    m.bestOf > 1 || m.status === "finished"
      ? scoreLine(m).split("–")
      : view.headline.length === 2
        ? view.headline
        : undefined;
  if (!marks) return undefined;
  return (own === 1 ? [...marks].reverse() : marks).join("–");
}

/** "Won 2–1 v Aurora": the last result, from the followed side, or the match as it ended. */
function lastSaid(board: Board, follow: Follow, m: Match): string {
  const { atlas } = board;
  const view = board.view(m);
  if (view.veiled) {
    // Its score hidden: who it was against, and nothing of how it went.
    const own = ownSide(atlas, follow, m);
    const other = own >= 0 && m.sides.length === 2 ? m.sides[1 - own]?.competitorId : undefined;
    return other ? `v ${plainName(atlas, other)}, score hidden` : `${view.where}, score hidden`;
  }
  if (view.solo || m.sides.length !== 2) {
    const own = ownSide(atlas, follow, m);
    const id = own >= 0 ? m.sides[own]?.competitorId : undefined;
    const place = id ? fieldPlace(view, id) : undefined;
    return place
      ? `${ordinal(place)} in ${view.where}`
      : id && view.live
        ? `Racing in ${view.where}`
        : view.where;
  }
  const own = ownSide(atlas, follow, m);
  const score = scoreLine(m);
  if (own < 0 || follow.kind === "organization")
    return `${plainName(atlas, m.sides[0]?.competitorId)} ${score} ${plainName(atlas, m.sides[1]?.competitorId)}`;
  const other = plainName(atlas, m.sides[1 - own]?.competitorId);
  const ownScore = scoreOf(board, m, own) ?? score;
  const won = didWin(m, m.sides[own]?.competitorId ?? "");
  return won === "draw"
    ? `Drew ${ownScore} v ${other}`
    : won
      ? `Won ${ownScore} v ${other}`
      : `Lost ${ownScore} v ${other}`;
}

function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
}

/** A small sign in a disc, where there is no team to show. */
function Sign({ children, size = 24 }: { children: ReactNode; size?: number }) {
  return (
    <span className="bx-disc bx-disc-plain" style={{ "--s": `${size}px` } as never} aria-hidden>
      {children}
    </span>
  );
}

/** A team's or player's disc with its short name in it, for discs large enough to hold one. */
function face(atlas: Atlas, side: SideView): SideView {
  return side.id ? sideOf(atlas, side.id) : side;
}

/** The match a followed thing plays now or next, on one line that leads to it. */
function FocusLine({ board, w }: { board: Board; w: Watch & { focus: Match } }) {
  const { atlas } = board;
  const { focus, item } = w;
  const view = board.view(focus);
  const own = ownSide(atlas, item.follow, focus);
  const single = item.follow.kind === "team" || item.follow.kind === "player";
  const live = focus.status === "live";
  const more = w.live.length > 1 ? fact.live(`${w.live.length - 1} more live`) : "";
  const now = live ? view.status.replace(/^Live(?: · )?/, "") : "";
  const detail: FactIn[] = [
    ...(now
      ? [fact.live(now)]
      : item.follow.kind === "tournament"
        ? [view.where]
        : [fact.lead(view.event), view.where]),
    more,
  ];
  const score = scoreOf(board, focus, single ? own : 0);
  const [a, b] = view.sides;
  return (
    <Link
      to="/match/$matchId"
      params={{ matchId: focus.id }}
      className="bx-fc-now"
      data-live={live ? "" : undefined}
    >
      {view.solo || !a || !b ? (
        <>
          <Sign>
            <Users size={13} strokeWidth={2.4} />
          </Sign>
          <b>{view.where}</b>
          <em>
            {view.standings[0] && live && !view.veiled
              ? `${view.standings[0].side.name} leads`
              : item.follow.kind === "tournament"
                ? ""
                : view.event}
          </em>
        </>
      ) : single && own >= 0 ? (
        <>
          <small>vs</small>
          <Disc side={view.sides[1 - own]!} size={24} />
          <b>{view.sides[1 - own]!.name}</b>
          <em>
            <Meta facts={detail} />
          </em>
        </>
      ) : (
        <>
          <Disc side={a} size={24} />
          <b>{a.name}</b>
          <small>vs</small>
          <b>{b.name}</b>
          <em>
            <Meta facts={detail} />
          </em>
        </>
      )}
      {view.veiled && focus.status !== "scheduled" ? (
        <Later id={focus.id} />
      ) : score ? (
        <span className="bx-fc-sc">{live ? <Tick>{score}</Tick> : score}</span>
      ) : null}
    </Link>
  );
}

/** The state of a followed thing in a few words: live, starting soon, or when it plays next. */
function Badge({ board, w }: { board: Board; w: Watch }) {
  const { now, times } = board;
  const at = w.focus?.scheduledAt;
  if (w.state === "live")
    return (
      <span className="bx-badge" data-s="live">
        <Ping />
        {w.live.length > 1 ? `${w.live.length} live` : "Live"}
      </span>
    );
  if (w.state === "soon" && at)
    return (
      <span className="bx-badge" data-s="soon">
        Starts {until(at, now)}
      </span>
    );
  if (w.state === "next" && at)
    return (
      <span className="bx-badge" data-s="next">
        {times.day(at, now)}, {times.clock(at)}
      </span>
    );
  if (w.state === "done")
    return (
      <span className="bx-badge" data-s="next">
        Finished
      </span>
    );
  return null;
}

/** The last match of a followed team or player, on one line that leads to it: how it ended. */
function LastLine({ board, w }: { board: Board; w: Watch & { last: Match } }) {
  const { atlas, now, times } = board;
  const { last, item } = w;
  return (
    <Link to="/match/$matchId" params={{ matchId: last.id }} className="bx-fc-now">
      <small>Last</small>
      <b>{lastSaid(board, item.follow, last)}</b>
      <em>
        <Meta facts={[atlas.tournamentOf(last).short, times.day(last.scheduledAt, now)]} />
      </em>
    </Link>
  );
}

/**
 * The star on the Following page. Unfollowing takes the card off the page, so the first press
 * only asks, and the second, within a few seconds, does it. Something followed through its
 * organisation is changed there, as everywhere else.
 */
function StopFollowing({ follow, name }: { follow: Follow; name: string }) {
  const [direct, toggle] = useFollow(follow);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const timer = setTimeout(() => setAsking(false), 4000);
    return () => clearTimeout(timer);
  }, [asking]);
  if (!direct) return <FollowStar follow={follow} name={name} />;
  return (
    <button
      type="button"
      className="bx-unf"
      data-ask={asking ? "" : undefined}
      aria-label={asking ? `Unfollow ${name}` : `Stop following ${name}`}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (asking) toggle();
        else setAsking(true);
      }}
      onBlur={() => setAsking(false)}
      onKeyDown={(event) => {
        if (event.key === "Escape") setAsking(false);
      }}
    >
      <Star size={17} aria-hidden />
      {asking ? <span>Unfollow</span> : null}
    </button>
  );
}

/**
 * One followed team, player or event as a card: who, how it stands, and one line on it: what it
 * plays now or next, or else how its last match ended, or else that nothing is on.
 */
function FollowCard({ board, w }: { board: Board; w: Watch }) {
  const { atlas, now, times } = board;
  const { item } = w;
  const t = item.follow.kind === "tournament" ? atlas.tournament(item.follow.id) : undefined;
  const side = item.side;
  const then =
    w.focus && w.after
      ? `${against(atlas, item.follow, w.after)}, ${when(times, w.after.scheduledAt, now)}`
      : undefined;
  return (
    <div className="bx-fc" data-s={w.state}>
      <Go to={item.follow} className="bx-fc-go">
        <span className="bx-only">{item.name}</span>
      </Go>
      <div className="bx-fc-who">
        {t ? (
          <EventFace image={t.image} game={t.discipline} size={44} />
        ) : side ? (
          <Disc side={face(atlas, side)} size={44} />
        ) : (
          item.disc
        )}
        <div>
          <b>{item.name}</b>
          {t ? <span>{dateRange(t.start, t.end)}</span> : <Meta facts={item.kind} />}
        </div>
        <Badge board={board} w={w} />
      </div>
      {w.focus ? (
        <FocusLine board={board} w={{ ...w, focus: w.focus }} />
      ) : w.last && !t ? (
        <LastLine board={board} w={{ ...w, last: w.last }} />
      ) : (
        <p className="bx-fc-quiet">{standing(board, item.follow)}</p>
      )}
      <div className="bx-fc-foot">
        <span>
          {side?.id ? <LastFive atlas={atlas} side={{ ...side, id: side.id }} /> : null}
          {then ? (
            <span>
              Then: <b>{then}</b>
            </span>
          ) : null}
        </span>
        <span className="bx-fc-end">
          <FollowAlerts follow={item.follow} name={item.name} />
          <StopFollowing follow={item.follow} name={item.name} />
        </span>
      </div>
    </div>
  );
}

/**
 * The latest moves that concern what the viewer follows: those of their teams, and of the teams
 * their players play for. A move of a team nobody here follows is news for that team's page.
 */
function FollowingMoves({ board }: { board: Board }) {
  const { now } = board;
  const followed = useMemo(() => {
    const teams = new Set<string>();
    const players = new Set<string>();
    for (const c of board.atlas.world.competitors) {
      if (!board.atlas.followsCompetitor(c.id)) continue;
      (c.kind === "team" ? teams : players).add(c.id);
    }
    for (const s of board.atlas.world.stints)
      if (players.has(s.playerId) && !s.to) teams.add(s.teamId);
    const games = [
      ...new Set(
        [...teams].flatMap((id) => {
          const team = board.atlas.team(id);
          return team ? [team.discipline] : [];
        }),
      ),
    ];
    return { games: games as DisciplineId[], teams: [...teams], players };
  }, [board.atlas]);
  const { moves, atlas } = useMoves(board.atlas, followed.games, followed.teams);
  const concerns = (m: Move) =>
    followed.players.has(m.player) ||
    followed.teams.includes(m.team) ||
    (!!m.other && followed.teams.includes(m.other));
  const lists = followed.games
    .map((game) => {
      const all = (moves.get(game) ?? []).filter(
        (m) => concerns(m) && atlas.player(m.player) && atlas.team(m.team),
      );
      // A transfer is one row: the join, which shows where the player came from, says the leave.
      const list = all.filter(
        (m) =>
          m.kind === "join" ||
          !all.some(
            (j) =>
              j.kind === "join" &&
              j.player === m.player &&
              j.other === m.team &&
              j.team === m.other,
          ),
      );
      return { game, list: list.slice(0, 5) };
    })
    .filter((g) => g.list.length);
  if (!lists.length) return null;
  return (
    <>
      <h2 className="bx-h2">Latest moves</h2>
      <div className="bx-mv-games">
        {lists.map(({ game, list }) => (
          <div key={game} className="bx-panel">
            {lists.length > 1 ? <h3 className="bx-mv-h">{atlas.discipline(game).name}</h3> : null}
            {list.map((m) => (
              <MoveRow key={m.id} move={m} atlas={atlas} now={now} />
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

/**
 * A chess player from FIDE's list, in their signature: the colour they keep once they play at
 * an event Kiming has.
 */
export function fideSide(
  id: string,
  name: string,
  player: FidePlayer | null | undefined,
): SideView {
  const pair = signatureOf({ id, country: player?.country ?? "" });
  const own = pair.primary;
  return {
    id: null,
    name,
    label: name,
    short: "",
    color: own,
    ink: inkFor(own),
    plural: false,
    image: player?.image,
    person: true,
    own,
    crest: crestImage(id, pair),
  };
}

/** A followed chess player who is in no event Kiming has: who they are, and the star. */
function ListedRow({ id }: { id: string }) {
  const { player } = useFidePlayer(id);
  const name = player?.name ?? "Chess player";
  return (
    <div className="bx-prow">
      <Link to="/player/$playerId" params={{ playerId: id }}>
        <Disc size={30} side={fideSide(id, name, player)} />
        <span>
          <b>{name}</b>
          <small>
            <Flag country={player?.country} />
            <Meta facts={[fact.tag(player?.title), fact.num(player?.ratings[0]?.value)]} />
          </small>
        </span>
      </Link>
      <span className="bx-fc-end">
        <FollowAlerts follow={{ kind: "player", id }} name={name} />
        <StopFollowing follow={{ kind: "player", id }} name={name} />
      </span>
    </div>
  );
}

/** A followed organisation or whole game: no page of its own, so a row with what is next. */
function WiderRow({ item, board }: { item: Target; board: Board }) {
  return (
    <div className="bx-prow">
      <span>
        {item.disc}
        <span>
          <b>{item.name}</b>
          <small>{standing(board, item.follow)}</small>
        </span>
      </span>
      <span className="bx-fc-end">
        <FollowAlerts follow={item.follow} name={item.name} />
        <StopFollowing follow={item.follow} name={item.name} />
      </span>
    </div>
  );
}

/**
 * Everything followed as one calendar to subscribe to. An account is what keeps that calendar,
 * so without one the button leads to signing in, and back here. Without accounts there is none.
 */
function OwnCalendarButton() {
  const account = useAccount();
  const calendar = useOwnCalendar();
  if (!siteUrl) return null;
  if (account.state === "in" && calendar)
    return (
      <AddToCalendar
        path={calendar.token ? `me/${calendar.token}` : null}
        what="What you follow"
        line="Every match of what you follow in your calendar. Times only, no results."
        prepare={calendar.open}
      />
    );
  if (account.state !== "out") return null;
  return (
    <Link to="/sign-in" search={{ from: "/following" }} className="bx-btn" data-k="quiet">
      <CalendarPlus size={17} aria-hidden />
      Calendar
    </Link>
  );
}

function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function Following() {
  const board = useBoard();
  const { atlas } = board;
  const follows = atlas.world.follows;
  // Teams reached through an organisation count as followed, and are listed as such.
  const competitors = atlas.world.competitors
    .filter((c) => atlas.followsCompetitor(c.id))
    .map((c) => target(atlas, { kind: c.kind, id: c.id }))
    .filter(defined);
  const of = (kind: Follow["kind"]) =>
    follows
      .filter((f) => f.kind === kind)
      .map((f) => target(atlas, f))
      .filter(defined);
  const events = of("tournament");
  const wider = [...of("organization"), ...of("discipline")];
  const listed = follows.filter(
    (f) => f.kind === "player" && f.id.startsWith("fide-") && !atlas.player(f.id),
  );
  const nothing = !competitors.length && !events.length && !wider.length && !listed.length;
  // Games not followed yet, a tap each: a whole game is the broadest thing to follow.
  const unfollowedGames = atlas.world.disciplines.filter(
    (d) => !follows.some((f) => f.kind === "discipline" && f.id === d.id),
  );

  const people = competitors.map((item) => watch(board, item)).sort(byState);
  const happenings = events.map((item) => watch(board, item)).sort(byState);
  const broad = wider.map((item) => watch(board, item));
  const all = [...people, ...happenings, ...broad].sort(byState);
  const liveNow = all.filter((w) => w.state === "live").length;

  const teams = competitors.filter((c) => c.follow.kind === "team").length;
  const players = competitors.length - teams + listed.length;
  const orgs = wider.filter((w) => w.follow.kind === "organization").length;
  const games = wider.length - orgs;
  const line = [
    teams && players
      ? `${teams + players} teams and players`
      : teams
        ? counted(teams, "team", "teams")
        : players
          ? counted(players, "player", "players")
          : "",
    events.length ? counted(events.length, "event", "events") : "",
    orgs ? counted(orgs, "organisation", "organisations") : "",
    games ? counted(games, "game", "games") : "",
  ]
    .filter(Boolean)
    .join(", ");

  if (nothing)
    return (
      <>
        <TopCard className="bx-stage bx-fhead">
          <CardSky />
          <div className="bx-ent-in">
            <div className="bx-eh">
              <div>
                <h1>Following</h1>
                <p>
                  Follow a game, or tap the star on a team, a player or an event. It shows up here
                  and on Live, first.
                </p>
              </div>
              <div className="bx-eh-acts">
                <Link to="/following/add" className="bx-btn" data-k="main">
                  <Plus size={17} aria-hidden />
                  Find a team or a player
                </Link>
              </div>
            </div>
          </div>
        </TopCard>
        <h2 className="bx-h2">Games</h2>
        <GameFollows games={atlas.world.disciplines} />
      </>
    );

  // With only games or organisations followed there are no cards: their rows take the page.
  const cards = people.length > 0 || happenings.length > 0;
  const aside = (
    <>
      {wider.length ? (
        <>
          <h2 className="bx-h2">Organisations and games</h2>
          <div className="bx-panel">
            {wider.map((item) => (
              <WiderRow key={item.follow.id} item={item} board={board} />
            ))}
          </div>
        </>
      ) : null}
      {unfollowedGames.length ? (
        <>
          <h2 className="bx-h2">More games</h2>
          <GameFollows games={unfollowedGames} />
        </>
      ) : null}
      {listed.length ? (
        <>
          <h2 className="bx-h2">Not playing at the moment</h2>
          <div className="bx-panel">
            {listed.map((f) => (
              <ListedRow key={f.id} id={f.id} />
            ))}
          </div>
        </>
      ) : null}
    </>
  );
  const side = cards && (wider.length > 0 || listed.length > 0 || unfollowedGames.length > 0);
  return (
    <>
      <TopCard className="bx-stage bx-fhead">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <div>
              <h1>Following</h1>
              <p>
                <Meta facts={[fact.lead(line), liveNow ? fact.live(`${liveNow} live now`) : ""]} />
              </p>
            </div>
            <div className="bx-eh-acts">
              <Link to="/following/add" className="bx-btn" data-k="main">
                <Plus size={17} aria-hidden />
                Follow more
              </Link>
              <OwnCalendarButton />
            </div>
          </div>
        </div>
      </TopCard>
      <div className={side ? "bx-one" : undefined}>
        <div>
          {people.length ? (
            <>
              <h2 className="bx-h2">Teams and players</h2>
              <div className="bx-fgrid" data-wide={side ? undefined : ""}>
                {people.map((w) => (
                  <FollowCard key={w.item.follow.id} board={board} w={w} />
                ))}
              </div>
            </>
          ) : null}
          {happenings.length ? (
            <>
              <h2 className="bx-h2">Events</h2>
              <div className="bx-fgrid" data-wide={side ? undefined : ""}>
                {happenings.map((w) => (
                  <FollowCard key={w.item.follow.id} board={board} w={w} />
                ))}
              </div>
            </>
          ) : null}
          {cards ? null : aside}
          <FollowingMoves board={board} />
        </div>
        {side ? <div>{aside}</div> : null}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Search

/** Everything that can be found, with the words it answers to. */
export function everything(atlas: Atlas): { follow: Follow; words: string; group: string }[] {
  const { world } = atlas;
  return [
    ...world.competitors.map((c) => ({
      follow: { kind: c.kind, id: c.id } satisfies Follow,
      words:
        c.kind === "team"
          ? `${c.name} ${c.short} ${atlas.discipline(c.discipline).name}`
          : `${c.handle} ${c.name ?? ""}`,
      group: c.kind === "team" ? "Teams" : "Players",
    })),
    ...world.tournaments.map((t) => ({
      follow: { kind: "tournament", id: t.id } satisfies Follow,
      words: `${t.name} ${t.short} ${t.series ?? ""} ${atlas.discipline(t.discipline).name}`,
      group: "Events",
    })),
    ...world.organizations.map((o) => ({
      follow: { kind: "organization", id: o.id } satisfies Follow,
      words: o.name,
      group: "Organisations",
    })),
    ...world.disciplines.map((d) => ({
      follow: { kind: "discipline", id: d.id } satisfies Follow,
      words: `${d.name} ${d.short} ${d.id}`,
      group: "Games",
    })),
  ];
}

/** A game typed is what was meant before any team named after it, so games come first. */
export const GROUPS = ["Games", "Teams", "Players", "Events", "Organisations"];
