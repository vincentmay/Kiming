import "./schedule.css";

import { Link, useNavigate } from "@tanstack/react-router";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Fragment, type TouchEvent, useEffect, useMemo, useRef, useState } from "react";
import { isTopEvent, type Match, ordinal, prominence, type Tournament } from "@bearing/domain";
import { Subscribe } from "~/parts/alerts/subscribe";
import { GamePicks, onlyGame, useGame } from "~/parts/game-picks";
import { Go } from "~/parts/go";
import { EventFace } from "~/parts/marks/event";
import { MatchRow } from "~/parts/rows/match-row";
import { RoundLine } from "~/parts/rows/round-line";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { tabSet } from "~/ui/tabs";
import { useWide } from "~/ui/wide";
import { useBoard } from "~/view/board";
import { dayNumber, dayOf, families, familyOf, isSeason, nameParts, undated } from "~/view/events";
import { bundle, gamesOf as followedGames, gather, type Listed, upcomingForYou } from "~/view/live";
import { conditionOf, isStale } from "~/view/upcoming";
import { counted } from "~/view/words";
import { usePrefs } from "~/viewer/prefs";
import { type DayFacts, type EventSpan, Month } from "./month";

const DAY = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------------------------
// Schedule

const SCOPES = [
  { value: "all", label: "All" },
  { value: "mine", label: "Following" },
] as const;

/** The small line under an event's name: its game as a chip, its part in bold, then the rest. */
function EventLine({ game, part, rest }: { game?: string; part?: string; rest: string[] }) {
  return (
    <small>
      <Meta wrap facts={[fact.tag(game), fact.lead(part), ...rest]} />
    </small>
  );
}

/** The matches one list line holds: one match, or a whole round. */
const held = (item: Listed): Match[] => (item.kind === "match" ? [item.match] : item.matches);

/** The words two names begin with alike: "FIDE World Rapid and Blitz". */
function commonWords(a: string, b: string): string {
  if (a === b) return a;
  const [x, y] = [a.split(" "), b.split(" ")];
  const bare = (word = "") => word.replace(/[:,]$/, "");
  const n = x.findIndex((word, i) => bare(word) !== bare(y[i]));
  return (
    x
      .slice(0, n < 0 ? x.length : n)
      .join(" ")
      .replace(/[\s:,–-]+$/, "")
      // "Sunway Sitges 2026: Group" of its Group A and Group B, "… (Italian" of a name cut in a
      // bracket: the end that says nothing by itself goes.
      .replace(/\s*\([^)]*$/, "")
      .replace(/:\s*(?:Group|Open|Stage|Section|Division|Boards?|Under|Round)$/i, "")
  );
}

/** "30 games" of chess, "8 matches" of anything else. */
function gamesOf(t: Tournament, n: number): string {
  return t.discipline === "chess" ? counted(n, "game") : counted(n, "match");
}

/** A day of more matches than this folds what is played and what is far off; a shorter one does not. */
const LONG_DAY = 16;

/** How many of what is next an event shows before the rest waits behind "Show all". */
const NEXT_SHOWN = 2;

/** How many lines of the viewer's own the list of what is ahead shows before more is asked for. */
const AHEAD = 30;

/** The events opened with "Show all", by day: another day starts folded, and a day come back to
    is as it was left. */
