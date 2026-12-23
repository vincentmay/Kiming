import {
  type Atlas,
  type DisciplineId,
  type Move,
  type Squad,
  type SquadMember,
  type SquadMove,
  type Tenure,
  contractOf,
  isDated,
  positionIndex,
  squadView,
} from "@bearing/domain";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, ChevronDown, ChevronRight } from "lucide-react";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
import { useMoves } from "~/data/rosters";
import { useFold } from "~/parts/rows/match-row";
import type { Board } from "~/view/board";
import { Go } from "~/parts/links";
import { type SideView, memberOf, plainName, sideOf } from "~/view/side";
import type { Form } from "~/screens/team/team";
import { Disc } from "~/parts/marks/disc";
import { Role } from "~/parts/marks/champion";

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

/** A break in play shorter than this, in days, does not end a player's time in a team. */
const SAME_SPELL = 120;

/**
 * Where a player's time in the team really began: the first of the stretches before the open one
 * that follow on each other with only a short break (a stand-in for an event, a pause in play).
 */
export function spellStart(tenures: Tenure[], open: Tenure | undefined): Tenure | undefined {
  if (!open) return undefined;
  const before = tenures
    .filter((t) => t.player === open.player && t.team === open.team && t !== open && t.to)
    .sort((a, b) => (b.to ?? "").localeCompare(a.to ?? ""));
  let first = open;
  for (const t of before) {
    const day = startDay(first);
    if (joinDated(first) || !day || days(t.to!, day) > SAME_SPELL) break;
    if ((startDay(t) ?? "") < day) first = t;
  }
  return first;
}

/**
 * The stretches with those of one player that follow on each other after a short break made one:
 * a week's stand-in does not cut a player's years in the team in two.
 */
function spells(tenures: Tenure[]): Tenure[] {
  const out: Tenure[] = [];
  const last = new Map<string, number>();
  const ordered = [...tenures].sort((a, b) => (startDay(a) ?? "").localeCompare(startDay(b) ?? ""));
  for (const t of ordered) {
    const key = `${t.player}|${t.team}`;
    const i = last.get(key);
    const before = i === undefined ? undefined : out[i]!;
    const day = startDay(t);
    if (before?.to && day && !joinDated(t) && days(before.to, day) <= SAME_SPELL) {
      out[i!] = { ...before, to: t.to, toBy: t.toBy, role: t.role ?? before.role };
      continue;
    }
    last.set(key, out.push(t) - 1);
  }
  return out;
}

/**
 * A player the source lists twice, with an id for each role, once: of two stretches under one
 * name at the same time, the one whose role somebody else held longer meanwhile is left out.
 */
function once(tenures: Tenure[], nameOf: (player: string) => string): Tenure[] {
  const key = (t: Tenure) => nameOf(t.player).toLowerCase();
  const from = (t: Tenure) => Date.parse(startDay(t) ?? "2000-01-01");
  const to = (t: Tenure) => Date.parse(t.to ?? "2100-01-01");
  const shared = (x: Tenure, y: Tenure) =>
    Math.max(0, Math.min(to(x), to(y)) - Math.max(from(x), from(y)));
  // How long somebody else held the role at the same time.
  const taken = (t: Tenure) =>
    tenures
      .filter((o) => !!t.role && o.role === t.role && key(o) !== key(t))
      .reduce((sum, o) => sum + shared(o, t), 0);
  return tenures.filter(
    (t) =>
      !tenures.some(
        (o) =>
          o.player !== t.player &&
          key(o) === key(t) &&
          shared(o, t) > 0 &&
          (taken(o) === taken(t) ? o.player < t.player : taken(o) < taken(t)),
      ),
  );
}

/** Leaguepedia's squads are dated from late in 2019 on: who joined before may have been there longer. */
const orEarlier = (day: string) => (day < "2020" ? " or earlier" : "");

/**
 * A stretch's days, in words, for its title: "joined Mar 2022, left Dec 2024". A start that is
 * only where the records begin is said as no more than that: "since at least May 2026".
 */
