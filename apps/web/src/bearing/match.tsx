import "./pages-match.css";
import {
  type Atlas,
  type GameResult,
  type Match,
  type PlayerLine,
  type Pool,
  type Provenance,
  type Stakes,
  type Tournament,
  type TreeRead,
  form,
  poolOf,
  readEvent,
  stakesOf,
  winnerOf,
} from "@bearing/domain";
import { type KeyboardEvent, type ReactNode, useId, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Clock3, Flag, Trophy, TrendingDown, TrendingUp } from "lucide-react";
import { CONFIRMED_WITHIN } from "@bearing/domain/freshness";
import {
  CHESS_LIVE_MODEL,
  RECENT,
  chessChance,
  liveRating,
  speedOf,
  teamChance,
} from "@bearing/domain/predict";
import { reader } from "../lib/backend";
import { useChessLive } from "../lib/live-rating";
import { type Rated, isPredicted } from "@bearing/domain/rating";
import { useHistory, useMeetings } from "../lib/meetings";
import { useRatingGroups, useRatingsOf } from "../lib/ratings";
import { AboutRatings } from "./about-ratings";
import { type Board, useBoard } from "./board";
import { ChessStage } from "./chess/stage";
import { Front, useRoom } from "./front";
import { Back, Go } from "./links";
import { Broadcasts } from "./streams";
import { CompareLink } from "./compare";
import { ShowAll } from "./stages";
import { lineupOf } from "./team";
import { CupPlaces, CupStandings, GameRow } from "./forms";
import {
  type Dot,
  type MatchView,
  type SideView,
  bestOf,
  memberOf,
  plainName,
  sideOf,
} from "./model";
import type { Times } from "./time";
import {
  Disc,
  Dots,
  EventMark,
  GameIcon,
  type FactIn,
  FollowStar,
  Meta,
  Ping,
  Problem,
  Role,
  Waiting,
  fact,
  positionOf,
} from "./ui";

/**
 * Where a fact comes from and when it was last checked, for every match and event: one quiet
 * line. It speaks up only when a match still open has not been confirmed for hours.
 */
export function Source({
  provenance,
  now,
  times,
  also,
  pending,
  grid,
}: {
  provenance: Provenance;
  now: number;
  times: Times;
  /** Further sources that added to what the first one gave, each led by its comma. */
  also?: ReactNode;
  /** Still to be played or being played: what is shown can go out of date. */
  pending?: boolean;
  /** The page shows facts from GRID, which then has to be credited as its terms ask (`Grid`). */
  grid?: boolean;
}) {
  if (provenance.source === "Bearing sample data") {
    return <p className="bx-src">Sample data</p>;
  }
  const link = provenance.note?.startsWith("http") ? provenance.note : undefined;
  // The time of checking is written at most every six hours when nothing else changed, so a
  // younger one says nothing; past `CONFIRMED_WITHIN` the source has not been read.
  const since = now - Date.parse(provenance.checkedAt);
  const hours = Math.floor(since / 3_600_000);
  const day = times.day(provenance.checkedAt, now);
  const line = (
    <p className="bx-src">
      {pending && since > CONFIRMED_WITHIN ? (
        <b>
          Not confirmed for {hours < 48 ? `${hours} hours` : `${Math.floor(hours / 24)} days`}.{" "}
        </b>
      ) : null}
      {link ? (
        <a href={link} target="_blank" rel="noreferrer">
          {provenance.source}
        </a>
      ) : (
        provenance.source
      )}
      {also}
      {/* Trackmania.io asks to be credited wherever its data is shown. */}
      {/nadeo|trackmania/i.test(provenance.source) ? (
        <>
          ,{" "}
          <a href="https://trackmania.io" target="_blank" rel="noreferrer">
            Powered by Trackmania.io
          </a>
        </>
      ) : null}
      , checked {day === "Today" ? "" : `${day === "Yesterday" ? "yesterday" : day} `}
      {times.clock(provenance.checkedAt)}
    </p>
  );
  if (!grid) return line;
  return (
    <>
      {line}
      <Grid />
    </>
  );
}

/**
 * The credit GRID's terms ask of every page that shows its data (sections 9.5 and 9.6 of the
 * terms of November 2026): the words "Official Riot Esports Data powered by GRID" with GRID's
 * logo, that neither Riot Games nor GRID endorses or sponsors Kiming, and the notice Riot's
 * legal policy asks of anything made with its games. Quiet, like the line above it, but
 * always whole. The logo is GRID's own file (grid.gg/brand/grid-logo.svg); GRID publishes no
 * other form of it yet.
 */
export function Grid() {
  return (
    <div className="bx-src bx-src-grid">
      <p>
        <a href="https://grid.gg" target="_blank" rel="noreferrer" className="bx-src-grid-mark">
          <img src="/grid-logo.svg" alt="GRID" width={28} height={18} />
        </a>
        Official Riot Esports Data powered by GRID
      </p>
      <p>Kiming and any product on it are not endorsed or sponsored by Riot Games or GRID.</p>
      <p>
        Kiming isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games
        or anyone officially involved in producing or managing Riot Games properties. Riot Games,
        and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
      </p>
    </div>
  );
}

/** Where a source named in a match's `also` can be found. */
const ALSO: Record<string, string> = {
  Wikipedia: "https://en.wikipedia.org",
  // start.gg's terms ask that its data is shown with its name and a link back.
  "start.gg": "https://www.start.gg",
  "ballchasing.com": "https://ballchasing.com",
  // Dota 2 games (`opendota.ts`): OpenDota publishes no terms beyond its API page; it is named
  // as the source all the same.
  OpenDota: "https://www.opendota.com",
};

/** A block of the page: the small line over it, and its panel. */
function Block({
  cap,
  aside,
  children,
  className,
  ...rest
}: {
  cap: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  /** For the panel. */
  className?: string;
  "data-all"?: string;
}) {
  return (
    <section>
      <div className="bx-cap">
        <span className="bx-mp-cap">{cap}</span>
        {aside ? <span>{aside}</span> : null}
      </div>
      <div className={className ? `bx-panel ${className}` : "bx-panel"} {...rest}>
        {children}
      </div>
    </section>
  );
}

