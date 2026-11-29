import "./pages-people.css";
import "./pages-roster.css";
import { type Atlas, type DisciplineId, type Move, type Tenure, isDated } from "@bearing/domain";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, ChevronDown } from "lucide-react";
import { type CSSProperties, useMemo, useState } from "react";
import { useMoves } from "../lib/rosters";
import type { Board } from "./board";
import { Go } from "./links";
import { type SideView, memberOf, plainName, sideOf } from "./model";
import { Disc, Role } from "./ui";

/**
 * Roster history on the pages: a team's moves and who played when, a player's career, and the
 * latest moves of the games the viewer follows. Days a source dates are said as joins and
 * leaves; days worked out from playing are said as days played.
 */

const MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const noon = (day: string) => new Date(`${day}T12:00:00Z`);

/** "12 Mar" in the current year, "Mar 2024" before it. */
function dayOf(day: string, now: number): string {
  return day.startsWith(String(new Date(now).getUTCFullYear()))
    ? SHORT.format(noon(day))
    : MONTH.format(noon(day));
}

/**
 * How the day of a move is known, in a word or two. Only a source that dates joins and leaves
 * makes a join or a leave; a day worked out from Kiming's own matches is the first or last match
 * the player played for the team, and says no more than that.
 */
function verb(m: Move): string {
  if (isDated(m.by)) return m.kind === "join" ? "Joined" : "Left";
  return m.kind === "join" ? "First match" : "Last match";
}