function spanWords(t: Tenure, open = false): string {
  const day = startDay(t);
  const from = !day
    ? ""
    : open
      ? `since at least ${MONTH.format(noon(day))}`
      : `${joinDated(t) ? "joined" : "first match"} ${MONTH.format(noon(day))}${t.fromBy === "leaguepedia" ? orEarlier(day) : ""}`;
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
  const lately = new Date(now - WINDOW * 86_400_000).toISOString().slice(0, 10);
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
    const step = Math.ceil((last.getUTCFullYear() - first.getUTCFullYear() + 1) / 7);
    const out: { key: string; label: string; left: number }[] = [];
    for (let y = first.getUTCFullYear() + 1; y <= last.getUTCFullYear(); y += step)
      out.push({ key: String(y), label: String(y), left: at(`${y}-01-01`) });
    return out.filter((t) => t.left > 3 && t.left < 97);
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
  return out.filter((t) => t.left > 3 && t.left < 97);
}

/** The span a chart shows unless all years are asked for. */
const YEARS_SHOWN = 6;
const YEAR = 365.25 * DAY;

const handleOf = (atlas: Atlas, id: string) =>
  (atlas.player(id)?.handle ?? plainName(atlas, id)).trim();

interface Bar {
  t: Tenure;
  from: number;
  to: number;
  /** It began before the chart's left edge, or before the team's records: it fades in. */
  cut: boolean;
}

/**
 * Who was in the team and when: a line for each player, named at its start, in League by position
 * from top to support with the player's sign before the name. A stretch going on is drawn in the
 * team's colour; one that began before the team's records, or before the chart's edge, fades in.
 * Hovering or pressing a stretch tells it in the line above, with the way to the player.
 */
