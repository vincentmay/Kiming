import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Fragment } from "react";
import type { Atlas, Follow, Tournament } from "@bearing/domain";
import { noonOf } from "@bearing/domain/days";
import { Go } from "~/parts/go";
import { EventFace } from "~/parts/marks/event";
import type { Board } from "~/view/board";
import { nameParts } from "~/view/events";
import type { Listed } from "~/view/live";
import { EventLine, Row } from "./rows";
import { matchesOf, nameOf, partOf, timeOf } from "./sections";

/** Runs of a list that say the same, in the order they come. */
function groups<T>(items: T[], keyOf: (item: T) => string): [string, T[]][] {
  const out = new Map<string, T[]>();
  for (const item of items) out.set(keyOf(item), [...(out.get(keyOf(item)) ?? []), item]);
  return [...out];
}

/**
 * Matches a day at a time (a time alone does not say which day). Within the day, each event's
 * rows together under its name, in the order they begin.
 */
export function Days({
  items,
  notes,
  board,
}: {
  items: Listed[];
  /** On what a match depends that the viewer's side only reaches by winning another. */
  notes: Map<string, string>;
  board: Board;
}) {
  const { atlas, now, times } = board;
  const eventOf = (item: Listed) => {
    const m = matchesOf(item)[0]!;
    return `${m.tournamentId}|${partOf(atlas, m) ?? ""}`;
  };
  return groups(items, (item) => times.dayKey(timeOf(item))).map(([day, list]) => (
    <div className="lv-day" key={day}>
      <h3 className="lv-day-h">{times.day(timeOf(list[0]!), now)}</h3>
      <div className="lv-list">
        {groups(list, eventOf).map(([key, rows]) => (
          <div className="lv-part" key={key}>
            <EventLine atlas={atlas} match={matchesOf(rows[0]!)[0]!} />
            {rows.map((item) => (
              <Row
                key={item.kind === "match" ? item.match.id : item.key}
                board={board}
                item={item}
                note={item.kind === "match" ? notes.get(item.match.id) : undefined}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  ));
}

/** The events that begin before the next known match. */
export function Beginning({ events, board }: { events: Tournament[]; board: Board }) {
  if (!events.length) return null;
  return (
    <div className="lv-day">
      <h3 className="lv-day-h">Events beginning</h3>
      <div className="lv-list">
        {events.map((t) => (
          <div className="lv-part" key={t.id}>
            <Link
              to="/tournament/$tournamentId"
              params={{ tournamentId: t.id }}
              className="lv-ev"
              data-alone=""
            >
              <EventFace image={t.image} game={t.discipline} size={18} />
              <b>{nameParts(t).head}</b>
              <small>{board.times.day(noonOf(t.start), board.now)}</small>
              <ChevronRight size={16} aria-hidden />
            </Link>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Names said in the line of what is idle; more of them stand on Following. */
const NAMED = 3;

/** "Nothing scheduled for Vitality, ZywOo and 2 more": said rather than left to be missed. */
export function Idle({ atlas, follows }: { atlas: Atlas; follows: Follow[] }) {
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
