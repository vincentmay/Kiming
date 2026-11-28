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

/** How the day of a move is known, in a word or two. */
function verb(m: Move): string {
  if (isDated(m.by)) return m.kind === "join" ? "Joined" : "Left";
  return m.kind === "join" ? "First played" : "Last played";
}

/** A stretch's days, in words, for its title: "joined Mar 2022, left Dec 2024". */
function spanWords(t: Tenure): string {
  const from = t.from
    ? `${isDated(t.fromBy) ? "joined" : "first played"} ${MONTH.format(noon(t.from))}`
    : "";
  const to = t.to
    ? `${isDated(t.toBy) ? "left" : "last played"} ${MONTH.format(noon(t.to))}`
    : "still in the team";
  return [t.role, from, to].filter(Boolean).join(", ");
}

/** A stretch's years: "2022–2024", "Mar–Dec 2024", "since 2025". */
function rangeOf(t: Tenure): string {
  const y = (d: string) => d.slice(0, 4);
  if (!t.to) return t.from ? `since ${MONTH.format(noon(t.from))}` : "Now";
  if (!t.from) return `until ${MONTH.format(noon(t.to))}`;
  if (y(t.from) === y(t.to)) {
    const m = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
    return `${m.format(noon(t.from))}–${m.format(noon(t.to))} ${y(t.to)}`;
  }
  return `${y(t.from)}–${y(t.to)}`;
}

/** Whether a stretch's days are only days played: no source dates its ends. */
const played = (t: Tenure) => (!!t.from && !isDated(t.fromBy)) || (!!t.to && !isDated(t.toBy));

/** A team that may not be in the world: by the source's name for it, drawn as a plain disc. */
function teamSide(atlas: Atlas, id: string | undefined, name?: string): SideView | undefined {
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
function More({ open, count, onClick }: { open: boolean; count: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open}>
      {open ? "Fewer" : `All ${count}`}
      <ChevronDown size={15} aria-hidden className="bx-mv-more" data-open={open ? "" : undefined} />
    </button>
  );
}

/** A team's joins and leaves, the latest first. */
export function TeamMoves({
  moves,
  atlas,
  team,
  now,
}: {
  moves: Move[];
  atlas: Atlas;
  team: string;
  now: number;
}) {
  const [all, setAll] = useState(false);
  const known = moves.filter((m) => atlas.player(m.player));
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

/**
 * Who was in the team and when: a line per player with a stretch for each time they were in
 * it, the latest to be in it first. A dated join or leave is a full dot; a first or last day
 * played is a smaller one.
 */
export function WhoPlayedWhen({
  tenures,
  atlas,
  color,
  now,
}: {
  tenures: Tenure[];
  atlas: Atlas;
  color: string;
  now: number;
}) {
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    const by = new Map<string, Tenure[]>();
    for (const t of tenures) {
      if (!t.from || /coach|manager|analyst/i.test(t.role ?? "")) continue;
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
  const start = Math.min(
    ...shown.flatMap((r) => r.list.map((t) => Date.parse(`${t.from}T00:00:00Z`))),
  );
  const span = Math.max(1, now - start);
  const at = (day: string) =>
    Math.min(100, Math.max(0, ((Date.parse(`${day}T00:00:00Z`) - start) / span) * 100));
  const first = new Date(start).getUTCFullYear();
  const last = new Date(now).getUTCFullYear();
  const step = Math.ceil((last - first + 1) / 5);
  const years = Array.from({ length: last - first + 1 }, (_, i) => first + i).filter(
    (y) => (y - first) % step === 0 && at(`${y}-01-01`) > 4,
  );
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
            {years.map((y) => (
              <i key={y} className="bx-pp-yl" style={{ left: `${at(`${y}-01-01`)}%` }}>
                {y}
              </i>
            ))}
          </span>
        </div>
        {shown.map(({ player, list }) => (
          <Go key={player} to={{ kind: "player", id: player }} className="bx-pp-st">
            <b>{atlas.player(player)?.handle ?? plainName(atlas, player)}</b>
            <span className="bx-pp-tr">
              {list.map((t) => {
                const from = at(t.from!);
                const to = t.to ? at(t.to) : 100;
                return (
                  <span key={t.id} title={spanWords(t)}>
                    <i
                      className="bx-pp-tl"
                      data-on={t.to ? undefined : ""}
                      style={{ left: `${from}%`, width: `${Math.max(0.6, to - from)}%` }}
                    />
                    <i
                      className="bx-pp-td"
                      data-p={isDated(t.fromBy) ? undefined : ""}
                      style={{ left: `${from}%` }}
                    />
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

/** A player's career: team after team, the latest first, with the days and the role. */
export function CareerList({
  tenures,
  atlas,
  now,
}: {
  tenures: Tenure[];
  atlas: Atlas;
  now: number;
}) {
  const rows = tenures.filter((t) => atlas.team(t.team));
  if (!rows.length) return null;
  const dated = rows.filter((t) => t.from).map((t) => Date.parse(`${t.from}T00:00:00Z`));
  const start = dated.length ? Math.min(...dated) : now;
  const span = Math.max(1, now - start);
  const at = (day: string) =>
    Math.min(100, Math.max(0, ((Date.parse(`${day}T00:00:00Z`) - start) / span) * 100));
  return (
    <>
      <h2 className="bx-h2">Career</h2>
      <div className="bx-panel">
        {rows.map((t) => {
          const side = sideOf(atlas, t.team);
          const worn = memberOf(atlas, t.player, t.team);
          const from = t.from ? at(t.from) : 0;
          const to = t.to ? at(t.to) : 100;
          return (
            <Go
              key={t.id}
              to={{ kind: "team", id: t.team }}
              className="bx-pp-li bx-cr"
              style={{ "--pp-c": side.color } as CSSProperties}
            >
              <Disc side={side} size={34} />
              <span>
                <b>{side.name}</b>
                <span className="bx-cr-role">{t.role ? <Role role={t.role} /> : null}</span>
                <span className="bx-cr-bar" aria-hidden>
                  <i
                    style={{
                      left: `${from}%`,
                      width: `${Math.max(2, to - from)}%`,
                      background: `linear-gradient(90deg, ${worn.color}, ${worn.own ?? worn.color})`,
                    }}
                  />
                </span>
              </span>
              <span className="bx-pp-role" data-on={t.to ? undefined : ""} title={spanWords(t)}>
                {rangeOf(t)}
                {played(t) ? <small>played</small> : null}
              </span>
            </Go>
          );
        })}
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