/** "Classical 90+30": how long the players have, from the event's own record of it. */
export function timeControlOf(t: Tournament): string | undefined {
  const tc = t.timeControl;
  if (!tc) return undefined;
  const speed =
    tc.speed === "standard"
      ? "Classical"
      : tc.speed === "rapid"
        ? "Rapid"
        : tc.speed === "blitz"
          ? "Blitz"
          : "";
  // "40/5400+30:1800+30" is ninety minutes and thirty seconds a move, then thirty and thirty.
  const clock = (tc.clock ?? "")
    .split(":")
    .map((part) => {
      const m = /^(?:\d+\/)?(\d+)(?:\+(\d+))?$/.exec(part.trim());
      if (!m) return "";
      const base = Number(m[1]);
      const minutes = base >= 60 ? String(Math.round((base / 60) * 10) / 10) : `${base}s`;
      return m[2] ? `${minutes}+${m[2]}` : minutes;
    })
    .filter(Boolean)
    .join(", then ");
  const said = [speed, clock].filter(Boolean).join(" ");
  return said || tc.text || undefined;
}

/** A side's colour as a small dot, beside its name over a panel. */
function Mark({ side }: { side: SideView }) {
  return <i className="bx-mp-dot" style={{ background: side.color }} aria-hidden />;
}

/** The games in the order they are played, so that the list tells the series as it went. */
function ordered(games: GameResult[]) {
  return games.map((game, index) => ({ game, index }));
}

/** Before the start: how each side has done lately. */
function Form({ view, board }: { view: MatchView; board: Board }) {
  const known = view.sides.filter((s): s is SideView & { id: string } => !!s.id);
  if (!known.length) return null;
  return (
    <Block cap="Form" aside="last five">
      {known.map((side) => (
        <FormRow key={side.id} side={side} board={board} />
      ))}
    </Block>
  );
}

/** The page of a side: a team's, or a player's for those who play alone. */
function target(board: Board, id: string) {
  return { kind: board.atlas.competitor(id)?.kind ?? "discipline", id } as const;
}

/**
 * One side's last five, the latest at the right. For a team the count reaches back past the
 * weeks Bearing keeps as matches, to its earlier series, where those have been looked up.
 */
function FormRow({ side, board }: { side: SideView & { id: string }; board: Board }) {
  const past = useHistory(side.id);
  const own = form(board.atlas, side.id);
  // Results kept to watch later are left out, and said to be there.
  const hidden = board.atlas
    .matchesFor(side.id)
    .filter((m) => m.status === "finished")
    .slice(-5)
    .filter((m) => m.veiled).length;
  // The history has the same series the store has, and the ones before them.
  const earlier = past
    .filter((p) => !board.atlas.match(p.id) && p.won !== undefined)
    .slice(0, Math.max(0, 5 - own.length))
    .map((p): "W" | "L" => (p.won ? "W" : "L"));
  const results = [...own, ...earlier].reverse();
  const dots: Dot[] = results.map((r) =>
    r === "W"
      ? { k: "won", side: 0, label: "Won" }
      : r === "D"
        ? { k: "shared", label: "Draw" }
        : { k: "open" },
  );
  return (
    <Go to={target(board, side.id)} className="bx-mp-li">
      <Disc side={side} size={30} />
      <span className="bx-mp-t">
        <b>{side.name}</b>
        <small>
          {[
            results.length > 1
              ? `Won ${results.filter((r) => r === "W").length} of the last ${results.length}`
              : results.length
                ? `${results[0] === "W" ? "Won" : results[0] === "D" ? "Drew" : "Lost"} the one match on record`
                : hidden
                  ? ""
                  : "No results on record",
            hidden ? `${hidden} hidden` : "",
          ]
            .filter(Boolean)
            .join(", ")}
        </small>
      </span>
      <Dots dots={dots} sides={[side, { ...side, color: "var(--surface)" }]} size={11} fix />
    </Go>
  );
}

/** One who played for a team: who, the position they played, and in how many games. */
export interface Fielded {
  /** Empty where the source names a player Kiming does not know. */
  id?: string;
  handle: string;
  role?: string;
  /** Games with a line of theirs; none where the line-up comes from the roster. */
  games: number;
  /** On the roster behind those who play. */
  bench?: boolean;
  lines: PlayerLine[];
}

/** How many play for a team at once, in the games where that is fixed. */
const SQUAD: Record<string, number> = {
  lol: 5,
  cs2: 5,
  valorant: 5,
  dota2: 5,
  "rocket-league": 3,
};
const LANES = ["top", "jungle", "mid", "bot", "support"];
const STAFF = /coach|manager|analyst/i;

/**
 * Who played for a team in some matches, from the games' player lines where the source has
 * them. Still to come or under way, today's roster is who is expected, those behind the first
 * five marked. Over and without lines, nobody is named: the store keeps only who is in a team
 * now, not who has left it, so today's roster may not be who played, and a wrong line-up is
 * worse than none. Only days after the end is today's roster still taken, where a full side
 * of it was in the team by then.
 */
export function fielded(
  atlas: Atlas,
  matches: Match[],
  teamId: string,
  since: string,
  over: boolean,
  now: number,
): Fielded[] | undefined {
  const byKey = new Map<string, Fielded>();
  for (const m of matches) {
    const side = m.sides.findIndex((s) => s.competitorId === teamId);
    if (side < 0) continue;
    for (const g of m.games)
      for (const line of g.lines ?? []) {
        if (line.side !== side) continue;
        const key = line.playerId || `@${(line.handle ?? "").toLowerCase()}`;
        if (key === "@") continue;
        const had = byKey.get(key);
        if (had) {
          had.games += 1;
          had.lines.push(line);
          had.role ??= line.role;
          continue;
        }
        byKey.set(key, {
          id: line.playerId || undefined,
          handle:
            (line.playerId ? atlas.player(line.playerId)?.handle : undefined) ?? line.handle ?? "",
          role: line.role,
          games: 1,
          lines: [line],
        });
      }
  }
  if (byKey.size) {
    const stints = atlas.stints(teamId);
    const people = [...byKey.values()];
    for (const p of people) p.role ??= stints.find((s) => s.playerId === p.id)?.role;
    const lane = (p: Fielded) => {
      const at = LANES.indexOf(positionOf(p.role) ?? "");
      return at < 0 ? LANES.length : at;
    };
    return people.sort(
      (x, y) => lane(x) - lane(y) || y.games - x.games || x.handle.localeCompare(y.handle),
    );
  }
  const { playing, bench } = lineupOf(
    atlas.roster(teamId).filter((r) => !STAFF.test(r.stint.role)),
    atlas.matchesFor(teamId),
  );
  const waiting = new Set(bench);
  const people = [...playing, ...bench];
  const of = (r: (typeof people)[number]): Fielded => ({
    id: r.player.id,
    handle: r.player.handle,
    role: r.stint.role,
    games: 0,
    bench: waiting.has(r) || undefined,
    lines: [],
  });
  if (!over) return people.map(of);
  if (now - Date.parse(since) > 3 * 86_400_000) return undefined;
  const day = since.slice(0, 10);
  const there = people.filter((r) => !r.stint.from || r.stint.from.slice(0, 10) <= day);
  const need = SQUAD[atlas.team(teamId)?.discipline ?? ""];
  return need && there.length >= need ? there.map(of) : undefined;
}

