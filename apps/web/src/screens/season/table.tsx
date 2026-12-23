import { CircleDashed, Trophy } from "lucide-react";
import { useMemo } from "react";
import { type Atlas, champion, type Tournament } from "@bearing/domain";
import { bandOf, cutOf, leadsOf, type StepRead } from "@bearing/domain/seasons";
import { useRatings } from "~/data/ratings";
import { chancesOf } from "~/data/seasons";
import { Go } from "~/parts/go";
import { EventFace } from "~/parts/marks/event";
import { StatusMark, Who } from "~/parts/seasons/who";
import { chanceWords, leadWords, standingOf } from "~/parts/seasons/words";
import { useWide } from "~/ui/wide";
import type { Board } from "~/view/board";
import { plainName } from "~/view/side";

/** A step's table: place, team, record, what the place leads to, where the team stands. */
export function SeasonTable({ step, board }: { step: StepRead; board: Board }) {
  const table = step.table!;
  const { atlas, now } = board;
  const wide = useWide();
  const ids = useMemo(() => table.lines.map((l) => l.id), [table]);
  const ratings = useRatings(ids);
  const chances = useMemo(
    () => chancesOf(step, ratings, now, (id) => atlas.match(id)?.bestOf),
    [step, ratings, now, atlas],
  );
  const cut = cutOf(step.rule);
  const through = (id: string) => (table.statuses.get(id)?.standing.kind === "qualified" ? 0 : 1);
  // Before its first result a table has nobody in or out of anything: it is who takes part.
  const begun = table.lines.some((l) => l.wins + l.losses > 0);
  const rows = [...table.lines].sort((x, y) =>
    begun
      ? (table.ranks.get(x.id) ?? 99) - (table.ranks.get(y.id) ?? 99) ||
        through(x.id) - through(y.id)
      : plainName(atlas, x.id).localeCompare(plainName(atlas, y.id)),
  );
  // What the cut leads to is said once, in the chips over the table, not on every row.
  return (
    <div className="bx-se-t" data-chance={chances ? "" : undefined}>
      <div className="bx-se-row bx-se-head">
        <span />
        <span>Team</span>
        <span>W–L</span>
        <span>{begun ? "Where they stand" : ""}</span>
        {chances ? (
          <span title={cut ? `To finish in the top ${cut}, from Kiming's ratings` : undefined}>
            Chance<i> to qualify</i>
          </span>
        ) : null}
      </div>
      {rows.map((line, i) => {
        const rank = table.ranks.get(line.id) ?? i + 1;
        const status = begun ? table.statuses.get(line.id) : undefined;
        const said = standingOf(status, step.rule.others);
        const chance = chances?.get(line.id);
        return (
          <div
            key={line.id}
            className="bx-se-row"
            data-k={said?.k}
            data-cut={begun && i + 1 === cut && i + 1 < rows.length ? "" : undefined}
          >
            <span className="bx-se-n">{begun ? rank : ""}</span>
            <Who atlas={atlas} id={line.id} tight={!wide} />
            <span className="bx-se-wl bx-num">
              {line.wins}–{line.losses}
            </span>
            <span className="bx-se-st" data-k={said?.k}>
              {said && said.k !== "on" ? <StatusMark k={said.k} /> : null}
              <span>
                {said?.words}
                {said?.needs ? <small>{said.needs}</small> : null}
              </span>
            </span>
            {chances ? (
              <span className="bx-se-pc bx-num">
                {chance === undefined ? "" : chanceWords(chance, status)}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/**
 * The places a step has decided, where it has no table of its own to show. A place between two
 * known ones that Kiming has no result for is a line that says so, not a gap ("1st", "4th").
 */
export function PlaceList({
  step,
  atlas,
  points,
}: {
  step: StepRead;
  atlas: Atlas;
  /** Club points for 1st, 2nd and so on, where the places earn them. */
  points?: number[];
}) {
  const bands = new Map<string, { from: number; ids: string[] }>();
  for (const [id, b] of step.places) {
    const key = `${b.from}-${b.to}`;
    const band = bands.get(key) ?? { from: b.from, ids: [] };
    band.ids.push(id);
    bands.set(key, band);
  }
  const covered = new Set(
    [...step.places.values()].flatMap((b) =>
      Array.from({ length: b.to - b.from + 1 }, (_, i) => b.from + i),
    ),
  );
  const top = Math.max(0, ...covered);
  for (let r = 1; r <= top; r++) {
    if (covered.has(r)) continue;
    let end = r;
    while (end + 1 <= top && !covered.has(end + 1)) end++;
    bands.set(`${r}-${end}`, { from: r, ids: [] });
    r = end;
  }
  const list = [...bands.entries()].sort((x, y) => x[1].from - y[1].from);
  return (
    <div className="bx-panel bx-se-places">
      {list.map(([key, { from, ids }]) => {
        const [a, b] = key.split("-").map(Number) as [number, number];
        const leads = ids.length ? leadsOf(step.rule, from).filter((l) => l.to >= b) : [];
        return (
          <div key={key} className="bx-se-place" data-k={leads.length ? "go" : undefined}>
            <b className="bx-num">{bandOf({ from: a, to: b })}</b>
            <span>
              {ids.length ? (
                ids.map((id) => <Who key={id} atlas={atlas} id={id} size={20} />)
              ) : (
                <span className="bx-se-off">
                  <CircleDashed size={15} aria-hidden />
                  Kiming has no result for {a === b ? "this place" : "these places"}
                </span>
              )}
            </span>
            <span className="bx-se-to">
              {leads.map((l, i) => (
                <span key={i} className="bx-se-chip">
                  {/* Club points as the number each place earns, not as the bare word. */}
                  {points && l.label === "Club points" && points[from - 1]
                    ? `${points[from - 1]} club points`
                    : leadWords(l)}
                </span>
              ))}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** One step of the season, drawn as it is played: its table, its bracket, or its places. */
/** Events of one step that each have a winner of their own: every league's qualifier. */
export function separate(step: StepRead): Tournament[] {
  return step.events.filter((t) => champion(t)).length > 1 ? step.events : [];
}

/** The events of such a step, each with who won it. */
export function EventsWon({
  events,
  atlas,
  kept,
}: {
  events: Tournament[];
  atlas: Atlas;
  kept: boolean;
}) {
  return (
    <div className="bx-panel bx-se-won">
      {events.map((t) => {
        const won = kept ? undefined : champion(t);
        return (
          <div key={t.id}>
            <Go to={{ kind: "tournament", id: t.id }}>
              <EventFace image={t.image} game={t.discipline} size={24} />
              <b>{t.name}</b>
            </Go>
            {won ? (
              <span>
                <Trophy size={13} aria-label="Won by" />
                <Who atlas={atlas} id={won} size={20} />
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
