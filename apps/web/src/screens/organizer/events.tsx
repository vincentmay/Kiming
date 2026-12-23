import { ChevronDown, Trophy } from "lucide-react";
import { useMemo } from "react";
import { type Atlas, countryName, dateRange, lastDayOf, money } from "@bearing/domain";
import { type HostedEvent, lettersOf, type Organizer } from "@bearing/domain/organizers";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { EventFace } from "~/parts/marks/event";
import { Flag } from "~/parts/marks/flag";
import { useFold } from "~/ui/kept";
import { More } from "~/ui/more";
import { Ping } from "~/ui/ping";
import type { Board } from "~/view/board";
import { sideOf, standIn } from "~/view/side";
import { isoDay } from "@bearing/domain/days";

/** Today, as the events write their days. */
export function today(now: number): string {
  return isoDay(now);
}

/** Years open at first; the rest at the end of the list. */
const YEARS = 3;

/** The organiser's own mark: the one its namesake series carries, else its letters. */
export function markOf(org: Organizer, events: HostedEvent[]) {
  const image = org.markSeries
    ? events.find((e) => e.image && e.series?.toLowerCase() === org.markSeries!.toLowerCase())
        ?.image
    : undefined;
  return standIn({
    name: org.name,
    short: lettersOf(org),
    image,
    person: false,
  });
}

/** Who won an event, as the row shows it: the mark and name of the first winner. */
function Winner({ atlas, ids }: { atlas: Atlas; ids: string[] }) {
  const id = ids[0]!;
  const known = atlas.competitor(id);
  if (!known) return null;
  const side = sideOf(atlas, id);
  return (
    <span className="bx-hz-win">
      <Trophy size={14} aria-hidden />
      <Disc side={side} size={22} />
      <b>{side.name}</b>
    </span>
  );
}

/** One event in the organiser's list: its mark, name, days, tier, and who won it or its state. */
export function EventRow({
  e,
  board,
  games,
}: {
  e: HostedEvent;
  board: Board;
  /** The list has events of several games: each says its own. */
  games: boolean;
}) {
  const { atlas, now } = board;
  const day = today(now);
  const running = e.start <= day && day <= e.end;
  // "Live" only while one of its matches is played; between match days it is under way.
  const live = running && atlas.matchesOf(e.id).some((m) => m.status === "live");
  const soon = e.start > day;
  const place = [e.city, e.country && countryName(e.country)].filter(Boolean).join(", ");
  return (
    <Go to={{ kind: "tournament", id: e.id }} className="bx-pp-li bx-hz-ev">
      <EventFace image={e.image} game={e.discipline} size={34} />
      <span className="bx-hz-evt">
        <b>{e.name}</b>
        <span className="bx-pp-evd">
          {games ? <span>{atlas.discipline(e.discipline).short}</span> : null}
          <span>{dateRange(e.start, soon || running ? e.end : lastDayOf(atlas, e))}</span>
          {place ? (
            <span className="bx-hz-where">
              <Flag country={e.country} />
              <span>{place}</span>
            </span>
          ) : null}
          <em data-t={e.tier} title="Kiming's grade of the event, S the biggest, then A to D">
            {e.tier}-tier
          </em>
        </span>
      </span>
      <span className="bx-hz-out">
        {live ? (
          <span className="bx-hz-live">
            <Ping />
            Live
          </span>
        ) : running ? (
          <small>Under way</small>
        ) : !soon && e.winners?.length ? (
          <Winner atlas={atlas} ids={e.winners} />
        ) : null}
        {e.prize ? <small>{money(e.prize.amount, e.prize.currency)}</small> : null}
      </span>
    </Go>
  );
}

/** Events of a year shown before the rest. */
const PER_YEAR = 8;

/**
 * One year's events, the latest first: the ones that count, with the qualifiers and small
 * cups (C and D) behind "All" where there are many.
 */
function Year({
  year,
  list,
  board,
  games,
}: {
  year: string;
  list: HostedEvent[];
  board: Board;
  games: boolean;
}) {
  const [all, setAll] = useFold(year);
  const big = list.filter((e) => /^[SAB]$/.test(e.tier));
  const first = (list.length > PER_YEAR && big.length ? big : list).slice(0, PER_YEAR);
  return (
    <section>
      <h2 className="bx-h2">
        {year}
        {list.length > first.length ? (
          <More open={all} count={list.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-panel bx-hz-evs">
        {(all ? list : first).map((e) => (
          <EventRow key={e.id} e={e} board={board} games={games} />
        ))}
      </div>
    </section>
  );
}

/** The events year by year, the latest first; the first few years, then the rest. */
export function ByYear({
  events,
  board,
  games,
}: {
  events: HostedEvent[];
  board: Board;
  games: boolean;
}) {
  const [all, setAll] = useFold("byYear");
  const years = useMemo(() => {
    const by = new Map<string, HostedEvent[]>();
    for (const e of events) {
      const y = e.start.slice(0, 4);
      by.set(y, [...(by.get(y) ?? []), e]);
    }
    return [...by.entries()];
  }, [events]);
  return (
    <>
      {(all ? years : years.slice(0, YEARS)).map(([year, list]) => (
        <Year key={year} year={year} list={list} board={board} games={games} />
      ))}
      {years.length > YEARS && !all ? (
        <button type="button" className="bx-rec-more bx-hz-more" onClick={() => setAll(true)}>
          {years.length - YEARS} earlier {years.length - YEARS === 1 ? "year" : "years"}
          <ChevronDown size={15} aria-hidden />
        </button>
      ) : null}
    </>
  );
}