/** A player's lines summed: kills and the rest, and the averages where the source rates. */
function totalsOf(lines: PlayerLine[]) {
  if (!lines.length) return undefined;
  const sum = (f: (l: PlayerLine) => number | undefined) =>
    lines.reduce((s, l) => s + (f(l) ?? 0), 0);
  const mean = (f: (l: PlayerLine) => number | undefined) => {
    const known = lines.filter((l) => f(l) !== undefined);
    return known.length ? known.reduce((s, l) => s + f(l)!, 0) / known.length : undefined;
  };
  return {
    kills: sum((l) => l.kills),
    deaths: sum((l) => l.deaths),
    assists: sum((l) => l.assists),
    rating: mean((l) => l.rating),
    goals: lines.some((l) => l.goals !== undefined) ? sum((l) => l.goals) : undefined,
    saves: sum((l) => l.saves),
    score: mean((l) => l.score),
  };
}

/** A player named by a source without a page of their own, drawn in their team's colour. */
function stranger(handle: string, team: SideView): SideView {
  return {
    id: null,
    name: handle,
    label: handle,
    short: handle.slice(0, 2).toUpperCase(),
    color: team.color,
    ink: team.ink,
    plural: false,
  };
}

/**
 * Who plays for each side, face to face: position against position, each player with their
 * line across the series. Those who played it once it has been played, those expected while it
 * is still to come; a side whose players then are not known is left empty rather than guessed.
 */