export function WhoPlayedWhen({
  tenures,
  atlas,
  color,
  ink,
  now,
  unknown,
}: {
  tenures: Tenure[];
  atlas: Atlas;
  color: string;
  ink?: string;
  now: number;
  /** The stretches whose start is not known, by id. */
  unknown: Set<string>;
}) {
  const [all, setAll] = useFold("whoPlayedWhen");
  const [picked, setPicked] = useState<string | undefined>();
  // A press holds the choice, so that the way up to the card does not change whom it names.
  const [held, setHeld] = useState(false);
  const players = useMemo(
    () =>
      spells(
        once(
          tenures.filter((t) => startDay(t) && !/coach|manager|analyst/i.test(t.role ?? "")),
          (id) => handleOf(atlas, id),
        ),
      ),
    [tenures, atlas],
  );
  const byPosition =
    new Set(players.filter((t) => positionIndex(t.role) >= 0).map((t) => t.player)).size >= 3;
  const earliest = Math.min(...players.map((t) => Date.parse(`${startDay(t)}T00:00:00Z`)));
  const long = now - earliest > YEARS_SHOWN * YEAR;
  const start = all || !long ? earliest - (now - earliest) * 0.04 : now - YEARS_SHOWN * YEAR;
  const span = Math.max(1, now - start);
  const at = (ms: number) => Math.min(100, Math.max(0, ((ms - start) / span) * 100));
  const ms = (day: string) => Date.parse(`${day}T00:00:00Z`);
  const bars: Bar[] = players
    .map((t) => {
      const from = ms(startDay(t)!);
      const to = t.to ? ms(t.to) : now;
      return { t, from: Math.max(from, start), to, cut: from < start || unknown.has(t.id) };
    })
    .filter((b) => b.to > start);
  const lanes = [...new Set(bars.map((b) => b.t.player))]
    .map((player) => {
      const mine = bars.filter((b) => b.t.player === player);
      const latest = mine.reduce((x, b) => (b.to > x.to ? b : x));
      const place = positionIndex(latest.t.role);
      return {
        player,
        name: handleOf(atlas, player),
        role: byPosition && place >= 0 ? latest.t.role : undefined,
        order: byPosition ? (place < 0 ? 9 : place) : 0,
        bars: mine,
        end: latest.to,
      };
    })
    .sort((a, b) => b.end - a.end || a.name.localeCompare(b.name))
    .slice(0, all ? 40 : 10)
    // The latest ten, then by position: each position's own players stand together.
    .sort((a, b) => a.order - b.order);
  if (!bars.length) return null;
  // Unless one is picked, the latest to arrive of those still in the team is told.
  const shown =
    bars.find((b) => b.t.id === picked) ??
    [...bars].sort((a, b) => Number(!!a.t.to) - Number(!!b.t.to) || b.from - a.from)[0]!;
  const who = atlas.player(shown.t.player);
  const name = handleOf(atlas, shown.t.player);
  const ticks = ticksOf(start, now, (day) => at(ms(day)));
  // More to see: someone who had left before the years shown, or more names than the lanes hold.
  const gone = players.some((t) => t.to && ms(t.to) <= now - YEARS_SHOWN * YEAR);
  const many = all || gone || new Set(bars.map((b) => b.t.player)).size > 10;
  const readout = (
    <>
      <Disc side={memberOf(atlas, shown.t.player, shown.t.team)} size={32} />
      <span>
        <b>{name}</b>
        <small>{spanWords(shown.t, unknown.has(shown.t.id))}</small>
      </span>
      {who ? <ChevronRight size={17} aria-hidden /> : <span />}
    </>
  );
  return (
    <>
      <h2 className="bx-h2">
        Who played when
        {many ? (
          <button type="button" onClick={() => setAll(!all)} aria-expanded={all}>
            {all ? `Last ${YEARS_SHOWN} years` : "All years"}
          </button>
        ) : null}
      </h2>
      <div
        className="bx-panel bx-wp"
        style={{ "--tl-c": color, "--tl-ink": ink ?? "#fff" } as CSSProperties}
      >
        {who ? (
          <Go to={{ kind: "player", id: who.id }} className="bx-wp-read" aria-live="polite">
            {readout}
          </Go>
        ) : (
          <div className="bx-wp-read" aria-live="polite">
            {readout}
          </div>
        )}
        <div className="bx-wp-axis" aria-hidden>
          <span />
          <span className="bx-wp-tr">
            {ticks.map((y) => (
              <i key={y.key} style={{ left: `${y.left}%` }}>
                {y.label}
              </i>
            ))}
          </span>
        </div>
        {lanes.map((lane) => (
          // The whole line can be pressed: the name for the latest stretch, beside a bar the nearest.
          <div
            key={lane.player}
            className="bx-wp-lane"
            onClick={(event) => {
              if ((event.target as Element).closest(".bx-wp-bar")) return;
              setHeld(true);
              const track = event.currentTarget.lastElementChild!.getBoundingClientRect();
              const x = ((event.clientX - track.left) / Math.max(1, track.width)) * 100;
              const off = (b: Bar) => Math.max(0, at(b.from) - x, x - at(b.to));
              setPicked(
                lane.bars.reduce((a, b) =>
                  x < 0 ? (b.to > a.to ? b : a) : off(b) < off(a) ? b : a,
                ).t.id,
              );
            }}
          >
            <span className="bx-wp-lab" title={lane.name}>
              {lane.role ? <Role role={lane.role} bare /> : null}
              <b>{lane.name}</b>
            </span>
            <span className="bx-wp-tr">
              {lane.bars.map((bar) => {
                const left = at(bar.from);
                const words = `${lane.name}: ${spanWords(bar.t, unknown.has(bar.t.id))}`;
                return (
                  <button
                    key={bar.t.id}
                    type="button"
                    className="bx-wp-bar"
                    style={{ left: `${left}%`, width: `${Math.max(0.8, at(bar.to) - left)}%` }}
                    data-on={bar.t.to ? undefined : ""}
                    data-cut={bar.cut ? "" : undefined}
                    aria-pressed={shown.t.id === bar.t.id}
                    aria-label={words}
                    title={words}
                    onClick={() => {
                      setHeld(true);
                      setPicked(bar.t.id);
                    }}
                    onFocus={() => setPicked(bar.t.id)}
                    onPointerEnter={(e) => {
                      if (e.pointerType === "mouse" && !held) setPicked(bar.t.id);
                    }}
                  />
                );
              })}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// The roster now, as Leaguepedia has it

const LONG = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const isoDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/** A join, in words: "since 2019", "since Mar 2026". */
function sinceText(day: string, now: number): string {
  return `since ${day.startsWith(String(new Date(now).getUTCFullYear())) ? MONTH.format(noon(day)) : day.slice(0, 4)}${orEarlier(day)}`;
}

/** The address of the wiki's page. */
export const wikiPage = (page: string) =>
  `https://lol.fandom.com/wiki/${encodeURIComponent(page.replace(/ /g, "_"))}`;

/** How someone's contract stands, as a short chip and its longer title. */
export function contractChip(
  m: Pick<SquadMember, "contract" | "contractText" | "extended">,
  now: number,
): { k: string; text: string; title: string } | undefined {
  const c = contractOf(m, isoDay(now));
  if (!c) return undefined;
  if (c.kind === "until")
    return {
      k: c.kind,
      text: `Until ${MONTH.format(noon(c.day))}`,
      title: `Contract until ${LONG.format(noon(c.day))}`,
    };
  if (c.kind === "expired")
    return {
      k: c.kind,
      text: "Contract expired",
      title: `Contract ran until ${LONG.format(noon(c.day))}; no extension announced since`,
    };
  if (c.kind === "extended")
    return {
      k: c.kind,
      text: "Extended",
      title: `Contract extended on ${LONG.format(noon(c.day))}; no new end announced`,
    };
  return { k: c.kind, text: c.text, title: `Contract: ${c.text}` };
}

/** A standing that is not a plain place in the team, in a word or two. */
const STANDING: Record<string, string> = {
  sub: "Substitute",
  official_sub: "Substitute",
  temp_sub: "Stand-in",
  inactive: "Inactive",
  loaned_out: "Loaned out",
  on_loan: "On loan",
  trial: "On trial",
  set_to_leave: "To leave",
};

const initials = (name: string) =>
  name
    .replace(/[^\p{L}\p{N}]/gu, "")
    .slice(0, 2)
    .toUpperCase() || "?";

/** A face: the player's own where Kiming has them, else their initials, quietly. */
function Face({
  atlas,
  id,
  name,
  team,
  size,
}: {
  atlas: Atlas;
  id?: string;
  name: string;
  team: string;
  size: number;
}) {
  if (id && atlas.player(id)) return <Disc side={memberOf(atlas, id, team)} size={size} />;
  return (
    <Disc
      side={{
        id: null,
        name,
        label: name,
        short: initials(name),
        color: "var(--sunk)",
        ink: "var(--ink2)",
        plural: false,
      }}
      size={size}
    />
  );
}

/** A row that leads to the player where Kiming has them, and is plain otherwise. */
function Person({
  atlas,
  id,
  className,
  children,
}: {
  atlas: Atlas;
  id?: string;
  className: string;
  children: ReactNode;
}) {
  return id && atlas.player(id) ? (
    <Go to={{ kind: "player", id }} className={className}>
      {children}
    </Go>
  ) : (
    <div className={className}>{children}</div>
  );
}

/**
 * Someone in the team now: face, name and real name, role and since when, a chip for how their
 * contract stands (and their standing, off the line-up), and their form where Kiming has it.
 */
export function SquadRow({
  atlas,
  team,
  member,
  now,
  form,
}: {
  atlas: Atlas;
  team: string;
  member: SquadMember;
  now: number;
  form?: Form;
}) {
  const p = member.player ? atlas.player(member.player) : undefined;
  const contract = contractChip(member, now);
  const standing = member.standing ? (STANDING[member.standing] ?? undefined) : undefined;
  return (
    <Person atlas={atlas} id={member.player} className="bx-pp-li bx-pp-person bx-sq-p">
      <Face atlas={atlas} id={member.player} name={member.name} team={team} size={40} />
      <span>
        <b>
          {p?.handle ?? member.name}
          {p?.name ? <em>{p.name}</em> : null}
        </b>
        <span className="bx-pp-meta">
          {member.role ? <Role role={member.role} /> : null}
          {member.since ? <small>{sinceText(member.since, now)}</small> : null}
        </span>
        {contract || standing ? (
          <span className="bx-sq-chips">
            {standing ? <i data-k="standing">{standing}</i> : null}
            {contract ? (
              <i data-k={contract.k} title={contract.title}>
                {contract.k === "until"
                  ? contract.text.replace("Until", "Contract until")
                  : contract.text}
              </i>
            ) : null}
          </span>
        ) : null}
      </span>
      {form ? (
        <span
          className="bx-pp-out bx-pp-form"
          title={form.title}
          data-p={form.provisional ? "" : undefined}
        >
          <b>{form.value}</b>
          <small>{form.label}</small>
        </span>
      ) : (
        <span />
      )}
    </Person>
  );
}

/** What an announced change does, in a word or two. */
function moveWords(m: SquadMove): string {
  switch (m.kind) {
    case "join":
      return m.standing === "temp_sub"
        ? "Stand-in"
        : m.standing === "trial"
          ? "On trial"
          : m.returning
            ? "Returning"
            : "Joins";
    case "extend":
      return "Contract extended";
    case "role":
      return m.was ? `Was ${m.was}` : "New role";
    case "to_sub":
      return "To the bench";
    case "to_starting":
      return "Into the line-up";
    case "inactive":
      return "Inactive";
    case "active":
      return "Active again";
    case "loan_out":
      return "Loaned out";
    case "loan_in":
      return "On loan";
    case "loan_end":
      return "Back from loan";
    case "set_to_leave":
      return "To leave";
    case "opportunities":
      return "Open to offers";
    case "retire":
      return "Retired";
    default:
      return "Left";
  }
}

const plainKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * An announced change as a row: the person with an in or out mark, their role and what changed
 * (where a player who left went, or that they are a free agent), and on the right the day, which
 * leads to the announcement where the wiki cites one. On a player's own page (`showTeam`) the
 * row is the team's instead: its mark and name, leading to it.
 */
export function SquadMoveRow({
  move,
  atlas,
  team,
  now,
  showTeam,
}: {
  move: SquadMove;
  atlas: Atlas;
  team: string;
  now: number;
  showTeam?: boolean;
}) {
  const leaving = move.kind === "leave" || move.kind === "retire";
  const next = move.next
    ? atlas.world.competitors.find(
        (c) =>
          c.kind === "team" && c.discipline === "lol" && plainKey(c.name) === plainKey(move.next!),
      )
    : undefined;
  const nextSide = move.next ? teamSide(atlas, next?.id, move.next) : undefined;
  const words = moveWords(move);
  const chips = [
    ...(move.free ? ["Free agent"] : []),
    ...(move.expired ? ["Contract expired"] : []),
  ];
  const day = (
    <>
      <b>{dayOf(move.date, now)}</b>
      <small>{move.registered ? "Registered" : leaving ? "Left" : "Announced"}</small>
    </>
  );
  let host = "";
  try {
    host = move.source ? new URL(move.source.url).hostname.replace(/^www\./, "") : "";
  } catch {
    host = "";
  }
  const mark = move.kind === "join" || leaving ? <Mark kind={leaving ? "leave" : "join"} /> : null;
  const own = showTeam ? teamSide(atlas, team) : undefined;
  const body = (
    <>
      <span className="bx-mv-face">
        {own ? (
          <Disc side={own} size={40} />
        ) : (
          <Face atlas={atlas} id={move.player} name={move.name} team={team} size={40} />
        )}
        {mark}
      </span>
      <span>
        <b>{own ? own.name : (atlas.player(move.player ?? "")?.handle ?? move.name)}</b>
        <span className="bx-pp-meta">
          {move.role ? <Role role={move.role} /> : null}
          {nextSide ? (
            <span className="bx-mv-t">
              <span className="bx-mv-w">to</span>
              <Disc side={nextSide} size={18} />
              <b>{nextSide.name}</b>
            </span>
          ) : leaving && move.kind === "leave" ? null : (
            <small>{words}</small>
          )}
        </span>
        {chips.length ? (
          <span className="bx-sq-chips">
            {chips.map((c) => (
              <i key={c}>{c}</i>
            ))}
          </span>
        ) : null}
      </span>
    </>
  );
  return (
    <div className="bx-sq-mv" data-k={leaving ? "leave" : "join"}>
      {own?.id ? (
        <Go to={{ kind: "team", id: own.id }} className="bx-sq-who">
          {body}
        </Go>
      ) : (
        <Person atlas={atlas} id={showTeam ? undefined : move.player} className="bx-sq-who">
          {body}
        </Person>
      )}
      {move.source ? (
        <a
          className="bx-sq-when"
          href={move.source.url}
          target="_blank"
          rel="noreferrer"
          title={`${move.source.title ?? host}, as Leaguepedia cites it`}
        >
          {day}
        </a>
      ) : (
        <span className="bx-sq-when">{day}</span>
      )}
    </div>
  );
}

/** A group of the roster: a panel with its name on top, a few shown and the rest on asking. */
function Group({
  label,
  count,
  children,
}: {
  label: string;
  count: number;
  children: ReactNode[];
}) {
  const [all, setAll] = useFold(label);
  const cap = 5;
  return (
    <div className="bx-panel">
      <h3 className="bx-mv-h">
        {label}
        {count > cap + 1 ? <More open={all} count={count} onClick={() => setAll(!all)} /> : null}
      </h3>
      {count > cap + 1 && !all ? children.slice(0, cap) : children}
    </div>
  );
}

/**
 * A League team's roster as Leaguepedia has it now: the line-up by position, those waiting
 * behind it, the staff, and who came and left lately. The wiki is
 * named as the source, with a link to its page of the team.
 */
export function SquadSection({
  squad,
  atlas,
  team,
  now,
  form,
}: {
  squad: Squad;
  atlas: Atlas;
  team: string;
  now: number;
  form: (player: string) => Form | undefined;
}) {
  const view = squadView(squad, isoDay(now));
  // Who came, stayed on and left lately, in one list, the latest first.
  const moves = [...view.announced, ...view.left].sort((a, b) => b.date.localeCompare(a.date));
  const person = (m: SquadMember) => (
    <SquadRow
      key={m.page}
      atlas={atlas}
      team={team}
      member={m}
      now={now}
      form={m.player ? form(m.player) : undefined}
    />
  );
  const move = (m: SquadMove) => (
    <SquadMoveRow key={m.id} move={m} atlas={atlas} team={team} now={now} />
  );
  return (
    <>
      <h2 className="bx-h2">
        Roster
        <a href={wikiPage(squad.page)} target="_blank" rel="noreferrer" className="bx-sq-src">
          Leaguepedia
          <ArrowUpRight size={14} aria-hidden />
        </a>
      </h2>
      <div className="bx-sq">
        {view.lineup.length ? (
          <Group label="Line-up" count={view.lineup.length}>
            {view.lineup.map(person)}
          </Group>
        ) : null}
        {view.bench.length ? (
          <Group label="Not in the line-up" count={view.bench.length}>
            {view.bench.map(person)}
          </Group>
        ) : null}
        {view.staff.length ? (
          <Group label="Staff" count={view.staff.length}>
            {view.staff.map(person)}
          </Group>
        ) : null}
        {moves.length ? (
          <Group label="Moves" count={moves.length}>
            {moves.map(move)}
          </Group>
        ) : null}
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
