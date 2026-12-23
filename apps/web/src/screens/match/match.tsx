import {
  type Atlas,
  type GameResult,
  type Match,
  type PlayerLine,
  type Pool,
  type Provenance,
  type Squad,
  type Stakes,
  type Tournament,
  type TreeRead,
  form,
  formatPoints,
  poolOf,
  readEvent,
  roundsOf,
  seriesScore,
  stakesOf,
  winnerOf,
} from "@bearing/domain";
import { speedOfWords } from "@bearing/domain/lichess";
import { type KeyboardEvent, type ReactNode, useId, useMemo } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { ChevronRight, Flag, Trophy, TrendingDown, TrendingUp } from "lucide-react";
import { scoreLine } from "~/view/live";
import { CONFIRMED_WITHIN } from "@bearing/domain/freshness";
import {
  CHESS_LIVE_MODEL,
  RECENT,
  chessChance,
  liveRating,
  speedOf,
  teamChance,
} from "@bearing/domain/predict";
import { reader } from "~/data/backend";
import { useAtlas } from "~/data/world/atlas";
import { useChessLive } from "~/data/live-rating";
import { type Rated, isPredicted } from "@bearing/domain/rating";
import type { HistoryGame } from "@bearing/domain/chess-history";
import { dayOrdinal } from "@bearing/domain/positions";
import { hintGame, usePlayerHistory } from "~/data/history";
import { type Meeting, useHistory, useMeetings } from "~/data/meetings";
import { usePrefs } from "~/viewer/prefs";
import { archivedMeetings } from "~/parts/chess/meetings";
import { dayLabel } from "~/screens/player/chess-history";
import { withheldOf } from "~/viewer/hidden-scores";
import { useRatingGroups, useRatingsOf } from "~/data/ratings";
import { useTeamHistory } from "~/data/rosters";
import { AboutRatings } from "~/parts/ratings/about";
import { type Board, useBoard } from "~/view/board";
import { ChessStage, ChessVeiled } from "./chess-stage";
import { Front } from "~/parts/front/front";
import { useRoom } from "~/parts/front/room";
import { Back } from "~/parts/back";
import { Go } from "~/parts/go";
import { Broadcasts } from "~/parts/streams/broadcasts";
import { MatchPlayer } from "~/parts/streams/player";
import { offersWatch } from "~/parts/streams/stream";
import { CompareLink } from "~/screens/compare/compare";
import { counted } from "~/view/words";
import { useFold, useWhole } from "~/ui/kept";
import { useInAddress } from "~/ui/in-address";
import { ShowAll } from "~/ui/show-all";