function Lineups({ view, board }: { view: MatchView; board: Board }) {
  const { atlas } = board;
  const { match } = view;
  if (view.discipline.competitor !== "team" || view.sides.length !== 2) return null;
  // League and Dota 2 count assists as much as kills: their lines read kills, deaths, assists.
  const lol = view.discipline.id === "lol" || view.discipline.id === "dota2";
  const rocket = view.discipline.id === "rocket-league";
  const played = match.games.filter((g) => g.lines?.length).length;
  const teams = view.sides.map((side) =>
    side.id
      ? (fielded(
          atlas,
          [match],
          side.id,
          match.scheduledAt,
          match.status === "finished",
          board.now,
        ) ?? [])
      : [],
  );
  const rows = Math.max(...teams.map((t) => t.length));
  if (!rows) return null;
  const lanes = teams.every((t) => t.every((p) => positionOf(p.role)));
  const said = (p: Fielded): FactIn[] => {
    const t = totalsOf(p.lines);
    // The line first, as figures; the one figure that sums it up (a score, a rating) brighter.
    const line: FactIn[] = !t
      ? []
      : rocket && t.goals !== undefined
        ? [
            fact.num(`${t.goals}–${t.assists}–${t.saves}`),
            t.score === undefined ? null : { k: "lead", v: String(Math.round(t.score)) },
          ]
        : lol
          ? [fact.num(`${t.kills}–${t.deaths}–${t.assists}`)]
          : [
              fact.num(`${t.kills}–${t.deaths}`),
              t.rating === undefined ? null : { k: "lead", v: t.rating.toFixed(2) },
            ];
    return [
      // A role that is a lane is drawn between the two; any other is said.
      lanes ? "" : p.role,
      ...line,
      p.bench ? fact.tag("Sub") : "",
      // Someone who played only part of the series says how much of it.
      played > 1 && p.games && p.games < played ? `${p.games} of ${played}` : "",
    ];
  };
  const half = (side: SideView, p: Fielded | undefined, s: number) => {
    if (!p) return <span />;
    const body = (
      <>
        <Disc
          side={p.id ? memberOf(atlas, p.id, side.id ?? undefined) : stranger(p.handle, side)}
          size={32}
        />
        <span className="bx-mp-t">
          <b>{p.handle}</b>
          <small>{said(p).some(Boolean) ? <Meta facts={said(p)} /> : " "}</small>
        </span>
      </>
    );
    return p.id ? (
      <Go to={{ kind: "player", id: p.id }} className="bx-mp-luh" data-side={s}>
        {body}
      </Go>
    ) : (
      <span className="bx-mp-luh" data-side={s}>
        {body}
      </span>
    );
  };
  const any = teams.some((t) => t.some((p) => p.lines.length));
  return (
    <Block
      cap="Line-ups"
      aside={
        any ? (
          <Meta
            facts={
              lol ? ["K–D–A"] : [rocket ? "G–A–SV" : "K–D", fact.lead(rocket ? "Score" : "Rating")]
            }
          />
        ) : undefined
      }
    >
      <div className="bx-mp-lur bx-mp-luhead">
        {view.sides.map((side, s) => (
          <span key={s} className="bx-mp-lus" data-side={s}>
            <Mark side={side} />
            {/* The side's own page, and following it, said beside its name where it is clear
                whose it is. */}
            {side.id ? (
              <>
                <Go to={{ kind: "team", id: side.id }} className="bx-mp-side">
                  {side.name}
                </Go>
                <FollowStar follow={{ kind: "team", id: side.id }} name={side.name} />
              </>
            ) : (
              side.name
            )}
          </span>
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => {
        const [a, b] = [teams[0]?.[row], teams[1]?.[row]];
        return (
          <div key={row} className="bx-mp-lur">
            {half(view.sides[0]!, a, 0)}
            {lanes ? <Role role={a?.role ?? b?.role} bare /> : <span />}
            {half(view.sides[1]!, b, 1)}
          </div>
        );
      })}
    </Block>
  );
}

/** The maps' veto before a series: who banned and who picked what, and the map left over. */
function Veto({ view }: { view: MatchView }) {
  const veto = view.match.veto;
  if (!veto?.length) return null;
  return (
    <div className="bx-mp-veto" aria-label="Map veto">
      {veto.map((v, i) => {
        const side = v.side === undefined ? undefined : view.sides[v.side];
        return (
          <span key={i} data-k={v.action}>
            {side && v.action === "pick" ? (
              <i className="bx-mp-dot" style={{ background: side.color }} aria-hidden />
            ) : null}
            <small>{v.action === "decider" ? "Left" : `${side?.label ?? ""} ${v.action}`}</small>
            <b>{v.label}</b>
          </span>
        );
      })}
    </div>
  );
}

/** A Counter-Strike or Valorant map as each player played it, where the source has their lines. */
function MapLines({ game, view }: { game: GameResult; view: MatchView }) {
  const lines = game.lines ?? [];
  if (!lines.length) return null;
  // Valorant's lines (GRID's) have the agent played and the assists, not damage or a rating.
  const agents = view.discipline.id === "valorant";
  return (
    <div className="bx-mp-ml">
      {view.sides.slice(0, 2).map((side, s) => (
        <div key={s}>
          <div className="bx-mp-mlr bx-mp-mlh">
            <span>
              <i className="bx-mp-dot" style={{ background: side.color }} aria-hidden />
              {side.label}
            </span>
            <span>{agents ? "K–D–A" : "K–D"}</span>
            <span>{agents ? "" : "ADR"}</span>
            <span>{agents ? "Agent" : "Rating"}</span>
          </div>
          {lines
            .filter((l) => l.side === s)
            .sort((x, y) => (y.rating ?? 0) - (x.rating ?? 0) || y.kills - x.kills)
            .map((l, i) => {
              const who = l.handle ?? "";
              return (
                <div key={i} className="bx-mp-mlr">
                  {l.playerId ? (
                    <Go to={{ kind: "player", id: l.playerId }} className="bx-mp-sbn">
                      {who}
                    </Go>
                  ) : (
                    <span className="bx-mp-sbn">{who}</span>
                  )}
                  <span>
                    {l.kills}–{l.deaths}
                    {agents ? `–${l.assists}` : ""}
                  </span>
                  <span>{agents ? "" : l.adr === undefined ? "–" : Math.round(l.adr)}</span>
                  <span>
                    {agents
                      ? (l.champion ?? "–")
                      : l.rating === undefined
                        ? "–"
                        : l.rating.toFixed(2)}
                  </span>
                </div>
              );
            })}
        </div>
      ))}
    </div>
  );
}

/**
 * The games or maps of a series. Where each has much to show (a League game's lanes, a Rocket
 * League board) they are tabs: each tab says who won it and by how much, so the row of them
 * tells the series at a glance, and the one picked opens below. Otherwise a short list.
 */
function Series({ view }: { view: MatchView }) {
  const id = useId();
  const [pick, setPick] = useState<number>();
  const { match, sides } = view;
  const unit = view.discipline.unit.many;
  const cap = unit.charAt(0).toUpperCase() + unit.slice(1);
  const aside = match.bestOf > 1 ? bestOf(match.bestOf) : undefined;
  const all = match.games.map((game, index) => ({ game, index }));
  const played = all.filter((x) => x.game.status !== "scheduled");
  const rich = match.games.some((g) => g.lines?.length || g.draft || g.events?.length);
  // Only who won each game is known: the series in one row, each game its winner.
  const bare = played.every(
    ({ game: g }) =>
      !g.scores && !g.rounds && !g.lines && !g.events && !g.chess && !g.cup && !g.moves,
  );
  if (bare && played.length > 1 && played.length <= 7)
    return (
      <Block cap={cap} aside={aside}>
        <div className="bx-mp-tabs" data-static="">
          {played.map(({ game: g, index }) => {
            const won = typeof g.winner === "number" ? sides[g.winner] : undefined;
            return (
              <span key={index} data-live={g.status === "live" ? "" : undefined}>
                <span>{g.label}</span>
                <b>
                  {g.status === "live" ? (
                    <Ping />
                  ) : won ? (
                    <i className="bx-mp-dot" style={{ background: won.color }} aria-hidden />
                  ) : null}
                  <span>
                    {g.status === "live"
                      ? "Now"
                      : played.length > 4
                        ? won?.short || won?.label || "–"
                        : (won?.label ?? "–")}
                  </span>
                </b>
              </span>
            );
          })}
        </div>
        <Veto view={view} />
      </Block>
    );
  if (!rich || played.length < 2)
    return (
      <Block cap={cap} aside={aside}>
        {ordered(match.games).map(({ game, index }) => (
          <GameRow key={index} game={game} index={index} view={view} />
        ))}
        <Veto view={view} />
      </Block>
    );
  // Once the series is over, games it did not need are not games.
  const shown = match.status === "finished" ? played : all;
  const live = played.find((x) => x.game.status === "live");
  const at =
    pick !== undefined && match.games[pick]?.status !== "scheduled"
      ? pick
      : (live ?? played.at(-1)!).index;
  const game = match.games[at]!;
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const order = played.map((x) => x.index);
    const next = order[(order.indexOf(at) + step + order.length) % order.length];
    if (next === undefined) return;
    e.preventDefault();
    setPick(next);
    document.getElementById(`${id}t${next}`)?.focus();
  };
  return (
    <Block cap={cap} aside={aside}>
      <div className="bx-mp-tabs" role="tablist" aria-label={cap} onKeyDown={move}>
        {shown.map(({ game: g, index }) => {
          const won = typeof g.winner === "number" ? sides[g.winner] : undefined;
          const open = g.status === "scheduled";
          return (
            <button
              key={index}
              id={`${id}t${index}`}
              type="button"
              role="tab"
              aria-selected={index === at}
              aria-controls={`${id}p`}
              tabIndex={index === at ? 0 : -1}
              disabled={open}
              data-live={g.status === "live" ? "" : undefined}
              onClick={() => setPick(index)}
            >
              <span>{g.label}</span>
              <b>
                {g.status === "live" ? (
                  <Ping />
                ) : won ? (
                  <i className="bx-mp-dot" style={{ background: won.color }} aria-hidden />
                ) : null}
                {/* Five or more tabs leave a winner's short code room, not its name. */}
                <span>
                  {open
                    ? "–"
                    : g.scores
                      ? g.scores.join("–")
                      : shown.length > 4
                        ? won?.short || won?.label || ""
                        : (won?.label ?? "")}
                </span>
              </b>
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${id}p`} aria-labelledby={`${id}t${at}`} className="bx-mp-tp">
        <GameRow game={game} index={at} view={view} />
        {view.discipline.id === "cs2" || view.discipline.id === "valorant" ? (
          <MapLines game={game} view={view} />
        ) : null}
        {/* The game's recording goes here, once a source gives one (`streams.tsx`). */}
      </div>
      <Veto view={view} />
    </Block>
  );
}
/**
 * How the two sides have done against each other before: the count of who won, and their
 * latest meetings. For teams it reaches back years; for players, as far as Bearing's own
 * matches do.
 */
function Meetings({ view, board }: { view: MatchView; board: Board }) {
  const [a, b] = view.sides;
  const list = useMeetings(board.atlas, a?.id ?? null, b?.id ?? null, view.match.id);
  if (view.sides.length !== 2 || !a || !b || !list.length) return null;
  const wins = [0, 1].map((i) => list.filter((m) => m.winner === i).length) as [number, number];
  const draws = list.length - wins[0] - wins[1];
  const year = String(new Date(board.now).getFullYear());
  const when = (at: string) =>
    at.startsWith(year) ? board.times.date(at) : `${board.times.date(at)} ${at.slice(0, 4)}`;
  const since = list.at(-1)!.at.slice(0, 4);
  // Two sides drawn in the same ink are told apart by the second one stepping back.
  const second = b.color === a.color || b.color.includes("--surface") ? "var(--ink3)" : b.color;
  return (
    <Block
      cap="Head to head"
      aside={`${list.length} ${list.length === 1 ? "meeting" : "meetings"}${
        since === year ? "" : ` since ${since}`
      }`}
    >
      <div className="bx-mp-h2h">
        <b>{wins[0]}</b>
        <span aria-hidden>
          <i style={{ flexGrow: wins[0], background: a.color }} />
          <i style={{ flexGrow: draws, background: "var(--sunk)" }} />
          <i style={{ flexGrow: wins[1], background: second }} />
        </span>
        <b>{wins[1]}</b>
      </div>
      {list.slice(0, 6).map((m) => {
        const w = m.winner === 1 ? 1 : 0;
        const [first, other] = w === 1 ? [b, a] : [a, b];
        const body = (
          <>
            {m.winner === undefined ? (
              <span className="bx-mp-even" aria-hidden>
                ½
              </span>
            ) : (
              <Disc side={first} size={30} />
            )}
            <span className="bx-mp-t">
              <b>
                {first.name} {m.score[w]}–{m.score[1 - w]} {other.name}
              </b>
              {/* When, then where: the day stays whole and the event's long name gives way. */}
              <small>
                <Meta facts={[when(m.at), m.event || "Meeting"]} />
              </small>
            </span>
          </>
        );
        return m.matchId ? (
          <Link
            key={m.at}
            to="/match/$matchId"
            params={{ matchId: m.matchId }}
            className="bx-mp-li"
          >
            {body}
          </Link>
        ) : (
          <div key={m.at} className="bx-mp-li">
            {body}
          </div>
        );
      })}
    </Block>
  );
}

/**
 * Before the start: each side's chance to win, from Kiming's own ratings (RATINGS.md §5), for
 * every match of two rated teams of a game whose chances have passed their backtest
 * (`isPredicted`). Where Kiming knows a team only from a few matches the chance is marked rough; where it knows too little, it says so rather than guess. A team Kiming has
 * never rated stands where the teams of the event's tier stand, as unsure as a newcomer is.
 */
function Chance({ view, board }: { view: MatchView; board: Board }) {
  const [a, b] = view.sides;
  const ids = useMemo(() => (a?.id && b?.id ? [a.id, b.id] : []), [a?.id, b?.id]);
  const { ratings, loading } = useRatingsOf(ids);
  const groups = useRatingGroups(view.discipline.id);
  if (view.sides.length !== 2 || !a?.id || !b?.id || !isPredicted(view.discipline.id) || loading)
    return null;
  const tier = `tier:${view.tournament.tier.toLowerCase()}`;
  // The same working out as the chance kept for scoring when the match begins (`convex/forecasts.ts`).
  const chance = teamChance(
    ratings.get(a.id),
    ratings.get(b.id),
    [a.id, b.id],
    view.discipline.id as Rated["game"],
    groups?.find((g) => g.key === tier)?.rating,
    view.match.bestOf,
    board.now,
  );
  const f = chance?.forecast;
  const [ra, rb] = chance?.sides ?? [];
  if (!f?.shown)
    return (
      <Block cap={<ChanceCap />}>
        <p className="bx-mp-odds-none">Too little known yet</p>
      </Block>
    );
  // Rough: say of which side Kiming has seen little, or which has been away for long.
  const away = (r: Rated) => board.now - r.lastPlayed > RECENT;
  const unsure = ra!.deviation >= rb!.deviation ? a : b;
  const why = !f.firm
    ? away(ra!) || away(rb!)
      ? `${(away(ra!) ? a : b).name} has not played for half a year`
      : `Few matches of ${unsure.name} known`
    : undefined;
  return (
    <Block cap={<ChanceCap rough={!f.firm} />}>
      <Odds a={a} b={b} win={f.win} draw={f.draw} />
      {why ? <p className="bx-mp-odds-why">{why}</p> : null}
    </Block>
  );
}

function ChanceCap({ rough, chess }: { rough?: boolean; chess?: boolean }) {
  return (
    <>
      {chess ? "Chances" : "Chance to win"}
      {rough ? <span className="bx-mp-rough">Rough</span> : null}
      <AboutRatings topic={chess ? "chess" : "teams"} />
    </>
  );
}

/**
 * The chances of a game of chess, from the players' Kiming live ratings (RATINGS-V2.md §8.2:
 * they forecast better than FIDE's lists): White's edge, and a draw that grows with the players'
 * level and shrinks with a faster clock. The FIDE rating the event gives a player is their list,
 * as in the chance kept for scoring (`convex/forecasts.ts`). Where it is not yet known who has
 * White, either way round is as likely.
 */
function ChessChance({ view, board }: { view: MatchView; board: Board }) {
  const [a, b] = view.sides;
  const { states, loading } = useChessLive([a?.id, b?.id]);
  const pa = a?.id ? board.atlas.player(a.id) : undefined;
  const pb = b?.id ? board.atlas.player(b.id) : undefined;
  const fa = pa?.rating?.system === "FIDE" ? pa.rating.value : undefined;
  const fb = pb?.rating?.system === "FIDE" ? pb.rating.value : undefined;
  // As the store keeps a chance: only with both FIDE ratings (the sample's are lists of its own).
  if (!a || !b || loading || (reader && (!fa || !fb))) return null;
  const t = view.tournament;
  const speed = speedOf(t.name, t.timeControl?.speed);
  const la = liveRating(states.get(a.id ?? "") ?? {}, speed, fa);
  const lb = liveRating(states.get(b.id ?? "") ?? {}, speed, fb);
  if (la === undefined || lb === undefined) return null;
  const odds = chessChance(la, lb, speed, view.match.games[0]?.firstSide, CHESS_LIVE_MODEL);
  return (
    <Block cap={<ChanceCap chess />}>
      <Odds a={a} b={b} win={odds.win} draw={odds.draw} />
    </Block>
  );
}

/**
 * Two sides' chances as one bar: each side's share in its colour, a draw between them in grey,
 * each side's figure at its end and the draw's under the middle.
 */
function Odds({ a, b, win, draw }: { a: SideView; b: SideView; win: number; draw: number }) {
  // Whole percentages that add up to a hundred.
  const first = Math.round(win * 100);
  const drawn = Math.round(draw * 100);
  const last = 100 - first - drawn;
  // Two sides drawn in the same ink are told apart by the second one stepping back.
  const second = b.color === a.color || b.color.includes("--surface") ? "var(--ink3)" : b.color;
  return (
    <div className="bx-mp-h2h bx-mp-odds">
      <b aria-label={`${a.name} ${first}%`}>
        <Disc side={a} size={26} />
        {first}%
      </b>
      <span aria-hidden>
        <i style={{ flexGrow: first, background: a.color }} />
        {drawn ? <i style={{ flexGrow: drawn }} className="bx-mp-odds-drawn" /> : null}
        <i style={{ flexGrow: last, background: second }} />
      </span>
      <b aria-label={`${b.name} ${last}%`}>
        {last}%
        <Disc side={b} size={26} />
      </b>
      {drawn ? <small className="bx-mp-odds-draw">Draw {drawn}%</small> : null}
    </div>
  );
}

/**
 * Another match of the event, small: its round over it, each side with its score. The match
 * of the page stands out and leads nowhere; the others lead to their own pages.
 */
function Mini({
  m,
  board,
  here = false,
  caption,
}: {
  m: Match;
  board: Board;
  here?: boolean;
  caption?: string;
}) {
  const view = board.view(m);
  const w = m.status === "finished" && !view.veiled ? winnerOf(m) : undefined;
  const scored = view.headline.length === 2 && !view.veiled && m.status !== "scheduled";
  const body = (
    <>
      {caption ? <small>{caption}</small> : null}
      <span className="bx-mp-mini-in" data-live={m.status === "live" ? "" : undefined}>
        {view.sides.slice(0, 2).map((side, i) => (
          <span key={i} data-lost={typeof w === "number" && w !== i ? "" : undefined}>
            <Disc side={side} size={18} />
            <b>{side.label}</b>
            <em>{scored ? view.headline[i] : ""}</em>
          </span>
        ))}
      </span>
    </>
  );
  return here ? (
    <div className="bx-mp-mini" data-here="">
      {body}
    </div>
  ) : (
    <Link to="/match/$matchId" params={{ matchId: m.id }} className="bx-mp-mini">
      {body}
    </Link>
  );
}

/** What became of one side, or becomes of whoever it will be: a sign, the words, the side. */
function Outcome({
  up,
  words,
  side,
  to,
}: {
  up?: boolean;
  words: string;
  side?: SideView;
  /** The match it leads to. */
  to?: Match;
}) {
  const body = (
    <>
      <span className="bx-mp-oc-ic" data-k={up ? "up" : undefined}>
        {up ? <TrendingUp size={14} aria-hidden /> : <TrendingDown size={14} aria-hidden />}
      </span>
      <b>{words}</b>
      {side ? <Disc side={side} size={20} /> : <span />}
    </>
  );
  return to ? (
    <Link to="/match/$matchId" params={{ matchId: to.id }} className="bx-mp-oc">
      {body}
    </Link>
  ) : (
    <div className="bx-mp-oc">{body}</div>
  );
}

/**
 * The bracket around the match: the matches its sides came from, the match, and the one its
 * winner goes to, with what becomes of the loser under it.
 */
function TreeBit({
  tree,
  view,
  board,
  stakes,
}: {
  tree: TreeRead;
  view: MatchView;
  board: Board;
  stakes: Stakes;
}) {
  const { atlas } = board;
  const { match } = view;
  const ids = match.sides.map((s) => s.competitorId);
  const has = (m: Match, id: string | null) => !!id && m.sides.some((s) => s.competitorId === id);
  const feeders = Object.entries(tree.links)
    .filter(([, l]) => l.winner === match.id || l.loser === match.id)
    .map(([id]) => atlas.match(id))
    .filter((m): m is Match => !!m)
    .sort(
      (x, y) =>
        ids.findIndex((id) => has(x, id)) - ids.findIndex((id) => has(y, id)) ||
        x.scheduledAt.localeCompare(y.scheduledAt),
    )
    .slice(0, 2);
  const link = tree.links[match.id];
  const next = link?.winner ? atlas.match(link.winner) : undefined;
  const drop = link?.loser ? atlas.match(link.loser) : undefined;
  const w = match.status === "finished" && !view.veiled ? winnerOf(match) : undefined;
  const won = typeof w === "number" ? view.sides[w] : undefined;
  const lost = typeof w === "number" ? view.sides[1 - w] : undefined;
  const round = (m: Match) => atlas.roundOf(m)?.name;
  const title = !next && stakes.win === "Wins the event";
  return (
    <div className="bx-mp-tree" data-n={feeders.length ? 3 : 2}>
      {feeders.length ? (
        <>
          <div className="bx-mp-tree-col" data-n={feeders.length}>
            {feeders.map((m) => (
              <Mini key={m.id} m={m} board={board} caption={round(m)} />
            ))}
          </div>
          <i className="bx-mp-join" data-n={feeders.length} aria-hidden />
        </>
      ) : null}
      <div className="bx-mp-tree-col">
        <Mini m={match} board={board} here caption={round(match) ?? view.where} />
      </div>
      <i className="bx-mp-join" aria-hidden />
      <div className="bx-mp-tree-col">
        {next ? (
          <Mini m={next} board={board} caption={round(next)} />
        ) : title ? (
          <div className="bx-mp-mini bx-mp-title" data-won={won ? "" : undefined}>
            <small>Title</small>
            <span className="bx-mp-mini-in">
              <span>
                {won ? <Disc side={won} size={18} /> : <Trophy size={16} aria-hidden />}
                <b>{won ? won.label : "Champion"}</b>
              </span>
            </span>
          </div>
        ) : stakes.win ? (
          <Outcome up words={stakes.win} side={won} />
        ) : null}
        {stakes.lose ? <Outcome words={stakes.lose} side={lost} to={drop} /> : null}
      </div>
    </div>
  );
}

/**
 * A round of a Swiss stage: the record both sides bring to the match, and what a win and a
 * defeat make of it, with who got which once it is played.
 */
function RecordBit({ pool, view, stakes }: { pool: Pool; view: MatchView; stakes: Stakes }) {
  const { match } = view;
  const column = pool.records?.columns.find((c) =>
    c.buckets.some((b) => b.matchIds.includes(match.id)),
  );
  const bucket = column?.buckets.find((b) => b.matchIds.includes(match.id));
  if (!column || !bucket || !stakes.win || !stakes.lose) return null;
  const w = match.status === "finished" && !view.veiled ? winnerOf(match) : undefined;
  const won = typeof w === "number" ? view.sides[w] : undefined;
  const lost = typeof w === "number" ? view.sides[1 - w] : undefined;
  return (
    <div className="bx-mp-rec">
      <span className="bx-mp-rec-at">
        <b>
          {bucket.wins}–{bucket.losses}
        </b>
        <small>Round {column.round}</small>
      </span>
      <span className="bx-mp-rec-to">
        <Outcome up words={stakes.win.replace(/^Moves to /, "")} side={won} />
        <Outcome words={stakes.lose.replace(/^Plays on at /, "")} side={lost} />
      </span>
    </div>
  );
}

/** A table the match is played for: the rows around its two sides, theirs marked. */
function TableBit({ pool, view, board }: { pool: Pool; view: MatchView; board: Board }) {
  const { atlas } = board;
  const rows = pool.table?.rows ?? [];
  const ids = new Set(view.match.sides.map((s) => s.competitorId));
  const at = rows.flatMap((r, i) => (ids.has(r.competitorId) ? [i] : []));
  if (!rows.length || !at.length) return null;
  // A table of eight or fewer is whole; a longer one shows the stretch the two sides are in.
  const [from, to] =
    rows.length <= 8
      ? [0, rows.length]
      : [Math.max(0, Math.min(...at) - 1), Math.min(rows.length, Math.max(...at) + 2)];
  const points = pool.table?.by === "points";
  return (
    <div className="bx-mp-tbl">
      {rows.slice(from, to).map((r) => {
        const kind = atlas.competitor(r.competitorId)?.kind ?? "team";
        return (
          <Go
            key={r.competitorId}
            to={{ kind, id: r.competitorId }}
            className="bx-mp-tblr"
            data-k={ids.has(r.competitorId) ? "here" : undefined}
          >
            <span>{r.rank}</span>
            <Disc side={sideOf(atlas, r.competitorId)} size={20} />
            <b>{plainName(atlas, r.competitorId)}</b>
            <em>{points ? r.points : `${r.wins}–${r.losses}`}</em>
          </Go>
        );
      })}
    </div>
  );
}

/**
 * Where the match sits in its event, drawn: the event (its mark and name, a way to it opened at
 * this part), then the stretch of the bracket, the Swiss records or the table around the match.
 * What the stage cannot say is left out.
 */
function Road({ view, board }: { view: MatchView; board: Board }) {
  const { atlas, now, times } = board;
  const { match, tournament } = view;
  const event = useMemo(
    () => readEvent(atlas, match.tournamentId, now),
    [atlas, match.tournamentId, now],
  );
  const found = event ? poolOf(event, match.id) : undefined;
  const stakes = event ? stakesOf(event, match.id) : {};
  const pool = found?.pool;
  const tree = pool?.trees.find((t) =>
    [...t.upper, ...t.lower].some((r) => r.matchIds.includes(match.id)),
  );
  // The part, the group and the round, each said once; none that only repeats the event's name.
  const part = [
    ...new Set(
      [found?.step.name, pool?.name, view.where, atlas.roundOf(match)?.name].filter(
        (x): x is string => !!x && !/^(rounds?|matches)$/i.test(x) && x !== tournament.name,
      ),
    ),
  ].slice(0, 3);
  const clock = timeControlOf(tournament);
  let drawing: ReactNode = null;
  if (pool && tree && tree.third !== match.id && view.sides.length === 2)
    drawing = <TreeBit tree={tree} view={view} board={board} stakes={stakes} />;
  else if (pool?.records) drawing = <RecordBit pool={pool} view={view} stakes={stakes} />;
  else if (pool?.table) drawing = <TableBit pool={pool} view={view} board={board} />;
  if (!drawing && (stakes.win || stakes.lose)) {
    const w = match.status === "finished" && !view.veiled ? winnerOf(match) : undefined;
    drawing = (
      <div className="bx-mp-rec-to">
        {stakes.win ? (
          <Outcome up words={stakes.win} side={typeof w === "number" ? view.sides[w] : undefined} />
        ) : null}
        {stakes.lose ? (
          <Outcome
            words={stakes.lose}
            side={typeof w === "number" ? view.sides[1 - w] : undefined}
          />
        ) : null}
      </div>
    );
  }
  // A field (a Trackmania cup round) goes on to its next round, where that is known.
  const ahead = !drawing && match.next?.winner ? atlas.match(match.next.winner) : undefined;
  return (
    <Block cap={drawing && pool?.kind ? pool.kind : "Event"}>
      <Link
        to="/tournament/$tournamentId"
        params={{ tournamentId: tournament.id }}
        hash={match.stageId}
        className="bx-mp-li bx-mp-ev"
      >
        {tournament.image ? (
          <EventMark image={tournament.image} size={36} game={tournament.discipline} />
        ) : (
          <span className="bx-mp-ic">
            <GameIcon game={tournament.discipline} size={16} />
          </span>
        )}
        <span className="bx-mp-t">
          <b>{tournament.name}</b>
          <small>
            <Meta
              facts={part.length ? [fact.lead(part[0]), ...part.slice(1)] : [view.discipline.name]}
            />
          </small>
        </span>
        <ChevronRight size={18} className="bx-mp-go" aria-hidden />
      </Link>
      {/* The two sides side by side: every meeting, their form, their players. */}
      {!view.solo && view.sides[0]?.id && view.sides[1]?.id ? (
        <CompareLink a={view.sides[0].id} b={view.sides[1].id} className="bx-btn bx-mp-cmp" />
      ) : null}
      {clock ? (
        <p className="bx-mp-facts">
          <span title={tournament.timeControl?.text}>
            <Clock3 size={14} aria-hidden />
            {clock}
          </span>
        </p>
      ) : null}
      {drawing ? <div className="bx-mp-road">{drawing}</div> : null}
      {ahead ? (
        <Link to="/match/$matchId" params={{ matchId: ahead.id }} className="bx-mp-li">
          <span className="bx-mp-ic">
            <Flag size={16} aria-hidden />
          </span>
          <span className="bx-mp-t">
            <b>{atlas.roundOf(ahead)?.name ?? "Next"}</b>
            <small>
              {times.day(ahead.scheduledAt, now)}, {times.clock(ahead.scheduledAt)}
            </small>
          </span>
          <ChevronRight size={18} className="bx-mp-go" aria-hidden />
        </Link>
      ) : null}
    </Block>
  );
}

/** How many of a field are shown before the rest is asked for. */
const FIELD = 10;

/** A field of drivers in their order: the first ten, and the rest at a press. */
function Field({ view }: { view: MatchView }) {
  const [all, setAll] = useState(false);
  const long = view.standings.length > FIELD + 4;
  return (
    <Block cap="Standings" className="bx-mp-field" data-all={all || !long ? "" : undefined}>
      <CupStandings view={view} />
      {long ? (
        <ShowAll
          open={all}
          onChange={setAll}
          count={view.standings.length}
          what={view.discipline.competitor === "team" ? "teams" : "players"}
        />
      ) : null}
    </Block>
  );
}

export function MatchPage({ matchId }: { matchId: string }) {
  const board = useBoard(undefined, { match: matchId, official: true });
  const room = useRoom();
  const { atlas, now, times } = board;
  const match = atlas.match(matchId);
  const back = <Back parent={match ? { kind: "tournament", id: match.tournamentId } : undefined} />;
  // A match whose event has not arrived (or is gone from the store) cannot be told.
  if (!match || !atlas.tournament(match.tournamentId)) {
    // A match from before the weeks a list reaches back arrives a moment after the page.
    if (board.loading) return <Waiting inner at="match" />;
    return (
      <>
        {back}
        <Problem title="This match could not be found.">
          It may have been removed, or the link is wrong.
        </Problem>
      </>
    );
  }
  const view = board.view(match);
  const scheduled = match.status === "scheduled";
  // A match the store lost track of was begun, as far as anyone said (`lapse`).
  const started = !!match.lapsed || match.games.some((g) => g.status !== "scheduled");
  // Only who won each game is known, of none of them what happened in it.
  const bare =
    !view.solo &&
    started &&
    match.status === "finished" &&
    !board.loading &&
    match.games.every(
      (g) => !g.rounds && !g.events && !g.scores && !g.chess && !g.cup && !g.lines && !g.moves,
    );
  // Chess has its board under the top card, across the page's whole width.
  const chess = view.discipline.id === "chess" && !view.solo && started && !bare;
  // Round by round for a driver the viewer follows, or failing that for whoever leads.
  const followed = view.sides.findIndex((s) => atlas.world.follows.some((f) => f.id === s.id));
  const featured = followed >= 0 ? followed : (view.standings[0]?.index ?? 0);

  // First how the match went and who plays it; then where it stands in its event, and how the
  // two have done before. Wide, the second part is the column beside.
  const left: ReactNode[] = [];
  if (view.solo && started) left.push(<Field key="standings" view={view} />);
  if (view.solo && started) {
    // Round by round only where the rounds are on record.
    if (match.games.some((g) => g.cup?.rounds?.length))
      left.push(
        <Block
          key="places"
          cap={followed >= 0 ? "The driver you follow" : "The leader, round by round"}
        >
          <CupPlaces view={view} index={featured} />
        </Block>,
      );
  }
  if (started && !chess && (!view.solo || match.games.length > 1))
    left.push(<Series key="games" view={view} />);
  left.push(<Lineups key="lineups" view={view} board={board} />);

  const road = <Road key="road" view={view} board={board} />;
  const around = [
    // Every broadcast, by language, and the recordings of the games once they exist.
    <Broadcasts key="watch" match={view.match} wrap={(c) => <Block cap="Watch">{c}</Block>} />,
    // Before a game of chess and while it is played; a team's match only before it begins.
    view.discipline.id === "chess" && !view.solo ? (
      scheduled || match.status === "live" ? (
        <ChessChance key="chance" view={view} board={board} />
      ) : null
    ) : scheduled ? (
      <Chance key="chance" view={view} board={board} />
    ) : null,
    <Meetings key="meetings" view={view} board={board} />,
    view.solo ? null : <Form key="form" view={view} board={board} />,
  ];
  // With nothing of its own on the left (a game of chess, under its board), the event leads it.
  const own = (started && !chess) || view.discipline.competitor === "team";
  // Before a team's match begins the left holds only its line-ups, often not out yet: the event
  // goes there too, so that neither column stands empty. Once it is over with only who won each
  // game known, the left holds that one row: how the two have done goes under it instead.
  const [one, two] = own
    ? scheduled
      ? [[...left, road], around]
      : bare
        ? [
            [...left, around[2], around[3]],
            [road, around[0]],
          ]
        : [left, [road, ...around]]
    : [
        [road, ...left, around[1]],
        [around[0], around[2]],
      ];

  return (
    <>
      {back}
      <Front view={view} board={board} size={room ? "stage" : "row"} page />
      {chess ? (
        <div className="bx-mp-chess">
          <ChessStage view={view} match={match} board={board} />
        </div>
      ) : null}
      <div className="bx-cols2 bx-mp-cols">
        <div>{one}</div>
        <div>{two}</div>
      </div>
      <Source
        provenance={view.tournament.provenance}
        now={now}
        times={times}
        pending={match.status !== "finished"}
        grid={board.grid}
        also={
          <>
            {view.discipline.id === "lol" ? (
              <>
                {match.games.some((g) => g.events) ? ", lolesports.com" : ""}
                {match.games.some((g) => g.draft) ? (
                  <>
                    ,{" "}
                    <a href="https://lol.fandom.com" target="_blank" rel="noreferrer">
                      Leaguepedia
                    </a>{" "}
                    (CC BY-SA 3.0)
                  </>
                ) : null}
              </>
            ) : null}
            {/* Sources that filled in part of this match, such as the maps of a Major. */}
            {match.also?.map((name) => (
              <span key={name}>
                ,{" "}
                {ALSO[name] ? (
                  <a href={ALSO[name]} target="_blank" rel="noreferrer">
                    {name}
                  </a>
                ) : (
                  name
                )}
              </span>
            ))}
          </>
        }
      />
    </>
  );
}