const OPENED = tabSet("kiming.schedule.v1");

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
  // Back from another day returns to today, however many days were looked at on the way there:
  // the first step away from it is kept, the next ones take its place. The month is a place of
  // its own: back from a day picked there returns to it.
  const go = (to: { day?: string; show?: "mine"; view?: "month" }, replace = true) =>
    void navigate({
      to: "/schedule",
      // Only the schedule's own choices: another page's (a match's view) is not carried over.
      search: { day: asked, show: showing, view: looking, ...to },
      replace,
      resetScroll: false,
    });
  const setOffset = (to: number, replace = !!asked) =>
    go({ day: to === 0 ? undefined : keyAt(to) }, replace);
  const setScope = (to: (typeof SCOPES)[number]["value"]) =>
    go({ show: to === "mine" ? "mine" : undefined });
  // The month shown is the chosen day's: leafing a month moves the day with it, so that the
  // card, the list under it and the address always say the same day.
  const monthly = looking === "month";
  // While the one view folds away and the other opens, both are drawn.
  const [moving, setMoving] = useState(false);
  const settled = useRef(0);
  useEffect(() => () => clearTimeout(settled.current), []);
  const turn = (to: { day?: string } = {}) => {
    setMoving(true);
    clearTimeout(settled.current);
    settled.current = window.setTimeout(() => {
      setMoving(false);
      // The day picked in the month is where a keyboard goes on from: its cell folded away.
      if (monthly && document.activeElement === document.body) focusDay();
    }, 420);
    go({ ...to, view: monthly ? undefined : "month" }, false);
  };
  const strip = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set(OPENED));
  const [more, setMore] = useState(1);
  // The strip is seven days with today in the middle, three back and three on, so that the
  // days to come are always in sight; a week back or on shows the seven before or after.
  const day = now + offset * DAY;
  const key = keyAt(offset);
  const start = -3 + 7 * Math.floor((offset + 3) / 7);
  const offsets = Array.from({ length: 7 }, (_, i) => start + i);
  const move = (by: number) => setOffset(offset + by);
  const focusDay = () =>
    strip.current
      ?.querySelector<HTMLElement>('[aria-pressed="true"]')
      ?.focus({ preventScroll: true });
  const today = () => {
    setOffset(0);
    // The button leaves with the press.
    if (!monthly) window.setTimeout(focusDay);
  };
  const toggle = (id: string) => {
    const k = `${key}|${id}`;
    if (!OPENED.delete(k)) OPENED.add(k);
    setOpened(new Set(OPENED));
  };
  const longDay = useMemo(
    () => new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: zone ?? undefined }),
    [zone],
  );

  // A swipe across the days leafs a week, as in any calendar on a phone.
  const swiped = useRef<{ x: number; y: number }>(undefined);
  const swipes = (leafs: (by: -1 | 1) => void) => ({
    onTouchStart: (e: TouchEvent) => {
      const at = e.touches[0]!;
      swiped.current = { x: at.clientX, y: at.clientY };
    },
    onTouchEnd: (e: TouchEvent) => {
      const from = swiped.current;
      const at = e.changedTouches[0]!;
      if (!from) return;
      const by = at.clientX - from.x;
      if (Math.abs(by) > 60 && Math.abs(by) > 2 * Math.abs(at.clientY - from.y))
        leafs(by < 0 ? 1 : -1);
    },
  });

  // The chosen day stays in sight in the strip, which scrolls where it does not fit.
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
  // A game in My games is the viewer's too, as on Live: its matches count as theirs, and only
  // what they follow by name goes first.
  const picked = new Set(
    atlas.world.follows.filter((f) => f.kind === "discipline").map((f) => f.id),
  );
  const yours = (m: Match) => mine(m) || picked.has(atlas.tournamentOf(m).discipline);
  const wanted = atlas.world.matches.filter((m) => scope === "all" || yours(m));
  const perDay = new Map<string, number>();
  const ownPerDay = new Map<string, number>();
  for (const m of wanted) {
    const k = times.dayKey(m.scheduledAt);
    perDay.set(k, (perDay.get(k) ?? 0) + 1);
    if (yours(m)) ownPerDay.set(k, (ownPerDay.get(k) ?? 0) + 1);
  }
  // The month: each of its days with what it holds, and the events that run through it, each
  // to be drawn as one bar over its days. Only worked out while the month is in sight.
  const at = new Date(Date.parse(`${key.slice(0, 7)}-15T12:00:00Z`));
  const month = key.slice(0, 7);
  /** The same day of the month before or after, or its last day where it is shorter. */
  const leaf = (by: number) => {
    const to = new Date(at);
    to.setUTCMonth(to.getUTCMonth() + by);
    // Another month opens on its first day with matches (today, in this month), not on the
    // same day of the month as before, which may hold nothing.
    const month = to.toISOString().slice(0, 7);
    const first = wanted
      .map((m) => times.dayKey(m.scheduledAt))
      .filter((d) => d.startsWith(month))
      .sort()[0];
    const k = month === todayKey.slice(0, 7) ? todayKey : (first ?? `${month}-01`);
    setOffset(dayNumber(k) - dayNumber(todayKey));
  };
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
    const daysOf = new Map<string, Set<string>>();
    for (const m of wanted) {
      const k = times.dayKey(m.scheduledAt);
      if (k < from || k > to) continue;
      playing.add(m.tournamentId);
      daysOf.set(m.tournamentId, (daysOf.get(m.tournamentId) ?? new Set()).add(k));
      const d = facts.get(k) ?? { n: 0, own: [], mine: false };
      d.n += 1;
      d.mine ||= yours(m);
      for (const side of m.sides) {
        const id = side.competitorId;
        if (id && atlas.followsCompetitor(id) && !d.own.includes(id)) d.own.push(id);
      }
      facts.set(k, d);
    }
    // A festival's sections (Masters, Swiss, Juniors) are one thing on a calendar.
    const families = new Map<string, EventSpan & { weight: number; parts: string[] }>();
    for (const t of atlas.world.tournaments) {
      if (game && t.discipline !== game) continue;
      if (t.end < from || t.start > to) continue;
      const own = following.has(t.id);
      // Following: only the events the viewer follows. Where their teams play is on the days.
      if (scope === "mine" && !own) continue;
      // A league of months does not fill the month with its bar: in each week it is drawn from
      // its first match day there to its last. In every game at once only the top ones are.
      const long = dayNumber(t.end) - dayNumber(t.start) > 45;
      if (long && !own && !game && !isTopEvent(atlas, t)) continue;
      const days = long ? [...(daysOf.get(t.id) ?? [])].sort() : undefined;
      if (days && !days.length) continue;
      // The year is the calendar's own.
      const yearless = (s: string) => s.replace(/\s+20\d\d(?:[/-]\d{2,4})?$/, "");
      const { head, part = "" } = nameParts(t);
      const name = yearless(head);
      const short = yearless(t.short);
      const weight = prominence(atlas, t);
      // Sections whose source gives no series still begin with the same words, on the same days:
      // "FIDE World Rapid and Blitz" for its Open, its Women and its juniors.
      const like = [...families].find(
        ([, s]) =>
          !days &&
          !s.days &&
          s.t.discipline === t.discipline &&
          s.start <= t.end &&
          t.start <= s.end &&
          (s.name === name || commonWords(s.name, name).split(" ").length >= 3),
      );
      const same = `${t.discipline}|${name}`;
      const k = like?.[0] ?? (families.has(same) ? `${same}|${t.start}` : same);
      const had = families.get(k);
      if (had) had.name = yearless(commonWords(had.name, name)) || had.name;
      if (!had)
        families.set(k, {
          t,
          name,
          short,
          start: t.start,
          end: t.end,
          own,
          weight,
          parts: [part],
          ...(days && { days }),
        });
      else {
        had.parts.push(part);
        if (t.start < had.start) had.start = t.start;
        if (t.end > had.end) had.end = t.end;
        if (weight > had.weight) Object.assign(had, { t, weight, short });
        had.own ||= own;
      }
    }
    // Two bars of one name are told apart by what their sections share: "Rapid" and "Blitz".
    // An event of one day is that day's matches, which the day counts: a bar as wide as one day
    // has no room for its name. The big ones keep theirs, as do the sections of a longer festival.
    const all = [...families.values()].filter(
      (s) => s.own || s.start !== s.end || isTopEvent(atlas, s.t),
    );
    for (const s of all)
      if (all.some((o) => o !== s && o.name === s.name))
        s.part = s.parts.reduce(commonWords) || undefined;
    spans.push(
      ...all.sort(
        (x, y) =>
          Number(y.own) - Number(x.own) ||
          Number(!!x.days) - Number(!!y.days) ||
          y.weight - x.weight ||
          x.start.localeCompare(y.start),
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
      : [];
  // A round of many boards is one line, as on a day of its own.
  const lines = gather(ahead, (m) => times.dayKey(m.scheduledAt)).flatMap(({ key: k, matches }) =>
    bundle(atlas, matches).map((item) => ({ k, item })),
  );
  const agenda = new Map<string, Listed[]>();
  for (const { k, item } of lines.slice(0, AHEAD * more))
    agenda.set(k, [...(agenda.get(k) ?? []), item]);
  // On a day with nothing, the way to the next day that has something.
  const later = [...perDay.keys()].filter((k) => k > key).sort()[0];
  // The browser holds the matches of the last weeks: of a day before the first of them nothing
  // is known here, which is not the same as nothing played.
  const held0 = useMemo(
    () =>
      atlas.world.matches.reduce(
        (first, m) => (m.scheduledAt < first ? m.scheduledAt : first),
        new Date(now).toISOString(),
      ),
    [atlas, now],
  );
  const heldFrom = times.dayKey(held0);
  const before = key < heldFrom;

  const followed = new Set(
    atlas.world.follows.filter((f) => f.kind === "tournament").map((f) => f.id),
  );
  // The viewer's own games come before the rest, as their own leagues do in a football app;
  // within them, and then among the rest, the bigger events first (`prominence`: the tier, the
  // event's name, its field), so a World Championship stands above a small event of its tier.
  const games = followedGames(atlas);
  // A game put into My games by name goes before one that only comes with a followed team:
  // adding a game is seen at once, in the order of the day.
  const gameRank = (t: Tournament) =>
    picked.has(t.discipline) ? 0 : !games.size || games.has(t.discipline) ? 1 : 2;
  const theirs = (t: Tournament) => gameRank(t) < 2;
  const tier = (t: Tournament) => gameRank(t) * 100_000 - prominence(atlas, t);

  /** Still to be played: not one its source left open days ago. */
  const toCome = (m: Match) => m.status === "scheduled" && !isStale(m, now);

  // The day's matches, event by event: what the viewer follows, then every event with
  // something live, then those with matches still to come, the next to start first, then what
  // is over for the day. Within each, My games and then the bigger events first.
  const groups = new Map<string, Match[]>();
  for (const m of matches) groups.set(m.tournamentId, [...(groups.get(m.tournamentId) ?? []), m]);
  const blocks = [...groups]
    .flatMap(([id, list]) => {
      const t = atlas.tournament(id);
      if (!t) return [];
      const own = followed.has(id) || list.some(mine);
      const state = list.some((m) => m.status === "live") ? 0 : list.some(toCome) ? 1 : 2;
      const next = list.find(toCome)?.scheduledAt ?? "";
      return [{ t, list, own, state, next }];
    })
    .sort(
      (x, y) =>
        Number(y.own) - Number(x.own) ||
        x.state - y.state ||
        gameRank(x.t) - gameRank(y.t) ||
        (x.state === 1 ? x.next.localeCompare(y.next) : 0) ||
        tier(x.t) - tier(y.t) ||
        x.list[0]!.scheduledAt.localeCompare(y.list[0]!.scheduledAt),
    );
  // What stands in full: what the viewer follows, everything live, the top events still to
  // come, and on any day the first three. Every other event is one line.
  const leads = blocks.filter(
    (b, i) =>
      b.own ||
      b.state === 0 ||
      (b.state === 1 && theirs(b.t) && isTopEvent(atlas, b.t)) ||
      i < 3 ||
      // A day gone by is looked at for its results: only the events of many matches fold.
      (key < todayKey && i < 10 && b.list.length <= 8),
  );
  const others = blocks.filter((b) => !leads.includes(b));
  const othersSaid = !leads.length
    ? "Events"
    : key === todayKey && others.every((b) => b.state === 2)
      ? "Already played today"
      : "More events";
  // The sections of one festival stand together, under its name said once.
  const together = families(leads, (b) => b.t);
  const apart = families(others, (b) => b.t);
  /** Inside an event: what is live, then what is next, then what is over. */
  const inOrder = (items: Listed[]) => {
    const rank = (item: Listed) => {
      const ms = held(item);
      return ms.some((m) => m.status === "live") ? 0 : ms.some(toCome) ? 1 : 2;
    };
    return items
      .map((item, i) => ({ item, i, r: rank(item) }))
      .sort((x, y) => x.r - y.r || x.i - y.i)
      .map((x) => x.item);
  };

  // The events with nothing on this day, which no block leads to: those running, and those
  // about to begin. The events that play today are under their own names above.
  const shown = atlas.world.tournaments.filter(
    (t) =>
      !groups.has(t.id) &&
      (!game || t.discipline === game) &&
      // Following: only the events the viewer follows themselves.
      (scope === "all" || followed.has(t.id)),
  );
  const running = shown
    .filter((t) => t.start <= key && key <= t.end)
    .sort((x, y) => tier(x) - tier(y) || x.start.localeCompare(y.start));
  const under = new Set(running.map(familyOf));
  const soon = shown
    // A section still to begin of a festival already running is part of that line.
    .filter((t) => t.start > key && dayNumber(t.start) - dayNumber(key) <= 7)
    .filter((t) => !under.has(familyOf(t)))
    .sort((x, y) => tier(x) - tier(y) || x.start.localeCompare(y.start))
    // Of a cup held every day only the next one.
    .filter((t, i, all) => {
      const name = undated(t.name);
      return name === t.name || all.findIndex((o) => undated(o.name) === name) === i;
    })
    .slice(0, 8)
    .sort((x, y) => x.start.localeCompare(y.start));

  /** Where an event stands on the chosen day: its stage, and which of its days this is. */
  const standingOn = (t: Tournament) => {
    // Of stages that share a day (a cup's qualifier and its finals), the one being played, or
    // else the next to be.
    const list = groups.get(t.id) ?? [];
    const at = list.find((m) => m.status === "live") ?? list.find(toCome) ?? list.at(-1);
    const stage =
      t.stages.find((s) => s.id === at?.stageId) ??
      t.stages.find((s) => s.start <= key && key <= s.end);
    return [stage && t.stages.length > 1 ? stage.name : undefined, dayOf(t, key, times)].filter(
      (x): x is string => !!x,
    );
  };
  /** An event with nothing to open here, or a festival's sections, as one line that leads there. */
  const eventRow = (ts: Tournament[], note: string[]) => {
    const t = ts[0]!;
    const { head, part } = nameParts(t);
    return (
      <Go key={t.id} to={{ kind: "tournament", id: t.id }} className="bx-evl">
        <EventFace image={t.image} game={t.discipline} size={30} />
        <span>
          <b>{head}</b>
          <EventLine
            game={atlas.discipline(t.discipline).short}
            part={ts.length > 1 ? `${ts.length} sections` : part}
            rest={note}
          />
        </span>
      </Go>
    );
  };
  const eventRows = (ts: Tournament[], note: (t: Tournament) => string[], whole: boolean) =>
    families(ts, (t) => t).map((group) => {
      if (!whole) return eventRow(group, note(group[0]!));
      // A festival runs from its first section to its last, those still to begin with it.
      const all = shown.filter((t) => familyOf(t) === familyOf(group[0]!));
      if (all.length < 2) return eventRow(group, note(group[0]!));
      const start = all.map((t) => t.start).sort()[0]!;
      const end = all
        .map((t) => t.end)
        .sort()
        .at(-1)!;
      return eventRow(all, note({ ...group[0]!, stages: [], start, end }));
    });

  // "Tomorrow" is tomorrow only while today is the day looked at: any other day gets dates.
  const startsOf = (t: Tournament) => {
    const at = `${t.start}T12:00:00Z`;
    const day = key === todayKey ? times.day(at, now) : times.date(at);
    const begun =
      t.start < todayKey ||
      atlas.matchesOf(t.id).some((m) => m.status === "live" || m.status === "finished");
    const verb = begun ? "Started" : "Starts";
    return [`${verb} ${/^(Today|Tomorrow)$/.test(day) ? day.toLowerCase() : day}`];
  };
  const runningSaid = scope === "mine" ? "Your events running" : "Also running";
  const soonSaid =
    scope === "mine"
      ? "Your events beginning"
      : key === todayKey
        ? "Beginning soon"
        : "Beginning in the week after";

  /**
   * One event's matches of the day: what matters in rows, the rest behind one button. Of a
   * festival of several sections, each under its own small heading.
   */
  const block = (t: Tournament, list: Match[], section: boolean) => {
    const items = inOrder(bundle(atlas, list));
    let next = 0;
    const kept = items.map((item) => {
      const ms = held(item);
      if (ms.some(mine) || ms.some((m) => m.status === "live")) return true;
      if (ms.some(toCome) && next < NEXT_SHOWN) {
        next += 1;
        return true;
      }
      return false;
    });
    const hidden = items.filter((_, i) => !kept[i]);
    const rest = hidden.flatMap(held);
    const played = rest.filter((m) => !toCome(m) && m.status !== "live").length;
    const ahead = rest.length - played;
    const games = (n: number) => gamesOf(t, n);
    // A few rows behind a button are no shorter than the rows themselves: only a long day folds.
    const folds =
      hidden.length > 1 && items.length > 4 && kept.some(Boolean) && matches.length > LONG_DAY;
    const open = !folds || opened.has(`${key}|${t.id}`);
    const rows = open ? items : items.filter((_, i) => kept[i]);
    const summary =
      played && ahead
        ? `${played} played, ${ahead} later`
        : played
          ? `${games(played)} played`
          : `${ahead} later`;
    const { part } = nameParts(t);
    return (
      <Fragment key={t.id}>
        {section ? (
          <Go to={{ kind: "tournament", id: t.id }} className="bx-sev-s">
            <b>{part ?? t.name}</b>
            <ChevronRight size={16} strokeWidth={2.4} aria-hidden />
          </Go>
        ) : null}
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
      </Fragment>
    );
  };

  /** A festival or an event of the day: its name over its matches, in one card. */
  const card = (group: typeof leads) => {
    const t = group[0]!.t;
    const { head, part } = nameParts(t);
    const many = group.length > 1;
    return (
      <section key={t.id} className="bx-sev" aria-label={head}>
        <Go to={{ kind: "tournament", id: t.id }} className="bx-sev-h">
          <EventFace image={t.image} game={t.discipline} size={30} />
          <span>
            <b>{head}</b>
            <EventLine
              game={atlas.discipline(t.discipline).short}
              part={many ? undefined : part}
              rest={standingOn(t)}
            />
          </span>
          <ChevronRight size={18} strokeWidth={2.4} aria-hidden />
        </Go>
        {group.map((b) => block(b.t, b.list, many))}
      </section>
    );
  };

  /** A smaller event of the day as one line: its name, and how its day stands, opened in place. */
  const brief = (group: typeof others) => {
    const t = group[0]!.t;
    const list = group.flatMap((b) => b.list);
    const many = group.length > 1;
    const open = opened.has(`${key}|${t.id}`);
    const live = list.filter((m) => m.status === "live").length;
    const next = list.find(toCome);
    const played = list.length - list.filter((m) => m.status === "live" || toCome(m)).length;
    const state = live ? `${live} live` : next ? times.clock(next.scheduledAt) : "Results";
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
                part={many ? `${group.length} sections` : part}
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
        {open
          ? group.map((b) => (
              <Fragment key={b.t.id}>
                {many ? (
                  <Go to={{ kind: "tournament", id: b.t.id }} className="bx-sev-s">
                    <b>{nameParts(b.t).part ?? b.t.name}</b>
                    <ChevronRight size={16} strokeWidth={2.4} aria-hidden />
                  </Go>
                ) : null}
                <div className="bx-rows">
                  {inOrder(bundle(atlas, b.list)).map((item) =>
                    item.kind === "match" ? (
                      <MatchRow key={item.match.id} match={item.match} board={board} inEvent />
                    ) : (
                      <RoundLine key={item.key} matches={item.matches} board={board} inEvent />
                    ),
                  )}
                </div>
              </Fragment>
            ))
          : null}
      </section>
    );
  };

  const said = times.day(day, now);
  const near = /^(Today|Tomorrow|Yesterday)$/.test(said);
  // Following is not one day but everything from it on, and the card says so.
  const name = monthly
    ? new Intl.DateTimeFormat(undefined, { month: "long", timeZone: "UTC" }).format(at)
    : scope === "mine"
      ? `From ${near ? said.toLowerCase() : longDay.format(day)}`
      : near
        ? said
        : longDay.format(day);
  // An event of days that runs on a day without a match on it: its times are still to come. A
  // league of months simply does not play every day, and one with matches on a later day rests.
  const untimed =
    !matches.length &&
    key >= todayKey &&
    running.some(
      (t) => !isSeason(t) && !atlas.matchesOf(t.id).some((m) => times.dayKey(m.scheduledAt) > key),
    );
  const count = before
    ? ""
    : untimed
      ? "Times not known yet"
      : `${matches.length || "No"} ${(game === "chess" ? ["game", "games"] : ["match", "matches"])[matches.length === 1 ? 0 : 1]}`;
  const inMonth = [...perDay].reduce((n, [k, c]) => n + (k.startsWith(month) ? c : 0), 0);
  const line = monthly
    ? [
        fact.lead(month.slice(0, 4)),
        month < heldFrom.slice(0, 7)
          ? ""
          : // Events are known before their matches are.
            !inMonth &&
              month >= todayKey.slice(0, 7) &&
              spans.some((s) => s.start.startsWith(month))
            ? "Match times not known yet"
            : `${counted(inMonth, "match")}${
                month === heldFrom.slice(0, 7) && !heldFrom.endsWith("-01")
                  ? ` since the ${ordinal(Number(heldFrom.slice(8)))}`
                  : ""
              }`,
      ]
    : [
        fact.lead(`${times.dayOfMonth(day)} ${times.month(day)}`),
        count,
        scope === "all"
          ? own && own < matches.length
            ? `${own} of yours`
            : ""
          : ahead.length > matches.length
            ? `${ahead.length - matches.length} after that`
            : "",
      ];
  const moved = offset !== 0;
  // The strip names a month where one begins in it, and at its start where it holds two.
  const twoMonths = keyAt(start).slice(0, 7) !== keyAt(start + 6).slice(0, 7);
  // The other events: beside the matches with room, else under them as rows to swipe. On a day
  // with no match in sight they are what there is, and stand in its place.
  const nearby = [
    { said: runningSaid, rows: eventRows(running, standingOn, true) },
    { said: soonSaid, rows: eventRows(soon, startsOf, false) },
  ]
    .filter((n) => n.rows.length)
    .map(({ said, rows }) => (
      <div className="bx-sched-evs" key={said}>
        <div className="bx-cap">
          <span>{said}</span>
        </div>
        <div className="bx-panel">{rows}</div>
      </div>
    ));
  const bare = scope === "all" && !matches.length;
  /**
   * The next day with matches, or from before the first day kept here that day. The events that
   * begin until then, whose times are not known yet, are listed under it.
   */
  const onward = before
    ? [...perDay.keys()].filter((k) => k >= heldFrom).sort()[0]
    : (later ??
      shown
        .map((t) => t.start)
        .filter((k) => k > key)
        .sort()[0]);
  // With nothing after this day, the way on is back to the last one that had matches.
  const last =
    bare && !onward
      ? [...perDay.keys()]
          .filter((k) => k < key)
          .sort()
          .at(-1)
      : undefined;
  const goes = onward ?? last;

  return (
    <>
      {offered.length > 1 ? <GamePicks games={offered} game={game} onPick={chooseGame} /> : null}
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
              {/* Its place is kept while today is shown, so that nothing beside it jumps. */}
              <button
                type="button"
                className="bx-btn bx-today"
                data-k="quiet"
                disabled={!moved}
                aria-hidden={!moved}
                onClick={today}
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
                    aria-pressed={o.value === scope}
                    onClick={() => setScope(o.value)}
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
          <div className="bx-cal" data-moving={moving ? "" : undefined}>
            <div className="bx-fold" data-open={monthly ? undefined : ""} inert={monthly}>
              <div>
                {/* On a phone the two arrows stand beside the day's name and step a day; a
                    swipe across the days leafs a week. */}
                <div className="bx-strip" {...swipes((by) => move(by * 7))}>
                  <button
                    type="button"
                    className="bx-wk"
                    data-to="back"
                    aria-label={wide ? "A week earlier" : "A day earlier"}
                    disabled={(wide ? keyAt(start) : key) <= heldFrom}
                    onClick={() => move(wide ? -7 : -1)}
                  >
                    <ChevronLeft size={18} strokeWidth={2.4} aria-hidden />
                  </button>
                  <div className="bx-picks" role="group" aria-label="Day" ref={strip}>
                    {offsets.map((i) => {
                      const d = now + i * DAY;
                      const k = keyAt(i);
                      const n = perDay.get(k) ?? 0;
                      const own = ownPerDay.get(k) ?? 0;
                      return (
                        <button
                          key={i}
                          type="button"
                          aria-pressed={i === offset}
                          aria-label={`${times.date(d)}, ${n} ${n === 1 ? "match" : "matches"}`}
                          onClick={() => setOffset(i)}
                        >
                          <small>{i === 0 ? "Today" : times.weekday(d)}</small>
                          <span className="bx-pnum">
                            {times.dayOfMonth(d)}
                            {k.endsWith("-01") || (i === start && twoMonths) ? (
                              <small>{times.month(d).slice(0, 3)}</small>
                            ) : null}
                          </span>
                          {/* How many matches, said: lit where one of them is the viewer's. */}
                          <span className="bx-pdots" data-k={own ? "mine" : undefined} aria-hidden>
                            {n ? n : ""}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="bx-wk"
                    data-to="on"
                    aria-label={wide ? "A week later" : "A day later"}
                    onClick={() => move(wide ? 7 : 1)}
                  >
                    <ChevronRight size={18} strokeWidth={2.4} aria-hidden />
                  </button>
                </div>
              </div>
            </div>
            <div className="bx-fold" data-open={monthly ? "" : undefined} inert={!monthly}>
              <div
                {...swipes((by) => (by > 0 || month > heldFrom.slice(0, 7) ? leaf(by) : undefined))}
              >
                {monthly || moving ? (
                  <Month
                    board={board}
                    month={month}
                    chosen={key}
                    today={todayKey}
                    facts={facts}
                    spans={spans}
                    lanes={wide ? 4 : 3}
                    wide={wide}
                    // A day picked opens it: the month folds into its week, the day's matches
                    // right under it.
                    onPick={(k) => turn({ day: k === todayKey ? undefined : k })}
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
      {monthly && !(scope === "mine" && !atlas.world.follows.length) ? null : (
        <div
          className="bx-one bx-sched"
          data-alone={wide && (bare || !nearby.length) ? "" : undefined}
        >
          <div>
            {scope === "mine" ? (
              agenda.size ? (
                <>
                  {[...agenda].map(([k, list]) => {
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
                          {list.map((item) =>
                            item.kind === "match" ? (
                              <MatchRow
                                key={item.match.id}
                                match={item.match}
                                board={board}
                                note={ifs.get(item.match.id)}
                                // Everything here is followed: the heading says so, once.
                                mark={false}
                              />
                            ) : (
                              <RoundLine
                                key={item.key}
                                matches={item.matches}
                                board={board}
                                mark={false}
                              />
                            ),
                          )}
                        </div>
                      </section>
                    );
                  })}
                  {lines.length > AHEAD * more ? (
                    <button type="button" className="bx-e-all" onClick={() => setMore(more + 1)}>
                      Show more
                      <ChevronDown size={16} aria-hidden />
                    </button>
                  ) : null}
                </>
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
                      Follow a team or a player
                      <ChevronRight size={16} strokeWidth={2.4} aria-hidden />
                    </Link>
                  )}
                </div>
              )
            ) : (
              <>
                {together.map(card)}
                {others.length ? (
                  <>
                    <div className="bx-cap">
                      <span>{othersSaid}</span>
                      <span>{counted(apart.length, "event")}</span>
                    </div>
                    <div className="bx-sevls">{apart.map(brief)}</div>
                  </>
                ) : null}
                {bare ? (
                  <>
                    <div className="bx-none">
                      <p>
                        {before
                          ? `The schedule goes back to ${times.date(`${heldFrom}T12:00:00Z`)}. Older results are on the pages of events, teams and players.`
                          : untimed
                            ? "No match times are known for this day yet."
                            : game
                              ? `No ${offered.find((d) => d.id === game)?.name ?? "matches"} on this day.`
                              : "No matches on this day."}
                      </p>
                      {goes ? (
                        <button
                          type="button"
                          className="bx-btn"
                          data-k="quiet"
                          onClick={() => setOffset(dayNumber(goes) - dayNumber(todayKey), false)}
                        >
                          {`${before ? "Go to" : last ? "Last matches:" : later ? "Next matches:" : "Next:"} ${times.day(`${goes}T12:00:00Z`, now)}`}
                          <ChevronRight size={16} strokeWidth={2.4} aria-hidden />
                        </button>
                      ) : null}
                    </div>
                    {nearby}
                  </>
                ) : null}
              </>
            )}
          </div>
          {wide && !bare && nearby.length ? <div>{nearby}</div> : null}
        </div>
      )}
      {/* On a phone the day's own matches come first; events beginning soon follow them. */}
      {wide || monthly || bare ? null : nearby}
    </>
  );
}