import { lineupOf, onBench, peopleOf } from "~/view/lineup";
import { CupPlaces, CupStandings, GameRow, allOf } from "./games";
import type { Dot } from "~/view/dots";
import { bestOf, keepsResults, type MatchView } from "~/view/match";
import { memberOf, plainName, sideOf, type SideView } from "~/view/side";
import { roundNamed } from "~/view/rounds";
import type { Times } from "~/view/time";
import { Disc } from "~/parts/marks/disc";
import { Dots } from "~/parts/score/dots";
import { fact, type FactIn, Meta } from "~/ui/facts";
import { FollowStar } from "~/parts/follow/star";
import { Later } from "~/parts/score/score";
import { Ping } from "~/ui/ping";
import { Problem } from "~/ui/problem";
import { positionOf } from "~/view/position";
import { Role } from "~/parts/marks/champion";
import { Segmented } from "~/ui/segmented";
import { Waiting } from "~/ui/waiting";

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
  const old = pending && now - Date.parse(provenance.checkedAt) > CONFIRMED_WITHIN;
  const day = times.day(provenance.checkedAt, now);
  const line = (
    <p className="bx-src">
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
      , {old ? "last checked" : "checked"}{" "}
      {day === "Today" ? "" : `${day === "Yesterday" ? "yesterday" : day} `}
      {times.clock(provenance.checkedAt)}
      {old ? ": what is shown may be out of date" : ""}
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
  const pace = speedOfWords(tc.text) ?? tc.speed;
  const speed =
    pace === "standard"
      ? "Classical"
      : pace === "rapid"
        ? "Rapid"
        : pace === "blitz"
          ? "Blitz"
          : "";
  // "40/5400+30:1800+30" is ninety minutes and thirty seconds a move, then thirty and thirty.
  // Some organisers write the minutes themselves ("90+30", "3+2"): no game has 90 seconds of
  // classical time, nor three of blitz.
  const least = pace === "standard" ? 600 : 60;
  const clock = (tc.clock ?? "")
    .split(":")
    .map((part) => {
      const m = /^(?:\d+\/)?(\d+)(?:\+(\d+))?$/.exec(part.trim());
      if (!m) return "";
      const base = Number(m[1]);
      const minutes = base < least ? String(base) : String(Math.round((base / 60) * 10) / 10);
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

/**
 * Whether the viewer's choice hides the results of someone's matches from before the weeks at
 * hand: those come from the store's history and the archive, which carry no veil of their own.
 */
function useHidesPast(atlas: Atlas): (id: string | null | undefined) => boolean {
  const { scores } = usePrefs();
  return (id) => scores === "all" || (scores === "followed" && !!id && atlas.followsCompetitor(id));
}

/** How each side has done lately, with the way to follow it, and the two side by side. */
function Form({ view, board }: { view: MatchView; board: Board }) {
  const known = view.sides.filter((s): s is SideView & { id: string } => !!s.id);
  const [a, b] = known;
  const older = [useHistory(a?.id), useHistory(b?.id)];
  if (!known.length) return null;
  return (
    <Block
      cap={view.match.status === "finished" ? "Form before the match" : "Form"}
      aside={
        known.some((s, i) => form(board.atlas, s.id).length + (older[i]?.length ?? 0) > 1)
          ? "Latest on the right"
          : undefined
      }
    >
      {known.map((side) => (
        <FormRow
          key={side.id}
          side={side}
          board={board}
          // Beside a match that is over, how each side came to it.
          before={view.match.status === "finished" ? view.match.scheduledAt : undefined}
        />
      ))}
      {a && b ? (
        <CompareLink a={a.id} b={b.id} className="bx-mp-li bx-mp-cmp">
          Compare {a.label} and {b.label}
        </CompareLink>
      ) : null}
    </Block>
  );
}

/** A side as drawn on the page's own ground: whoever has the white pieces is not drawn white. */
function inked(side: SideView): SideView {
  return /^#(fff|000)$|--surface/.test(side.color) ? { ...side, color: "var(--ink)" } : side;
}

/**
 * One side's last five, the latest at the right. For a team the count reaches back past the
 * weeks Bearing keeps as matches, to its earlier series, where those have been looked up.
 */
function FormRow({
  side,
  board,
  before,
}: {
  side: SideView & { id: string };
  board: Board;
  before?: string;
}) {
  const past = useHistory(side.id);
  const kind = board.atlas.competitor(side.id)?.kind === "player" ? "player" : "team";
  const own = form(board.atlas, side.id, 5, before);
  const hides = useHidesPast(board.atlas);
  const hidden =
    hides(side.id) ||
    board.atlas
      .matchesFor(side.id)
      .filter((m) => m.status === "finished" && (!before || m.scheduledAt < before))
      .slice(-5)
      .some((m) => m.veiled);
  // The history has the same series the store has, and the ones before them.
  const earlier = past
    .filter((p) => !board.atlas.match(p.id) && p.won !== undefined && (!before || p.at < before))
    .slice(0, Math.max(0, 5 - own.length))
    .map((p): "W" | "L" => (p.won ? "W" : "L"));
  // With one of the last five hidden, the others are not the last five: nothing is counted.
  const results = hidden ? [] : [...own, ...earlier].reverse();
  const count = (what: "W" | "D") => results.filter((r) => r === what).length;
  const dots: Dot[] = results.map((r) =>
    r === "W"
      ? { k: "won", side: 0, label: "Won" }
      : r === "D"
        ? { k: "shared", label: "Draw" }
        : { k: "open" },
  );
  return (
    <div className="bx-mp-li bx-mp-form">
      <Disc side={side} size={30} />
      <span className="bx-mp-t">
        <b>{side.name}</b>
        <small>
          {results.length > 1
            ? `Won ${count("W")}${count("D") ? `, drew ${count("D")}` : ""} of the last ${results.length}`
            : results.length
              ? `${results[0] === "W" ? "Won" : results[0] === "D" ? "Drew" : "Lost"} the one match on record`
              : hidden
                ? "Results hidden"
                : "No results on record"}
        </small>
      </span>
      {/* A draw is half a dot, filled as far as the point was theirs. */}
      <Dots dots={dots} sides={[inked(side), { ...side, color: "var(--edge)" }]} size={11} fix />
      <FollowStar follow={{ kind, id: side.id }} name={side.name} />
    </div>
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
  /** The team's squad as Leaguepedia has it (League): newer than the events' own list. */
  squad?: Squad | null,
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
    peopleOf(atlas, teamId, over ? undefined : squad).filter(
      (r) => !STAFF.test(r.stint.role) && !(!over && onBench(squad, r.player.id)),
    ),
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

/**
 * A player's lines summed: kills and the rest, and the averages where the source rates, each
 * line counting for as much as `weights` says (a map's rounds).
 */
function totalsOf(lines: PlayerLine[], weights?: number[]) {
  if (!lines.length) return undefined;
  const sum = (f: (l: PlayerLine) => number | undefined) =>
    lines.reduce((s, l) => s + (f(l) ?? 0), 0);
  const mean = (f: (l: PlayerLine) => number | undefined) => {
    let sum = 0;
    let over = 0;
    for (const [i, l] of lines.entries()) {
      const n = f(l);
      if (n === undefined) continue;
      const w = weights?.[i] ?? 1;
      sum += n * w;
      over += w;
    }
    return over ? sum / over : undefined;
  };
  return {
    kills: sum((l) => l.kills),
    deaths: sum((l) => l.deaths),
    assists: sum((l) => l.assists),
    rating: mean((l) => l.rating),
    adr: mean((l) => l.adr),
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

/** Every game played has the players' lines in its own panel, where they are named. */
function listed(view: MatchView): boolean {
  const played = view.match.games.filter((g) => g.status !== "scheduled");
  return !!played.length && played.every((g) => g.lines?.length);
}

/**
 * Who plays for each side, face to face: position against position, each player with their
 * line across the series. Those who played it once it has been played, those expected while it
 * is still to come; a side whose players then are not known is left empty rather than guessed.
 */
function Lineups({ view, board }: { view: MatchView; board: Board }) {
  const chosen = useLocation({ select: (at) => (at.search as { game?: number }).game });
  const { match } = view;
  // Who is expected is who the teams' own pages list: in League, Leaguepedia's squads.
  const asked = view.discipline.id === "lol" && match.status !== "finished";
  const one = useTeamHistory(board.atlas, (asked && view.sides[0]?.id) || undefined);
  const two = useTeamHistory(one.atlas, (asked && view.sides[1]?.id) || undefined);
  const atlas = two.atlas;
  if (asked && [one, two].some((x, s) => x.loading && view.sides[s]?.id)) return null;
  if (view.discipline.competitor !== "team" || view.sides.length !== 2) return null;
  // Each game's own table names the players already, and so does the one of the game chosen.
  if (listed(view) || (chosen && match.games[chosen - 1]?.lines?.length)) return null;
  const played = match.games.filter((g) => g.lines?.length).length;
  const teams = view.sides.map((side, s) =>
    side.id
      ? (fielded(
          atlas,
          [match],
          side.id,
          match.scheduledAt,
          match.status === "finished",
          board.now,
          [one, two][s]?.squad,
        ) ?? [])
      : [],
  );
  const rows = Math.max(...teams.map((t) => t.length));
  if (!rows) return null;
  const lanes = teams.every((t) => t.every((p) => positionOf(p.role)));
  // The figures stand in each game's own table; here it is who plays.
  const said = (p: Fielded): FactIn[] => [
    // A role that is a lane is drawn between the two; any other is said.
    lanes || /^player$/i.test(p.role ?? "") ? "" : p.role,
    p.bench ? fact.tag("Sub") : "",
    // Someone who played only part of the series says how much of it.
    played > 1 && p.games && p.games < played ? `${p.games} of ${played}` : "",
  ];
  const half = (side: SideView, p: Fielded | undefined, s: number, row: number) => {
    // A side with nobody known says so, once, instead of leaving half the card blank.
    if (!p)
      return row || teams[s]?.length ? (
        <span />
      ) : (
        <span className="bx-mp-lunone" data-side={s}>
          {!side.id
            ? "Known once this side is decided"
            : match.status === "finished"
              ? "Not on record"
              : "Not announced"}
        </span>
      );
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
  return (
    <Block cap="Line-ups">
      <div className="bx-mp-lur bx-mp-luhead">
        {view.sides.map((side, s) => (
          <span key={s} className="bx-mp-lus" data-side={s}>
            <Mark side={side} />
            <span className="bx-mp-side">{side.name}</span>
          </span>
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => {
        const [a, b] = [teams[0]?.[row], teams[1]?.[row]];
        return (
          <div key={row} className="bx-mp-lur">
            {half(view.sides[0]!, a, 0, row)}
            {lanes ? <Role role={a?.role ?? b?.role} bare /> : <span />}
            {half(view.sides[1]!, b, 1, row)}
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
            <small>{v.action === "decider" ? "Decider" : `${side?.label ?? ""} ${v.action}`}</small>
            <b>{v.label}</b>
          </span>
        );
      })}
    </div>
  );
}

/**
 * Each player's line on a Counter-Strike or Valorant map, or over every map played so far, where
 * the source has them. The players are named here and nowhere else on the page.
 */
function MapLines({ game, view }: { game: GameResult; view: MatchView }) {
  const atlas = useAtlas();
  const [whole, setWhole] = useWhole();
  const told = view.match.games.filter((g) => g.lines?.length);
  if (!game.lines?.length) return null;
  const all = whole && told.length > 1;
  // Valorant's lines (GRID's) have the agent played and the assists, not damage or a rating.
  const agents = view.discipline.id === "valorant";
  const lines = all ? summed(told) : game.lines;
  return (
    <div className="bx-mp-ml">
      {told.length > 1 ? (
        <Segmented
          label="Which maps are counted"
          options={[
            { value: "one", label: game.label },
            { value: "all", label: allOf(told.length, "maps") },
          ]}
          value={all ? "all" : "one"}
          onChange={(v) => setWhole(v === "all")}
        />
      ) : null}
      <div className="bx-mp-mls">
        {view.sides.slice(0, 2).map((side, s) => (
          <div key={s}>
            <div className="bx-mp-mlr bx-mp-mlh">
              <span>
                <i className="bx-mp-dot" style={{ background: side.color }} aria-hidden />
                {side.label}
              </span>
              <span title={agents ? "Kills, deaths, assists" : "Kills, deaths"}>
                {agents ? "K–D–A" : "K–D"}
              </span>
              <span title="Average damage per round">{agents ? "" : "ADR"}</span>
              <span title="How much a player did for the team; 1.00 is average">
                {agents ? (all ? "" : "Agent") : "Rating"}
              </span>
            </div>
            {lines
              .filter((l) => l.side === s)
              .sort((x, y) => (y.rating ?? 0) - (x.rating ?? 0) || y.kills - x.kills)
              .map((l) => {
                const who =
                  (l.playerId ? atlas.player(l.playerId)?.handle : undefined) ?? l.handle ?? "";
                const name = (
                  <>
                    <Disc
                      side={
                        l.playerId
                          ? memberOf(atlas, l.playerId, side.id ?? undefined)
                          : stranger(who, side)
                      }
                      size={24}
                    />
                    <b>{who}</b>
                  </>
                );
                return (
                  <div key={l.playerId ?? who} className="bx-mp-mlr">
                    {l.playerId ? (
                      <Go to={{ kind: "player", id: l.playerId }} className="bx-mp-mln">
                        {name}
                      </Go>
                    ) : (
                      <span className="bx-mp-mln">{name}</span>
                    )}
                    <span>
                      {l.kills}–{l.deaths}
                      {agents ? `–${l.assists}` : ""}
                    </span>
                    <span>{agents ? "" : l.adr === undefined ? "–" : Math.round(l.adr)}</span>
                    <span>
                      {agents
                        ? all
                          ? ""
                          : (l.champion ?? "–")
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
    </div>
  );
}

/** Each player's lines over several maps as one: the counts added up, the rates by round. */
function summed(games: GameResult[]): PlayerLine[] {
  const by = new Map<string, { lines: PlayerLine[]; rounds: number[] }>();
  for (const g of games) {
    const rounds = g.scores?.reduce((s, n) => s + n, 0) || g.rounds?.length || 1;
    for (const l of g.lines ?? []) {
      const key = `${l.side}${l.playerId ?? l.handle ?? ""}`;
      const had = by.get(key) ?? { lines: [], rounds: [] };
      had.lines.push(l);
      had.rounds.push(rounds);
      by.set(key, had);
    }
  }
  return [...by.values()].map(({ lines, rounds }) => {
    const t = totalsOf(lines, rounds)!;
    return {
      ...lines[0]!,
      kills: t.kills,
      deaths: t.deaths,
      assists: t.assists,
      adr: t.adr,
      rating: t.rating,
    };
  });
}

/**
 * The games or maps of a series. Where each has much to show (a League game's lanes, a Rocket
 * League board) they are tabs: each tab says who won it and by how much, so the row of them
 * tells the series at a glance, and the one picked opens below. Otherwise a short list.
 */
function Series({ view }: { view: MatchView }) {
  const id = useId();
  const [picked, keep] = useInAddress("game");
  const [, setWhole] = useFold("whole");
  const { match, sides } = view;
  const pick = picked === undefined ? undefined : picked - 1;
  // A game asked for is that game, also where all of them were counted together before.
  const setPick = (index: number) => {
    setWhole(false);
    keep(index + 1, { whole: undefined });
  };
  const unit = view.discipline.unit.many;
  const cap = unit.charAt(0).toUpperCase() + unit.slice(1);
  const aside = match.bestOf > 1 ? bestOf(match.bestOf) : undefined;
  const all = match.games.map((game, index) => ({ game, index }));
  const played = all.filter((x) => x.game.status !== "scheduled");
  const rich = match.games.some((g) => g.lines?.length || g.draft || g.events?.length);
  const byMap = view.discipline.id === "cs2" || view.discipline.id === "valorant";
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
        {/* A series of one map has no tabs: its players stand right under it. */}
        {played.length === 1 && byMap ? <MapLines game={played[0]!.game} view={view} /> : null}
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
              {/* Five or more tabs: "Game 4" says just "4", under the block's own heading. */}
              <span>{shown.length > 4 ? g.label.replace(/^(game|map) /i, "") : g.label}</span>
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
        <GameRow game={game} index={at} view={view} tabbed />
        {byMap ? <MapLines game={game} view={view} /> : null}
        {/* The game's recording goes here, once a source gives one (`streams.tsx`). */}
      </div>
      <Veto view={view} />
    </Block>
  );
}
/** How many meetings are listed before the rest is asked for. */
const SOME = 6;
/** The pace of an archive game, where it is not the usual one. */
const PACE: Record<string, string> = { r: "Rapid", b: "Blitz" };
/** The day of an archived game, written as the days beside it are: "11 Jul 2023". */
const archivedDay = (day: string) => {
  const said = dayLabel(day);
  return [said.day, said.year].filter(Boolean).join(" ");
};

/**
 * How the two sides have done against each other before: the count of who won, and their
 * latest meetings. For teams it reaches back years; two chess players' are every game between
 * them on record, those of these weeks' events and before them the archive's.
 */
function Meetings({ view, board }: { view: MatchView; board: Board }) {
  const [a, b] = view.sides;
  const near = useMeetings(board.atlas, a?.id ?? null, b?.id ?? null, view.match.id);
  const chess = view.discipline.id === "chess" && view.sides.length === 2 && !!a?.id && !!b?.id;
  const archive = usePlayerHistory(chess ? a.id! : "");
  const [all, setAll] = useFold("meetings");
  const hides = useHidesPast(board.atlas);
  // The count is of all of them or it is wrong: it waits for the archive.
  // Sides that are still open, or kept back, have met nobody: their words are not a team.
  if (view.sides.length !== 2 || !a?.id || !b?.id) return null;
  if (chess && archive.state === "waiting") return null;
  const days = new Set(
    board.atlas.world.matches
      .filter((m) => [a.id, b.id].every((id) => m.sides.some((s) => s.competitorId === id)))
      .map((m) => m.scheduledAt.slice(0, 10)),
  );
  const today = dayOrdinal(view.match.scheduledAt.slice(0, 10), false);
  const past = hides(a.id) || hides(b.id);
  // Kept back like every other result: that they met is said, how it ended is not.
  const kept = board.atlas.world.matches.filter(
    (m) =>
      m.veiled &&
      m.status === "finished" &&
      m.id !== view.match.id &&
      m.scheduledAt < view.match.scheduledAt &&
      [a.id, b.id].every((id) => m.sides.some((s) => s.competitorId === id)),
  );
  const list: (Meeting & { archived?: HistoryGame })[] = [
    ...near,
    ...kept.map((m) => ({
      matchId: m.id,
      at: m.scheduledAt,
      event: board.atlas.tournament(m.tournamentId)?.name ?? "",
      score: [],
    })),
    ...(chess ? archivedMeetings(archive.games, b.id, days) : []).filter(
      (m) => dayOrdinal(m.archived.day, true) < today,
    ),
  ].sort((x, y) => y.at.localeCompare(x.at));
  if (!list.length) return null;
  const secret = new Set(kept.map((m) => m.id));
  const isKept = (m: Meeting) => past || secret.has(m.matchId ?? "");
  // One result of several would read as the whole record: with one hidden, none is counted.
  const counts = !past && !kept.length;
  const wins = [0, 1].map((i) => list.filter((m) => m.winner === i).length) as [number, number];
  const draws = list.length - wins[0] - wins[1];
  const year = String(new Date(board.now).getFullYear());
  const when = (at: string) =>
    at.startsWith(year) ? board.times.date(at) : `${board.times.date(at)} ${at.slice(0, 4)}`;
  const since = list.at(-1)!.at.slice(0, 4);
  // In chess the colours are the pieces' each has in this game, as on the board above; two sides
  // drawn in the same ink are told apart by the second one stepping back.
  const pieces = chess && a.color !== b.color;
  const [one, two] = pieces
    ? [a.color, b.color]
    : [inked(a).color, inked(b).color === inked(a).color ? "var(--ink3)" : b.color];
  return (
    <Block
      cap={view.match.status === "scheduled" ? "Head to head" : "Head to head before this match"}
      aside={`${counted(list.length, chess ? "game" : "meeting")}${
        since === year ? "" : ` since ${since}`
      }${counts && chess && draws ? `, ${draws} drawn` : ""}`}
    >
      {counts ? (
        <div className="bx-mp-h2h" data-pieces={pieces ? "" : undefined}>
          <b>{wins[0]}</b>
          <span aria-hidden>
            <i style={{ flexGrow: wins[0], background: one }} />
            <i style={{ flexGrow: draws, background: "var(--sunk)" }} />
            <i style={{ flexGrow: wins[1], background: two }} />
          </span>
          <b>{wins[1]}</b>
        </div>
      ) : null}
      {(all ? list : list.slice(0, SOME)).map((m, i) => {
        const hidden = isKept(m);
        // In chess White stands first, as 0–1 says who won; elsewhere the winner does.
        const met = chess && m.matchId ? board.atlas.match(m.matchId) : undefined;
        const white = m.archived
          ? m.archived.colour
          : met?.games.length === 1
            ? met.sides[0]?.competitorId === b.id
              ? 1
              : 0
            : undefined;
        const w = hidden ? 0 : (white ?? (m.winner === 1 ? 1 : 0));
        const [first, other] = w === 1 ? [b, a] : [a, b];
        const body = (
          <>
            {hidden ? (
              <Later size="s" />
            ) : m.winner === undefined ? (
              <span className="bx-mp-even" aria-hidden>
                ½
              </span>
            ) : (
              <Disc side={m.winner === 1 ? b : a} size={30} />
            )}
            <span className="bx-mp-t">
              <b>
                {hidden
                  ? `${first.name} vs ${other.name}`
                  : `${first.name} ${formatPoints(m.score[w] ?? 0)}–${formatPoints(m.score[1 - w] ?? 0)} ${other.name}`}
              </b>
              {/* When, then where: the day stays whole and the event's long name gives way. */}
              <small>
                <Meta
                  facts={[
                    m.archived ? archivedDay(m.archived.day) : when(m.at),
                    m.archived ? PACE[m.archived.speed] : "",
                    m.event || (chess ? "Event not on record" : "Meeting"),
                  ]}
                />
              </small>
            </span>
          </>
        );
        return m.archived ? (
          <Link
            key={m.archived.id}
            to="/game/$gameId"
            params={{ gameId: m.archived.id }}
            className="bx-mp-li"
            onClick={() => hintGame(m.archived!)}
          >
            {body}
          </Link>
        ) : m.matchId ? (
          <Link
            key={m.matchId}
            to="/match/$matchId"
            params={{ matchId: m.matchId }}
            className="bx-mp-li"
          >
            {body}
          </Link>
        ) : (
          <div key={`${m.at}-${i}`} className="bx-mp-li">
            {body}
          </div>
        );
      })}
      {list.length > SOME ? (
        <ShowAll
          open={all}
          onChange={setAll}
          count={list.length}
          what={chess ? "games" : "meetings"}
        />
      ) : null}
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
      {/* What it rests on, by its name. */}
      <Rests
        of="Kiming rating"
        a={`${a.label} ${Math.round(ra!.rating)}${ra!.rank ? ` (#${ra!.rank})` : ""}`}
        b={`${b.label} ${Math.round(rb!.rating)}${rb!.rank ? ` (#${rb!.rank})` : ""}`}
      />
      {why ? <p className="bx-mp-odds-why">{why}</p> : null}
    </Block>
  );
}

/** The two ratings a chance is worked out from. */
function Rests({ of, a, b }: { of: string; a: string; b: string }) {
  return (
    <p className="bx-mp-odds-why">
      {of}: {a}, {b}
    </p>
  );
}

function ChanceCap({
  rough,
  chess,
  before,
}: {
  rough?: boolean;
  chess?: boolean;
  before?: boolean;
}) {
  return (
    <>
      {chess ? (before ? "Chances before the game" : "Chances") : "Chance to win the match"}
      {rough ? <span className="bx-mp-rough">Rough</span> : null}
      <AboutRatings topic={chess ? "chess" : "teams"} on="chance" />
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
  const speed = speedOf(t.name, speedOfWords(t.timeControl?.text) ?? t.timeControl?.speed);
  // A live rating moves with a result kept back, and would tell it: then FIDE's list has to do.
  const withheld = withheldOf(board.atlas);
  const kept = [a, b].some((side) => side.id && withheld.has(side.id));
  const la = kept ? fa : liveRating(states.get(a.id ?? "") ?? {}, speed, fa);
  const lb = kept ? fb : liveRating(states.get(b.id ?? "") ?? {}, speed, fb);
  if (la === undefined || lb === undefined) return null;
  const odds = chessChance(
    la,
    lb,
    speed,
    view.match.firstSide ?? view.match.games[0]?.firstSide,
    CHESS_LIVE_MODEL,
  );
  return (
    <Block cap={<ChanceCap chess before={view.match.status !== "scheduled"} />}>
      <Odds a={a} b={b} win={odds.win} draw={odds.draw} />
      <Rests
        of={kept ? "FIDE rating" : "Kiming live rating"}
        a={`${a.label} ${Math.round(la)}`}
        b={`${b.label} ${Math.round(lb)}`}
      />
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
  const second = b.color === a.color ? "var(--ink3)" : b.color;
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
  const room = useRoom();
  const w = m.status === "finished" && !view.veiled ? winnerOf(m) : undefined;
  const scored = view.headline.length === 2 && !view.veiled && m.status !== "scheduled";
  // A series says maps or games won, as every bracket does, not the round of the map on now.
  const figures = m.bestOf > 1 && m.sides.length === 2 ? seriesScore(m).map(String) : view.headline;
  const body = (
    <>
      {caption ? <small>{caption}</small> : null}
      <span className="bx-mp-mini-in" data-live={m.status === "live" ? "" : undefined}>
        {view.sides.slice(0, 2).map((side, i) => (
          <span key={i} data-lost={typeof w === "number" && w !== i ? "" : undefined}>
            <Disc side={side} size={18} />
            {/* A side still open is said in words: they may take a second line. */}
            <b data-open={side.id ? undefined : ""}>
              {side.id || room ? side.label : slotInShort(side.label)}
            </b>
            <em>{scored ? figures[i] : ""}</em>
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

/** An open slot where a phone's column is narrow: "Winner upper QF 1". */
function slotInShort(words: string): string {
  return words
    .replace(/^(Winner|Loser) of /, "$1 ")
    .replace(/quarterfinal/i, "QF")
    .replace(/semifinal/i, "SF");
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
      {/* Whose fate it is, said: "Loser is out", not a bare "Out" under an arrow. */}
      <b>
        {up
          ? words
          : words === "Out"
            ? `${side?.label ?? "Loser"} is out`
            : /^(second|third|fourth)/i.test(words)
              ? `${side?.label ?? "Loser"} takes ${words.charAt(0).toLowerCase()}${words.slice(1)}`
              : `${side?.label ?? "Loser"} ${words.charAt(0).toLowerCase()}${words.slice(1)}`}
      </b>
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
    // Of one round in the round's own order, whether or not it is known yet who came through.
    .sort((x, y) => {
      const [i, j] = [atlas.roundOf(x), atlas.roundOf(y)];
      return i && i === j
        ? i.matchIds.indexOf(x.id) - i.matchIds.indexOf(y.id)
        : ids.findIndex((id) => has(x, id)) - ids.findIndex((id) => has(y, id)) ||
            x.scheduledAt.localeCompare(y.scheduledAt);
    })
    .slice(0, 2);
  const link = tree.links[match.id];
  const next = link?.winner ? atlas.match(link.winner) : undefined;
  const drop = link?.loser ? atlas.match(link.loser) : undefined;
  const w = match.status === "finished" && !view.veiled ? winnerOf(match) : undefined;
  const won = typeof w === "number" ? view.sides[w] : undefined;
  const lost = typeof w === "number" ? view.sides[1 - w] : undefined;
  /** How many wins a match is from the bracket's end: 0 for the final. */
  const left = (id: string): number => {
    const to = tree.links[id]?.winner;
    return to ? 1 + left(to) : 0;
  };
  // A source that files a whole bracket under "Matches" leaves the round to its place in it.
  const round = (m: Match) => {
    const name = roundNamed(atlas, m)?.name;
    if (name && !/^(matches|opening matches|round|games)$/i.test(name))
      return name.replace(/finals$/i, "final");
    const n = left(m.id);
    return ["Final", "Semifinal", "Quarterfinal"][n] ?? `Round of ${2 ** (n + 1)}`;
  };
  // Two of one round are numbered, as "Winner of Semifinal 2" names them.
  const numberOf = (m: Match) => {
    const same = atlas.roundOf(m);
    return feeders.length > 1 && feeders.every((f) => atlas.roundOf(f) === same)
      ? ` ${(same?.matchIds.indexOf(m.id) ?? 0) + 1}`
      : "";
  };
  // This one as well, while the next match still names it as the way to an open side.
  const same = atlas.roundOf(match)?.matchIds ?? [];
  const own =
    same.length > 1 && next?.sides.some((s) => !s.competitorId)
      ? ` ${same.indexOf(match.id) + 1}`
      : "";
  const title = !next && stakes.win === "Wins the event";
  return (
    <div className="bx-mp-tree" data-n={feeders.length ? 3 : 2}>
      {feeders.length ? (
        <>
          <div className="bx-mp-tree-col" data-n={feeders.length}>
            {feeders.map((m) => (
              <Mini key={m.id} m={m} board={board} caption={`${round(m)}${numberOf(m)}`} />
            ))}
          </div>
          <i className="bx-mp-join" data-n={feeders.length} aria-hidden />
        </>
      ) : null}
      <div className="bx-mp-tree-col">
        <Mini m={match} board={board} here caption={`${round(match)}${own}`} />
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
/** A table of eight or fewer is whole; a longer one shows the stretch the two sides are in. */
function stretchOf(rows: { competitorId: string }[], match: Match): [number, number] {
  const ids = new Set(match.sides.map((s) => s.competitorId));
  const at = rows.flatMap((r, i) => (ids.has(r.competitorId) ? [i] : []));
  return rows.length <= 8 || !at.length
    ? [0, rows.length]
    : [Math.max(0, Math.min(...at) - 1), Math.min(rows.length, Math.max(...at) + 2)];
}

function TableBit({ pool, view, board }: { pool: Pool; view: MatchView; board: Board }) {
  const { atlas } = board;
  const rows = pool.table?.rows ?? [];
  const ids = new Set(view.match.sides.map((s) => s.competitorId));
  const at = rows.flatMap((r, i) => (ids.has(r.competitorId) ? [i] : []));
  // Before anyone has played, everyone is first with nothing: no table yet.
  if (!rows.length || !at.length || rows.every((r) => !r.wins && !r.losses && !r.points))
    return null;
  const [from, to] = stretchOf(rows, view.match);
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
            <em>{points ? formatPoints(r.points) : `${r.wins}–${r.losses}`}</em>
          </Go>
        );
      })}
    </div>
  );
}

/** The part of its event a match is in, as read from the event: its pool, its tree, its stakes. */
function placeOf(event: ReturnType<typeof readEvent>, match: Match) {
  const pool = event ? poolOf(event, match.id)?.pool : undefined;
  const tree = pool?.trees.find((t) => roundsOf(t).some((r) => r.matchIds.includes(match.id)));
  return { pool, tree, stakes: event ? stakesOf(event, match.id) : {} };
}

/**
 * Where the match sits in its event, drawn: the stretch of the bracket, the Swiss records or the
 * table around it. The event itself is named, and opened, in the top card. A side still open is
 * told by the match that decides it, where no bracket shows that one. Nothing where the stage
 * says none of this.
 */
function Road({ view, board }: { view: MatchView; board: Board }) {
  const { atlas, now, times } = board;
  const { match } = view;
  const event = useMemo(
    () => readEvent(atlas, match.tournamentId, now),
    [atlas, match.tournamentId, now],
  );
  const { pool, tree, stakes } = placeOf(event, match);
  let drawing: ReactNode = null;
  /** The drawing is a table: what its figures are. */
  let table: string[] | undefined;
  if (pool && tree && tree.third !== match.id && view.sides.length === 2)
    drawing = <TreeBit tree={tree} view={view} board={board} stakes={stakes} />;
  // Records and tables add results up: with one of them kept hidden, neither is drawn.
  else if (pool && keepsResults(pool.matches)) drawing = null;
  else if (pool?.records) drawing = <RecordBit pool={pool} view={view} stakes={stakes} />;
  else if (pool?.table?.rows.some((r) => r.wins || r.losses || r.points)) {
    drawing = <TableBit pool={pool} view={view} board={board} />;
    const of = pool.table.rows.length;
    const shown = stretchOf(pool.table.rows, match);
    table = [
      shown[1] - shown[0] < of ? `${shown[1] - shown[0]} of ${of} shown` : "",
      pool.table.by === "points" ? "Points" : "Won–lost",
    ];
  }
  /** No drawing, only the words of what a win and a defeat lead to. */
  const worded = !drawing && !!(stakes.win || stakes.lose);
  if (worded) {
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
  // A side still open, and no bracket to show it: the match that decides it.
  const deciding =
    match.status === "scheduled" && !tree
      ? atlas
          .matchesOf(match.tournamentId)
          .filter(
            (m) =>
              (m.next?.winner === match.id || m.next?.loser === match.id) &&
              m.status !== "finished" &&
              !m.sides.some(
                (x) => x.competitorId && match.sides.some((y) => y.competitorId === x.competitorId),
              ),
          )
      : [];
  const when = (m: Match) => `${times.day(m.scheduledAt, now)}, ${times.clock(m.scheduledAt)}`;
  const row = (m: Match, title: string, line: string) => (
    <Link key={m.id} to="/match/$matchId" params={{ matchId: m.id }} className="bx-mp-li">
      <span className="bx-mp-ic">
        <Flag size={16} aria-hidden />
      </span>
      <span className="bx-mp-t">
        <b>{title}</b>
        <small>{line}</small>
      </span>
      <ChevronRight size={18} className="bx-mp-go" aria-hidden />
    </Link>
  );
  if (!drawing && !ahead && !deciding.length) return null;
  return (
    <>
      {deciding.length ? (
        <Block cap="Still to be decided">
          {deciding.map((m) => {
            const v = board.view(m);
            const names = v.sides.map((x) => x.name).join(v.solo ? ", " : " vs ");
            const through = v.solo
              ? v.tournament.stages.find((s) => s.id === m.stageId)?.rules?.advancePerMatch
              : undefined;
            const lead = v.standings[0];
            return row(
              m,
              v.solo
                ? `${through && through > 1 ? `The first ${through}` : "The winner"} of ${v.where}`
                : `${m.next?.winner === match.id ? "The winner of" : "The loser of"} ${names}`,
              m.status !== "live"
                ? v.solo
                  ? `${when(m)} · ${names}`
                  : when(m)
                : v.veiled
                  ? "Being played now"
                  : v.solo
                    ? `Being played now${lead?.points ? `, ${lead.side.name} leads with ${lead.points} points` : ""}`
                    : `Being played now, ${scoreLine(m)}`,
            );
          })}
        </Block>
      ) : null}
      {drawing || ahead ? (
        <Block
          cap={
            table
              ? "Standings"
              : worded
                ? match.status === "finished"
                  ? "What it decided"
                  : "What it decides"
                : drawing
                  ? (pool?.kind ?? "What it decides")
                  : "Next"
          }
          aside={table ? <Meta facts={table} /> : undefined}
        >
          {drawing ? <div className="bx-mp-road">{drawing}</div> : null}
          {ahead
            ? row(ahead, roundNamed(atlas, ahead)?.name ?? "The next round", when(ahead))
            : null}
        </Block>
      ) : null}
    </>
  );
}

/** How many of a field are shown before the rest is asked for. */
const FIELD = 10;

/** A field of drivers in their order: the first ten, and the rest at a press. */
function Field({ view }: { view: MatchView }) {
  const [all, setAll] = useFold("field");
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

/** Who races in a heat still to begin: names and nothing else, each the way to their page. */
function Starters({ view }: { view: MatchView }) {
  const team = view.discipline.competitor === "team";
  return (
    <Block cap={team ? "Teams" : "Players"} className="bx-mp-field">
      {view.sides.map((side, i) =>
        side.id ? (
          <Go
            key={side.id}
            to={{ kind: team ? "team" : "player", id: side.id }}
            className="bx-mp-li bx-mp-lane bx-mp-plain"
          >
            <span>
              <Disc side={side} size={26} />
              <b>{side.name}</b>
            </span>
            <ChevronRight size={18} className="bx-mp-go" aria-hidden />
          </Go>
        ) : (
          <div key={`open-${i}`} className="bx-mp-li bx-mp-lane bx-mp-plain">
            <span>
              <b>{side.name}</b>
            </span>
          </div>
        ),
      )}
    </Block>
  );
}

/** What is going on in a match that has begun, as the multi-view shows it under one in focus. */
export function HowItGoes({ view }: { view: MatchView }) {
  if (view.veiled || view.match.games.every((g) => g.status === "scheduled")) return null;
  return view.solo ? <Field view={view} /> : <Series view={view} />;
}

export function MatchPage({ matchId }: { matchId: string }) {
  const board = useBoard(undefined, { match: matchId, official: true });
  const room = useRoom();
  const { atlas, now, times } = board;
  const match = atlas.match(matchId);
  const back = <Back />;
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
  // Chess has its board under the top card, across the page's whole width. Hidden, a match says
  // nothing of its games, and the way to show them stands there instead.
  const chess =
    view.discipline.id === "chess" && !view.solo && (view.veiled ? !scheduled : started && !bare);
  // Round by round for a driver the viewer follows: the rounds each won stand in the table.
  const followed = view.sides.findIndex((s) => atlas.world.follows.some((f) => f.id === s.id));

  // First how the match went and who plays it; then where it stands in its event, and how the
  // two have done before. Wide, the second part is the column beside.
  const left: ReactNode[] = [];
  if (view.solo && started) left.push(<Field key="standings" view={view} />);
  else if (view.solo && view.sides.some((s) => s.id))
    left.push(<Starters key="field" view={view} />);
  if (view.solo && started) {
    // Round by round only where the rounds are on record.
    if (followed >= 0 && match.games.some((g) => g.cup?.rounds?.length))
      left.push(
        <Block key="places" cap="The driver you follow">
          <CupPlaces view={view} index={followed} />
        </Block>,
      );
  }
  if (started && !chess && (!view.solo || match.games.length > 1))
    left.push(<Series key={`games-${match.id}`} view={view} />);
  left.push(<Lineups key="lineups" view={view} board={board} />);

  const road = <Road key="road" view={view} board={board} />;
  // The broadcasts by language and, once they exist, the recordings of the games. The top card
  // plays the main one: these are the others.
  const watch = (
    <Broadcasts
      key="watch"
      match={view.match}
      led={offersWatch(match, now)}
      early={scheduled && !offersWatch(match, now)}
      wrap={(c, others) => (
        <Block
          cap={
            match.status === "finished"
              ? "Recordings"
              : others
                ? "Other broadcasts"
                : "Where to watch"
          }
        >
          {c}
        </Block>
      )}
    />
  );
  const meetings = <Meetings key="meetings" view={view} board={board} />;
  const form = view.solo ? null : <Form key="form" view={view} board={board} />;
  // Before a game of chess and while it is played; a team's match only before it begins.
  const chance =
    view.discipline.id === "chess" && !view.solo ? (
      scheduled || match.status === "live" ? (
        <ChessChance key="chance" view={view} board={board} />
      ) : null
    ) : scheduled ? (
      <Chance key="chance" view={view} board={board} />
    ) : null;
  const open = view.sides.some((s) => !s.id);
  // Before it begins what is worth knowing first is who is likely to win and why: the chances,
  // the meetings before and the form. With a side still open there is none of that: the way to
  // the match leads instead. Once it has begun, how it went leads.
  const [one, two] = view.solo
    ? [[...left], [road, watch]]
    : scheduled
      ? open
        ? [
            [road, form],
            [...left, watch],
          ]
        : [
            [chance, meetings, form],
            [watch, ...left, road],
          ]
      : chess
        ? // The board has taken the lead, and everything else stands under it (`below`).
          view.veiled
          ? [
              [chance, form],
              [meetings, watch],
            ]
          : [[], []]
        : match.status === "finished"
          ? // Once it is over its recordings are what there is to do: on a phone they come right
            // after the maps.
            room
            ? // With no more than who won each game the form fills the column under them.
              bare
              ? [
                  [...left, meetings, form],
                  [watch, road],
                ]
              : [
                  [...left, meetings],
                  [watch, road, form],
                ]
            : [
                [left[0], watch, ...left.slice(1), meetings],
                [road, form],
              ]
          : [
              [...left, meetings],
              [road, watch, form],
            ];

  return (
    <>
      {back}
      <Front view={view} board={board} size={room ? "stage" : "row"} page />
      <MatchPlayer match={match} now={now} />
      {chess ? (
        <div className="bx-mp-chess">
          {view.veiled && match.status !== "scheduled" ? (
            <ChessVeiled matchId={match.id} />
          ) : (
            <ChessStage
              view={view}
              match={match}
              board={board}
              below={
                <>
                  {road}
                  {watch}
                </>
              }
              belowLast
              beside={
                <>
                  {chance}
                  {form}
                  {meetings}
                </>
              }
            />
          )}
        </div>
      ) : null}
      {one?.length || two?.length ? (
        <div className="bx-cols2 bx-mp-cols" data-board={chess ? "" : undefined}>
          <div>{one}</div>
          <div>{two}</div>
        </div>
      ) : null}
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
