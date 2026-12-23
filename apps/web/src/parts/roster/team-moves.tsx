import { ArrowDownLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import { type Atlas, isDated, type Move } from "@bearing/domain";
import { Go } from "~/parts/go";
import { Role } from "~/parts/marks/champion";
import { Disc } from "~/parts/marks/disc";
import { useFold } from "~/ui/kept";
import { More } from "~/ui/more";
import { memberOf, type SideView } from "~/view/side";
import { teamSide } from "~/view/team-side";
import { dayOf, verb } from "~/view/tenure";
import { DAY, isoDay } from "@bearing/domain/days";

/** The mark of a join (in) or a leave (out), on the player's face. */
export function Mark({ kind }: { kind: Move["kind"] }) {
  return (
    <i className="bx-mv-k" data-k={kind} aria-label={kind === "join" ? "In" : "Out"}>
      {kind === "join" ? <ArrowDownLeft size={11} /> : <ArrowUpRight size={11} />}
    </i>
  );
}

/**
 * One move as a row: the player in the team's colours with an in or out mark, where they came
 * from or went to, and the day with how it is known. On a team's own page the team goes without
 * saying (`subject`); elsewhere the row shows both teams, the way the player moved.
 */
export function MoveRow({
  move,
  atlas,
  now,
  subject,
}: {
  move: Move;
  atlas: Atlas;
  now: number;
  subject?: string;
}) {
  const player = atlas.player(move.player);
  if (!player) return null;
  const team = teamSide(atlas, move.team);
  const other = teamSide(atlas, move.other, move.otherName);
  const chip = (side: SideView | undefined, named: boolean) =>
    side ? (
      <span className="bx-mv-t">
        <Disc side={side} size={18} />
        {named ? <b>{side.name}</b> : null}
      </span>
    ) : null;
  const onPage = subject === move.team;
  const path = onPage ? (
    other ? (
      <>
        <span className="bx-mv-w">{move.kind === "join" ? "from" : "to"}</span>
        {chip(other, true)}
      </>
    ) : (
      <Role role={move.role} />
    )
  ) : move.kind === "join" ? (
    <>
      {other ? (
        <>
          {chip(other, false)}
          <ArrowRight size={13} aria-label="to" className="bx-mv-a" />
        </>
      ) : null}
      {chip(team, true)}
    </>
  ) : (
    <>
      {chip(team, true)}
      {other ? (
        <>
          <ArrowRight size={13} aria-label="to" className="bx-mv-a" />
          {chip(other, false)}
        </>
      ) : null}
    </>
  );
  return (
    <Go to={{ kind: "player", id: player.id }} className="bx-pp-li bx-mv">
      <span className="bx-mv-face">
        <Disc side={memberOf(atlas, player.id, move.team)} size={34} />
        <Mark kind={move.kind} />
      </span>
      <span>
        <b>{player.handle}</b>
        <span className="bx-mv-path">
          {path}
          {move.loan ? <em className="bx-mv-loan">Loan</em> : null}
        </span>
      </span>
      <span className="bx-pp-role bx-mv-d" data-k={move.kind}>
        {dayOf(move.date, now)}
        <small>{verb(move)}</small>
      </span>
    </Go>
  );
}

/** How long a move is news, in days. */
const WINDOW = 180;

/**
 * A team's joins and leaves lately, the latest first, under the year they fell in. A first match on the
 * day the team's records begin is no move at all (`unknown`): the player was there before, and
 * it is left out; so are those the roster above already tells (`told`).
 */
export function TeamMoves({
  moves,
  atlas,
  team,
  now,
  unknown,
}: {
  moves: Move[];
  atlas: Atlas;
  team: string;
  now: number;
  /** The stretches whose start is not known, by id. */
  unknown: Set<string>;
}) {
  const [all, setAll] = useFold("teamMoves");
  // The news of this transfer window: who came and left in the years before is the chart's.
  const lately = isoDay(now - WINDOW * DAY);
  const known = moves.filter(
    (m) =>
      m.date >= lately &&
      atlas.player(m.player) &&
      // Only what a source dates is a move: a first or last match is a day played, and who
      // played when is the chart's to show.
      isDated(m.by) &&
      !(m.kind === "join" && unknown.has(m.id.replace(/\|join$/, ""))),
  );
  if (!known.length) return null;
  const shown = all ? known.slice(0, 40) : known.slice(0, 6);
  const years: { year: string; list: Move[] }[] = [];
  for (const m of shown) {
    const year = m.date.slice(0, 4);
    const last = years.at(-1);
    if (last?.year === year) last.list.push(m);
    else years.push({ year, list: [m] });
  }
  return (
    <div className="bx-panel bx-sq-hist">
      <h3 className="bx-mv-h">
        Moves
        {known.length > 6 ? (
          <More open={all} count={Math.min(known.length, 40)} onClick={() => setAll(!all)} />
        ) : null}
      </h3>
      {years.map(({ year, list }) => (
        <div key={year} className="bx-sq-year">
          <h4>{year}</h4>
          {list.map((m) => (
            <MoveRow key={m.id} move={m} atlas={atlas} now={now} subject={team} />
          ))}
        </div>
      ))}
    </div>
  );
}