const DAY = 86_400_000;
const days = (a: string, b: string) =>
  (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY;
/** How close to the start of the records a first match is still only where the records begin. */
const EDGE_SLACK = 45;

/**
 * Where a stretch begins on the page: the day a source dates the join, or else the first day
 * the player is seen playing. Rows written before `first` was kept have the day played in `from`.
 */
export function startDay(t: Tenure): string | undefined {
  return t.from ?? t.first;
}

/** Whether a stretch's start is a join a source dates, not a day played. */
export function joinDated(t: Tenure): boolean {
  return !!t.from && isDated(t.fromBy);
}

/**
 * The first day a team's own records of play reach back to: the earliest stretch whose start is
 * a day played rather than a day a source dates. Kiming keeps matches for a window of time, and
 * a player who was in the team before it shows up there on its first day.
 */
export function recordStart(tenures: Tenure[]): string | undefined {
  let edge: string | undefined;
  for (const t of tenures) {
    const day = startDay(t);
    if (day && !joinDated(t) && (!edge || day < edge)) edge = day;
  }
  return edge;
}

/**
 * Whether a stretch's start is not known: no source dates it, and nothing shows the player
 * arriving. The roster history marks a first day that is only where Kiming's records begin
 * (`firstEdge`); for rows written before it, a first match no later than where the team's
 * records begin (`edge`), with no team the player came from, is taken the same way. Such a
 * stretch began some time before its first day on record.
 */
export function startUnknown(t: Tenure, came: boolean, edge?: string): boolean {
  if (joinDated(t)) return false;
  const day = startDay(t);
  if (!day || t.firstEdge) return true;
  if (came || t.first) return false;
  return !edge || days(edge, day) <= EDGE_SLACK;
}

/**
 * The stretches of a team whose start is not known, by id, from the team's moves (a join that
 * says where the player came from shows them arriving).
 */
export function unknownStarts(tenures: Tenure[], moves: Move[]): Set<string> {
  const edge = recordStart(tenures);
  const came = new Set(
    moves.filter((m) => m.kind === "join" && (m.other || m.otherName)).map((m) => m.id),
  );
  return new Set(
    tenures.filter((t) => startUnknown(t, came.has(`${t.id}|join`), edge)).map((t) => t.id),
  );
}

/**
 * A stretch's days, in words, for its title: "joined Mar 2022, left Dec 2024". A start that is
 * only where the records begin is said as no more than that: "playing since at least May 2026".
 */
function spanWords(t: Tenure, open = false): string {
  const day = startDay(t);
  const from = !day
    ? ""
    : open
      ? `playing since at least ${MONTH.format(noon(day))}`
      : `${joinDated(t) ? "joined" : "first match"} ${MONTH.format(noon(day))}`;
  const to = t.to
    ? `${isDated(t.toBy) ? "left" : "last match"} ${MONTH.format(noon(t.to))}`
    : "still in the team";
  return [t.role, from, to].filter(Boolean).join(", ");
}

/** A team that may not be in the world: by the source's name for it, drawn as a plain disc. */
export function teamSide(
  atlas: Atlas,
  id: string | undefined,
  name?: string,
): SideView | undefined {
  if (id && atlas.team(id)) return sideOf(atlas, id);
  if (!name) return undefined;
  return {
    id: null,
    name,
    label: name,
    short: name.slice(0, 2).toUpperCase(),
    color: "var(--ink3)",
    ink: "var(--surface)",
    plural: true,
  };
}

/** The mark of a join (in) or a leave (out), on the player's face. */
function Mark({ kind }: { kind: Move["kind"] }) {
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

/** A heading with a button on its right that shows more of the list, or fewer again. */
export function More({
  open,
  count,
  onClick,
}: {
  open: boolean;
  count: number;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open}>
      {open ? "Fewer" : `All ${count}`}
      <ChevronDown size={15} aria-hidden className="bx-mv-more" data-open={open ? "" : undefined} />
    </button>
  );
}

/**
 * A team's joins and leaves, the latest first. A first match on the day the team's records
 * begin is no move at all (`unknown`): the player was there before, and it is left out.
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
  const [all, setAll] = useState(false);
  const known = moves.filter(
    (m) =>
      atlas.player(m.player) && !(m.kind === "join" && unknown.has(m.id.replace(/\|join$/, ""))),
  );
  if (!known.length) return null;
  const shown = all ? known.slice(0, 40) : known.slice(0, 6);
  return (
    <>
      <h2 className="bx-h2">
        Moves
        {known.length > 6 ? (
          <More open={all} count={Math.min(known.length, 40)} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-panel">
        {shown.map((m) => (
          <MoveRow key={m.id} move={m} atlas={atlas} now={now} subject={team} />
        ))}
      </div>
    </>
  );
}

const MON = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });

/** The marks along the top of the chart: years over a long stretch, months over a short one. */
function ticksOf(start: number, now: number, at: (day: string) => number) {
  const first = new Date(start);
  const last = new Date(now);
  const months =
    (last.getUTCFullYear() - first.getUTCFullYear()) * 12 +
    last.getUTCMonth() -
    first.getUTCMonth();
  if (months >= 20) {
    const step = Math.ceil((last.getUTCFullYear() - first.getUTCFullYear() + 1) / 5);
    const out: { key: string; label: string; left: number }[] = [];
    for (let y = first.getUTCFullYear() + 1; y <= last.getUTCFullYear(); y += step)
      out.push({ key: String(y), label: String(y), left: at(`${y}-01-01`) });
    return out.filter((t) => t.left > 4 && t.left < 94);
  }
  const step = months > 8 ? 3 : months > 3 ? 2 : 1;
  const out: { key: string; label: string; left: number }[] = [];
  const d = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  for (; d.getTime() <= now; d.setUTCMonth(d.getUTCMonth() + step)) {
    const day = d.toISOString().slice(0, 10);
    // January says its year; the other months go without.
    out.push({
      key: day,
      label: d.getUTCMonth() === 0 ? String(d.getUTCFullYear()) : MON.format(d),
      left: at(day),
    });
  }
  return out.filter((t) => t.left > 4 && t.left < 94);
}

/**
 * Who was in the team and when: a line per player with a stretch for each time they were in
 * it, the latest to be in it first. A dated join or leave is a full dot; a first or last match
 * is a smaller one; a stretch that began before the team's records fades in, with no dot.
 */
export function WhoPlayedWhen({
  tenures,
  atlas,
  color,
  now,
  unknown,
}: {
  tenures: Tenure[];
  atlas: Atlas;
  color: string;
  now: number;
  /** The stretches whose start is not known, by id. */
  unknown: Set<string>;
}) {
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    const by = new Map<string, Tenure[]>();
    for (const t of tenures) {
      if (!startDay(t) || /coach|manager|analyst/i.test(t.role ?? "")) continue;
      by.set(t.player, [...(by.get(t.player) ?? []), t]);
    }
    const end = (list: Tenure[]) =>
      list.some((t) => !t.to) ? "9999" : list.reduce((x, t) => (t.to! > x ? t.to! : x), "");
    return [...by.entries()]
      .map(([player, list]) => ({ player, list, end: end(list) }))
      .sort((a, b) => b.end.localeCompare(a.end) || a.player.localeCompare(b.player));
  }, [tenures]);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, 12);
  const first = Math.min(
    ...shown.flatMap((r) => r.list.map((t) => Date.parse(`${startDay(t)}T00:00:00Z`))),
  );
  // Room on the left for a stretch that fades in from before the records.
  const start = first - (now - first) * 0.08;
  const span = Math.max(1, now - start);
  const at = (day: string) =>
    Math.min(100, Math.max(0, ((Date.parse(`${day}T00:00:00Z`) - start) / span) * 100));
  const ticks = ticksOf(first, now, at);
  return (
    <>
      <h2 className="bx-h2">
        Who played when
        {rows.length > 12 ? (
          <More open={all} count={rows.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-panel bx-pp-hist" style={{ "--pp-c": color } as CSSProperties}>
        <div className="bx-pp-st" aria-hidden>
          <span />
          <span className="bx-pp-tr">
            {ticks.map((y) => (
              <i key={y.key} className="bx-pp-yl" style={{ left: `${y.left}%` }}>
                {y.label}
              </i>
            ))}
          </span>
        </div>
        {shown.map(({ player, list }) => (
          <Go key={player} to={{ kind: "player", id: player }} className="bx-pp-st">
            <b>{atlas.player(player)?.handle ?? plainName(atlas, player)}</b>
            <span className="bx-pp-tr">
              {list.map((t) => {
                const open = unknown.has(t.id);
                const from = at(startDay(t)!);
                const to = t.to ? at(t.to) : 100;
                return (
                  <span key={t.id} title={spanWords(t, open)}>
                    <i
                      className="bx-pp-tl"
                      data-on={t.to ? undefined : ""}
                      data-open={open ? "" : undefined}
                      style={
                        open
                          ? {
                              left: `calc(${from}% - 18px)`,
                              width: `calc(${Math.max(0.6, to - from)}% + 18px)`,
                            }
                          : { left: `${from}%`, width: `${Math.max(0.6, to - from)}%` }
                      }
                    />
                    {open ? null : (
                      <i
                        className="bx-pp-td"
                        data-p={joinDated(t) ? undefined : ""}
                        style={{ left: `${from}%` }}
                      />
                    )}
                    {t.to ? (
                      <i
                        className="bx-pp-td"
                        data-end=""
                        data-p={isDated(t.toBy) ? undefined : ""}
                        style={{ left: `${to}%` }}
                      />
                    ) : null}
                  </span>
                );
              })}
            </span>
          </Go>
        ))}
      </div>
    </>
  );
}

/** The games whose moves the viewer would want: those of the teams and players they follow. */
function followedGames(atlas: Atlas): {
  games: DisciplineId[];
  teams: string[];
  players: Set<string>;
} {
  const teams = new Set<string>();
  const players = new Set<string>();
  const count = new Map<DisciplineId, number>();
  const add = (game: DisciplineId) => count.set(game, (count.get(game) ?? 0) + 1);
  for (const c of atlas.world.competitors) {
    if (!atlas.followsCompetitor(c.id)) continue;
    if (c.kind === "team") teams.add(c.id);
    else players.add(c.id);
  }
  for (const id of players) {
    const stint = atlas.world.stints.find((s) => s.playerId === id && !s.to);
    if (stint) teams.add(stint.teamId);
  }
  for (const id of teams) {
    const team = atlas.team(id);
    if (team) add(team.discipline);
  }
  for (const f of atlas.world.follows)
    if (f.kind === "discipline" && atlas.discipline(f.id as DisciplineId).competitor === "team")
      add(f.id as DisciplineId);
  const games = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
  return { games, teams: [...teams], players };
}

/**
 * The latest moves of each game the viewer follows teams or players in: those of their own
 * teams and players first, then the rest of the game's, the latest first.
 */
export function FollowedMoves({ board }: { board: Board }) {
  const { now } = board;
  const followed = useMemo(() => followedGames(board.atlas), [board.atlas]);
  const { moves, atlas } = useMoves(board.atlas, followed.games, followed.teams);
  const mine = (m: Move) => followed.teams.includes(m.team) || followed.players.has(m.player);
  const lists = followed.games
    .map((game) => {
      const all = (moves.get(game) ?? []).filter(
        (m) => atlas.player(m.player) && atlas.team(m.team),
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
      return { game, list: [...list.filter(mine), ...list.filter((m) => !mine(m))].slice(0, 5) };
    })
    .filter((g) => g.list.length);
  if (!lists.length) return null;
  return (
    <>
      <h2 className="bx-h2">Latest moves</h2>
      <div className="bx-mv-games">
        {lists.map(({ game, list }) => (
          <div key={game} className="bx-panel">
            <h3 className="bx-mv-h">{atlas.discipline(game).name}</h3>
            {list.map((m) => (
              <MoveRow key={m.id} move={m} atlas={atlas} now={now} />
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
