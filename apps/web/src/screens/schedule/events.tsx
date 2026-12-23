import { ChevronDown, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import type { Atlas, Match, Tournament } from "@bearing/domain";
import { noonOf } from "@bearing/domain/days";
import { Go } from "~/parts/go";
import { EventFace } from "~/parts/marks/event";
import { MatchRow } from "~/parts/rows/match-row";
import { RoundLine } from "~/parts/rows/round-line";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import type { Board } from "~/view/board";
import { families, familyOf, nameParts } from "~/view/events";
import { bundle, type Listed, matchesOf } from "~/view/live";
import { counted } from "~/view/words";
import { type Block, type Day, inOrder, standingOn, toCome } from "./day";

/** A day of more matches than this folds what is played and what is far off; a shorter one does not. */
const LONG_DAY = 16;

/** How many of what is next an event shows before the rest waits behind "Show all". */
const NEXT_SHOWN = 2;

/** What a block of the day is drawn with: the events opened in full, and how to open one. */
interface Drawn {
  day: Day;
  board: Board;
  isOpen: (t: Tournament) => boolean;
  onToggle: (t: Tournament) => void;
}

/** "30 games" of chess, "8 matches" of anything else. */
const gamesOf = (t: Tournament, n: number) =>
  t.discipline === "chess" ? counted(n, "game") : counted(n, "match");

/** An event's face, its name, and under it its game as a chip, its part in bold, then the rest. */
function EventName({
  atlas,
  event,
  part,
  rest,
}: {
  atlas: Atlas;
  event: Tournament;
  part?: string;
  rest: string[];
}) {
  return (
    <>
      <EventFace image={event.image} game={event.discipline} size={30} />
      <span>
        <b>{nameParts(event).head}</b>
        <small>
          <Meta
            wrap
            facts={[fact.tag(atlas.discipline(event.discipline).short), fact.lead(part), ...rest]}
          />
        </small>
      </span>
    </>
  );
}

/** The heading of a festival's section, over its matches. */
function SectionName({ event }: { event: Tournament }) {
  return (
    <Go to={{ kind: "tournament", id: event.id }} className="bx-sev-s">
      <b>{nameParts(event).part ?? event.name}</b>
      <ChevronRight size={16} strokeWidth={2.4} aria-hidden />
    </Go>
  );
}

function Rows({ items, board, above }: { items: Listed[]; board: Board; above?: string[] }) {
  return (
    <div className="bx-rows">
      {items.map((item) =>
        item.kind === "match" ? (
          <MatchRow key={item.match.id} match={item.match} board={board} inEvent above={above} />
        ) : (
          <RoundLine key={item.key} matches={item.matches} board={board} inEvent />
        ),
      )}
    </div>
  );
}

/** What an event shows of its day while folded: the viewer's, what is live, the next few. */
function keptOf(items: Listed[], day: Day): boolean[] {
  let next = 0;
  return items.map((item) => {
    const ms = matchesOf(item);
    if (ms.some(day.own.mine) || ms.some((m) => m.status === "live")) return true;
    if (!ms.some((m) => toCome(m, day.now)) || next >= NEXT_SHOWN) return false;
    next += 1;
    return true;
  });
}

/** One event's matches of the day: what matters in rows, the rest behind one button. */
function EventMatches({
  event,
  list,
  day,
  board,
  isOpen,
  onToggle,
}: Drawn & { event: Tournament; list: Match[] }) {
  const items = inOrder(bundle(day.atlas, list), day.now);
  const kept = keptOf(items, day);
  const hidden = items.filter((_, i) => !kept[i]);
  // A few rows behind a button are no shorter than the rows themselves: only a long day folds.
  const folds =
    hidden.length > 1 && items.length > 4 && kept.some(Boolean) && day.matches.length > LONG_DAY;
  const open = !folds || isOpen(event);
  const rows = open ? items : items.filter((_, i) => kept[i]);
  const rest = hidden.flatMap(matchesOf);
  const played = rest.filter((m) => !toCome(m, day.now) && m.status !== "live").length;
  const ahead = rest.length - played;
  const summary =
    played && ahead
      ? `${played} played, ${ahead} later`
      : played
        ? `${gamesOf(event, played)} played`
        : `${ahead} later`;
  return (
    <>
      {rows.length ? <Rows items={rows} board={board} above={standingOn(day, event)} /> : null}
      {folds ? (
        <button
          type="button"
          className="bx-sev-more"
          aria-expanded={open}
          onClick={() => onToggle(event)}
        >
          <span>{open ? "" : summary}</span>
          <b>
            {open ? "Show less" : `Show all ${list.length}`}
            <ChevronDown size={16} strokeWidth={2.6} aria-hidden />
          </b>
        </button>
      ) : null}
    </>
  );
}

/**
 * An event of the day, or a festival: its name over its matches, in one card. Of a festival of
 * several sections, each stands under its own small heading.
 */
export function EventCard({ group, ...drawn }: Drawn & { group: Block[] }) {
  const { day } = drawn;
  const t = group[0]!.t;
  const { head, part } = nameParts(t);
  const many = group.length > 1;
  return (
    <section className="bx-sev" aria-label={head}>
      <Go to={{ kind: "tournament", id: t.id }} className="bx-sev-h">
        <EventName
          atlas={day.atlas}
          event={t}
          part={many ? undefined : part}
          rest={standingOn(day, t)}
        />
        <ChevronRight size={18} strokeWidth={2.4} aria-hidden />
      </Go>
      {group.flatMap((b) => [
        many ? <SectionName key={`${b.t.id}|name`} event={b.t} /> : null,
        <EventMatches key={b.t.id} {...drawn} event={b.t} list={b.list} />,
      ])}
    </section>
  );
}

/** A smaller event of the day as one line: its name, and how its day stands, opened in place. */
export function EventBrief({ group, day, board, isOpen, onToggle }: Drawn & { group: Block[] }) {
  const t = group[0]!.t;
  const list = group.flatMap((b) => b.list);
  const many = group.length > 1;
  const open = isOpen(t);
  const live = list.filter((m) => m.status === "live").length;
  const next = list.find((m) => toCome(m, day.now));
  const played = list.filter((m) => m.status !== "live" && !toCome(m, day.now)).length;
  return (
    <section className="bx-sevl" data-open={open ? "" : undefined}>
      <div className="bx-sevl-h">
        <Go to={{ kind: "tournament", id: t.id }} className="bx-sevl-go">
          <EventName
            atlas={day.atlas}
            event={t}
            part={many ? `${group.length} sections` : nameParts(t).part}
            rest={live || next ? [] : [`${gamesOf(t, played)} played`]}
          />
        </Go>
        <button
          type="button"
          className="bx-sevl-t"
          aria-expanded={open}
          aria-label={`${gamesOf(t, list.length)} of ${t.name}`}
          onClick={() => onToggle(t)}
        >
          <span data-live={live ? "" : undefined}>
            {live ? <Ping /> : null}
            {live ? `${live} live` : next ? day.times.clock(next.scheduledAt) : "Results"}
          </span>
          <ChevronDown size={18} strokeWidth={2.6} aria-hidden />
        </button>
      </div>
      {open
        ? group.flatMap((b) => [
            many ? <SectionName key={`${b.t.id}|name`} event={b.t} /> : null,
            <Rows key={b.t.id} items={inOrder(bundle(day.atlas, b.list), day.now)} board={board} />,
          ])
        : null}
    </section>
  );
}

/** An event with nothing to open here, or a festival's sections, as one line that leads there. */
function EventRow({ atlas, events, note }: { atlas: Atlas; events: Tournament[]; note: string[] }) {
  const t = events[0]!;
  return (
    <Go to={{ kind: "tournament", id: t.id }} className="bx-evl">
      <EventName
        atlas={atlas}
        event={t}
        part={events.length > 1 ? `${events.length} sections` : nameParts(t).part}
        rest={note}
      />
    </Go>
  );
}

/** Events with no match on this day, a line each under what they have in common. */
export function EventList({ said, children }: { said: string; children: ReactNode }) {
  return (
    <div className="bx-sched-evs">
      <div className="bx-cap">
        <span>{said}</span>
      </div>
      <div className="bx-panel">{children}</div>
    </div>
  );
}

/**
 * The events running on the day. A festival runs from its first section to its last, those
 * still to begin (among `shown`) with it.
 */
export function RunningRows({
  day,
  events,
  shown,
}: {
  day: Day;
  events: Tournament[];
  shown: Tournament[];
}) {
  return families(events, (t) => t).map((group) => {
    const t = group[0]!;
    const all = shown.filter((o) => familyOf(o) === familyOf(t));
    if (all.length < 2)
      return <EventRow key={t.id} atlas={day.atlas} events={group} note={standingOn(day, t)} />;
    const start = all.map((o) => o.start).sort()[0]!;
    const end = all
      .map((o) => o.end)
      .sort()
      .at(-1)!;
    const note = standingOn(day, { ...t, stages: [], start, end });
    return <EventRow key={all[0]!.id} atlas={day.atlas} events={all} note={note} />;
  });
}

/** The events about to begin, and when. */
export function SoonRows({ day, events }: { day: Day; events: Tournament[] }) {
  const { atlas, now, times, today } = day;
  return families(events, (t) => t).map((group) => {
    const t = group[0]!;
    const at = noonOf(t.start);
    // "Tomorrow" is tomorrow only while today is the day looked at: any other day gets dates.
    const said = day.key === today ? times.day(at, now) : times.date(at);
    const begun =
      t.start < today ||
      atlas.matchesOf(t.id).some((m) => m.status === "live" || m.status === "finished");
    const note = `${begun ? "Started" : "Starts"} ${/^(Today|Tomorrow)$/.test(said) ? said.toLowerCase() : said}`;
    return <EventRow key={t.id} atlas={atlas} events={group} note={[note]} />;
  });
}
