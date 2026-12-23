import { Link } from "@tanstack/react-router";
import { Building2, CalendarDays, Clock3, LayoutGrid, Trophy } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { countryName, dateRange, money } from "@bearing/domain";
import { DAY, noonOf } from "@bearing/domain/days";
import { EventMark } from "~/parts/marks/event";
import { Flag } from "~/parts/marks/flag";
import { ShowResults } from "~/parts/score/show-results";
import { SeasonOfEvent } from "~/parts/seasons/of-event";
import { EventParts } from "~/parts/stages/event-path";
import { fact, type FactIn, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import { CardSky, light } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import type { Board } from "~/view/board";
import { plainName } from "~/view/side";
import { until } from "~/view/time";
import { timeControlOf } from "~/view/time-control";
import { FollowEvent } from "./follow-event";
import { hostIds, Hosts } from "./hosts";
import { NowStrip } from "./now-strip";
import type { Whole } from "./whole";

/** An event of more days than this is a season of weekends, whose days nobody counts. */
const LONG = 24;

/** Whether the event is on: live, under way between two rounds, to come, or finished. */
function State({ whole, now }: { whole: Whole; now: number }) {
  const { live, start, status } = whole;
  if (status === "live" && live.length)
    return (
      <span className="bx-tag">
        <Ping />
        Live
      </span>
    );
  const [k, said] =
    status === "live"
      ? ["later", "Under way"]
      : status === "completed"
        ? ["done", "Finished"]
        : [noonOf(start) - now < DAY ? "soon" : "later", `Starts ${until(noonOf(start), now)}`];
  return (
    <span className="bx-tag" data-k={k}>
      {said}
    </span>
  );
}

/** Where the event stands, in words: its day, its first match, who won it. */
function standOf(whole: Whole, board: Board): string | undefined {
  const { atlas, now, times } = board;
  const { live, next, start, end, status, winner } = whole;
  const starts = next[0]
    ? `${times.date(next[0].scheduledAt)}, ${times.clock(next[0].scheduledAt)}`
    : undefined;
  const first = Date.parse(`${start}T00:00:00Z`);
  const dayOf = (day: string) => (Date.parse(`${day}T00:00:00Z`) - first) / DAY + 1;
  if (status === "live") {
    const days = Math.round(dayOf(end));
    // A season of weekends between two of them: when it goes on, where that is known.
    if (days > LONG)
      return live.length ? undefined : starts ? `Next ${starts}` : "Next round not announced";
    const today = Math.floor(dayOf(times.dayKey(now)));
    return days > 1 && today >= 1 && today <= days ? `Day ${today} of ${days}` : undefined;
  }
  if (status === "upcoming") return starts && `First match ${starts}`;
  if (winner) return `Won by ${plainName(atlas, winner)}`;
  // The source stopped before the last were placed: said, rather than left to be guessed.
  return whole.matches.some((m) => board.view(m).unplaced) ? "Winner not known yet" : undefined;
}

/** A fact with the sign that says what it is. */
const signed = (icon: ReactNode, words: ReactNode) => (
  <>
    {icon}
    {words}
  </>
);

/** The dates, the place (its flag), who runs it, the prize, the clock. */
function factsOf({ t, sections, start, lastDay }: Whole): FactIn[] {
  // Under the name of several competitions their days are the whole event's; each has its own
  // on its pick, where its clock ("Rapid") is said by its name.
  const [from, to] = sections.length
    ? [
        sections.map((s) => s.start).sort()[0]!,
        sections
          .map((s) => s.end)
          .sort()
          .at(-1)!,
      ]
    : [start, lastDay];
  const clock = sections.length ? undefined : timeControlOf(t);
  // Without a place on record it may be online, but nothing says so.
  const place = [t.location?.city, countryName(t.location?.country)].filter(Boolean).join(", ");
  return [
    fact.lead(signed(<CalendarDays size={14} aria-hidden />, dateRange(from, to))),
    place ? (
      <span className="bx-e-where">
        <Flag country={t.location?.country} />
        {place}
      </span>
    ) : null,
    t.organizer || hostIds(t).length
      ? signed(<Building2 size={14} aria-hidden />, <Hosts t={t} />)
      : null,
    t.prize
      ? signed(<Trophy size={14} aria-hidden />, money(t.prize.amount, t.prize.currency))
      : null,
    clock
      ? { title: t.timeControl?.text, v: signed(<Clock3 size={14} aria-hidden />, clock) }
      : null,
  ];
}

/** The event's top card: whether it is on, its name and its facts, and what is played now. */
export function EventCard({
  whole,
  board,
  colour,
  tint,
  children,
}: {
  whole: Whole;
  board: Board;
  /** The event's own colour, taken from its mark. */
  colour?: string;
  tint?: CSSProperties;
  /** The line of its stages. */
  children: ReactNode;
}) {
  const { t, live, name, sections } = whole;
  const lead = live[0];
  return (
    <TopCard className="bx-stage bx-e-card" data-live={lead ? "" : undefined} style={tint}>
      <CardSky />
      <div className="bx-ent-in">
        <div className="bx-eh">
          <div>
            <div className="bx-hrow">
              <State whole={whole} now={board.now} />
              <span>
                <Meta
                  facts={[
                    fact.lead(standOf(whole, board)),
                    board.atlas.discipline(t.discipline).name,
                  ]}
                />
              </span>
            </div>
            <h1 className="bx-e-name" {...light(colour, 560, 0.9)}>
              {t.image ? (
                <span className="bx-e-mark">
                  <EventMark image={t.image} size={52} game={t.discipline} />
                </span>
              ) : null}
              {/* A day in a name ("Cup of the Day 2026-11-28 #1") is said under it already. */}
              <span>{name.replace(/\s*\b\d{4}-\d{2}-\d{2}\b/, "")}</span>
            </h1>
            <p className="bx-e-facts">
              <Meta wrap facts={factsOf(whole)} />
            </p>
          </div>
          <div className="bx-eh-acts" {...light(colour, 420, 0.6)}>
            {live.length > 1 ? (
              <Link to="/watch" search={{ e: t.id }} className="bx-btn" data-k="quiet">
                <LayoutGrid size={15} aria-hidden />
                Multi-view
              </Link>
            ) : null}
            <ShowResults matches={whole.matches} />
            <FollowEvent id={t.id} name={name} parts={sections.map((s) => s.tournamentId)} />
          </div>
        </div>
        {lead ? <NowStrip view={board.view(lead)} others={live.length - 1} /> : null}
        {/* Competitions side by side under one name (Masters, Challengers) each have their own
            address; choosing another changes what the page shows. Nothing is left and nothing is
            entered, the page stays where it is scrolled to, and going back leads out of the event. */}
        {sections.length ? <EventParts of={t.series ?? t.name} parts={sections} /> : null}
        <SeasonOfEvent t={t} now={board.now} />
        {children}
      </div>
    </TopCard>
  );
}
