import "./pages-match.css";
import {
  type GameResult,
  type Provenance,
  form,
  playerTotals,
  readEvent,
  stakesOf,
  winnerOf,
} from "@bearing/domain";
import { type ReactNode, useMemo } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  ChevronRight,
  Flag,
  Play,
  Trophy,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { confident, winChance } from "@bearing/domain/rating";
import { useHistory, useMeetings } from "../lib/meetings";
import { useRatings } from "../lib/ratings";
import { type Board, useBoard } from "./board";
import { ChessStage } from "./chess/stage";
import { Front, useRoom } from "./front";
import { Back, Go } from "./links";
import { lineupOf } from "./team";
import { CupPlaces, CupStandings, GameRow } from "./forms";
import { type Dot, type MatchView, type SideView, bestOf, memberOf, placeOf } from "./model";
import type { Times } from "./time";
import { Disc, Dots, FollowStar, Problem, Waiting } from "./ui";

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
  // The sources are asked every hour. Three hours without an answer is worth saying.
  const hours = Math.floor((now - Date.parse(provenance.checkedAt)) / 3_600_000);
  const day = times.day(provenance.checkedAt, now);
  const line = (
    <p className="bx-src">
      {pending && hours >= 3 ? (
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
      {also} · {day === "Today" ? "" : `${day} `}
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
};

/** A block of the page: the small line over it, and its panel. */
function Block({
  cap,
  aside,
  children,
}: {
  cap: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="bx-cap">
        <span className="bx-mp-cap">{cap}</span>
        {aside ? <span>{aside}</span> : null}
      </div>
      <div className="bx-panel">{children}</div>
    </section>
  );
}

/** A side's colour as a small dot, beside its name over a panel. */
function Mark({ side }: { side: SideView }) {
  return <i className="bx-mp-dot" style={{ background: side.color }} aria-hidden />;
}

/** The game being played leads; finished ones follow, newest first; the rest wait at the end. */
function ordered(games: GameResult[]) {
  const rank = (g: GameResult) => (g.status === "live" ? 0 : g.status === "finished" ? 1 : 2);
  return games
    .map((game, index) => ({ game, index }))
    .sort(
      (x, y) =>
        rank(x.game) - rank(y.game) ||
        (x.game.status === "finished" ? y.index - x.index : x.index - y.index),
    );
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
            .join(" · ")}
        </small>
      </span>
      <Dots dots={dots} sides={[side, { ...side, color: "var(--surface)" }]} size={11} fix />
    </Go>
  );
}

/** Who is playing for each side, with their line across the series where the data has one. */
function lineups(view: MatchView, board: Board): ReactNode {
  if (view.discipline.competitor !== "team") return null;
  const lol = view.discipline.id === "lol";
  const rocket = view.discipline.id === "rocket-league";
  const blocks = view.sides.flatMap((side) => {
    if (!side.id) return [];
    // In the order of their positions, those who wait behind the five after them.
    const { playing, bench } = lineupOf(
      board.atlas.roster(side.id),
      board.atlas.matchesFor(side.id),
    );
    const waiting = new Set(bench.map((r) => r.player.id));
    const roster = [...playing, ...bench];
    if (!roster.length) return [];
    const lines = roster.map((r) => ({
      ...r,
      totals: playerTotals([view.match], r.player.id),
    }));
    const any = lines.some((l) => l.totals);
    return [
      <Block
        key={side.id}
        cap={
          <>
            <Mark side={side} />
            {/* The side's own page, and following it: said beside its name, where it is clear
                whose it is. */}
            <Go to={{ kind: "team", id: side.id }} className="bx-mp-side">
              {side.name}
            </Go>
            <FollowStar follow={{ kind: "team", id: side.id }} name={side.name} />
          </>
        }
        aside={any ? (lol ? "K–D–A" : rocket ? "G–A–SV · Score" : "K–D · Rating") : undefined}
      >
        {lines.map(({ player, stint, totals }) => (
          <Go key={player.id} to={{ kind: "player", id: player.id }} className="bx-mp-li bx-mp-pl">
            <Disc side={memberOf(board.atlas, player.id, stint.teamId)} size={30} />
            <span className="bx-mp-t">
              <b>{player.handle}</b>
              <small>
                {[stint.role, waiting.has(player.id) ? "substitute" : ""]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </span>
            {totals && rocket && totals.goals !== undefined ? (
              <em>
                {totals.goals}–{totals.assists}–{totals.saves}
              </em>
            ) : totals && !rocket ? (
              <em>
                {totals.kills}–{totals.deaths}
                {lol ? `–${totals.assists}` : ""}
              </em>
            ) : (
              <em />
            )}
            {rocket && totals?.score !== undefined ? (
              <em className="bx-mp-rt">{totals.score}</em>
            ) : totals?.rating !== undefined && !lol ? (
              <em className="bx-mp-rt">{totals.rating.toFixed(2)}</em>
            ) : (
              <em />
            )}
          </Go>
        ))}
      </Block>,
    ];
  });
  if (!blocks.length) return null;
  return <div className="bx-mp-lu">{blocks}</div>;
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
              <small>{m.event || "Meeting"}</small>
            </span>
            <em>{when(m.at)}</em>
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
 * Before the start: each side's chance to win, from Kiming's own ratings. Shown only where both
 * ratings are sure enough to go by.
 */
function Chance({ view, board }: { view: MatchView; board: Board }) {
  const [a, b] = view.sides;
  const ids = useMemo(() => (a?.id && b?.id ? [a.id, b.id] : []), [a?.id, b?.id]);
  const ratings = useRatings(ids);
  const ra = a?.id ? ratings.get(a.id) : undefined;
  const rb = b?.id ? ratings.get(b.id) : undefined;
  if (view.sides.length !== 2 || !a || !b || !ra || !rb) return null;
  if (!confident(ra, board.now) || !confident(rb, board.now)) return null;
  const first = Math.round(winChance(ra, rb) * 100);
  // Two sides drawn in the same ink are told apart by the second one stepping back.
  const second = b.color === a.color || b.color.includes("--surface") ? "var(--ink3)" : b.color;
  return (
    <Block cap="Chance to win">
      <div className="bx-mp-h2h bx-mp-odds">
        <b aria-label={`${a.name} ${first}%`}>
          <Disc side={a} size={26} />
          {first}%
        </b>
        <span aria-hidden>
          <i style={{ flexGrow: first, background: a.color }} />
          <i style={{ flexGrow: 100 - first, background: second }} />
        </span>
        <b aria-label={`${b.name} ${100 - first}%`}>
          {100 - first}%
          <Disc side={b} size={26} />
        </b>
      </div>
    </Block>
  );
}

/**
 * Where the match sits in its event: in a sentence, then the event itself, the match the winner
 * goes on to, and where to watch.
 */
function InEvent({ view, board }: { view: MatchView; board: Board }) {
  const { atlas, now, times } = board;
  const { match } = view;
  const ahead = match.next?.winner ? atlas.match(match.next.winner) : undefined;
  const over = match.status === "finished";
  const won = over ? winnerOf(match) : undefined;
  const through = typeof won === "number" ? view.sides[won] : undefined;
  const stream = match.stream && match.stream.url !== "#" ? match.stream : undefined;
  // What the match decides, read from the stage it is played in: who goes through, who is out.
  const stakes = useMemo(() => {
    const event = readEvent(atlas, match.tournamentId, now);
    return event ? stakesOf(event, match.id) : {};
  }, [atlas, match.tournamentId, match.id, now]);
  const lost = typeof won === "number" && view.sides.length === 2 ? view.sides[1 - won] : undefined;
  return (
    <Block cap="In the event">
      <p className="bx-mp-note">{placeOf(atlas, view, now, times, stakes.where)}</p>
      {stakes.win ? (
        <div className="bx-mp-li">
          <span className="bx-mp-ic" data-k="up">
            <TrendingUp size={16} aria-hidden />
          </span>
          <span className="bx-mp-t">
            <b>{stakes.win}</b>
            <small>{through ? through.name : "The winner"}</small>
          </span>
        </div>
      ) : null}
      {stakes.lose ? (
        <div className="bx-mp-li">
          <span className="bx-mp-ic">
            <TrendingDown size={16} aria-hidden />
          </span>
          <span className="bx-mp-t">
            <b>{stakes.lose}</b>
            <small>{lost ? lost.name : "The loser"}</small>
          </span>
        </div>
      ) : null}
      <Go to={{ kind: "tournament", id: view.tournament.id }} className="bx-mp-li">
        <span className="bx-mp-ic">
          <Trophy size={16} aria-hidden />
        </span>
        <span className="bx-mp-t">
          <b>{view.tournament.name}</b>
          <small>
            {view.discipline.name} · {view.where}
          </small>
        </span>
        <ChevronRight size={18} className="bx-mp-go" aria-hidden />
      </Go>
      {ahead ? (
        <Link to="/match/$matchId" params={{ matchId: ahead.id }} className="bx-mp-li">
          <span className="bx-mp-ic">
            <Flag size={16} aria-hidden />
          </span>
          <span className="bx-mp-t">
            <b>{atlas.roundOf(ahead)?.name ?? "Next"}</b>
            <small>
              {through
                ? `${through.name} went on`
                : `Next · ${times.day(ahead.scheduledAt, now)}, ${times.clock(ahead.scheduledAt)}`}
            </small>
          </span>
          <ChevronRight size={18} className="bx-mp-go" aria-hidden />
        </Link>
      ) : null}
      {/* While the match is live the top card has the way to watch it. */}
      {stream && !view.live ? (
        <a href={stream.url} target="_blank" rel="noreferrer" className="bx-mp-li">
          <span className="bx-mp-ic" data-k="watch">
            <Play size={14} strokeWidth={2.6} aria-hidden />
          </span>
          <span className="bx-mp-t">
            <b>{over ? "Watch it again" : "Watch"}</b>
            <small>{stream.label}</small>
          </span>
          <ArrowUpRight size={17} className="bx-mp-go" aria-hidden />
        </a>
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
  if (!match) {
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
  const games = ordered(match.games);
  const started = games.some((o) => o.game.status !== "scheduled");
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
  const unit = view.discipline.unit.many;

  // On the left how the match went and who plays it; on the right what surrounds it.
  const left: ReactNode[] = [];
  if (view.solo && started) {
    left.push(
      <Block key="standings" cap="Standings">
        <CupStandings view={view} />
      </Block>,
    );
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
  if (started && !chess && (!view.solo || match.games.length > 1)) {
    left.push(
      <Block
        key="games"
        cap={unit.charAt(0).toUpperCase() + unit.slice(1)}
        aside={match.bestOf > 1 ? bestOf(match.bestOf) : undefined}
      >
        {games.map(({ game, index }) => (
          <GameRow key={index} game={game} index={index} view={view} />
        ))}
      </Block>,
    );
  }
  const people = lineups(view, board);
  if (people) left.push(<div key="lineups">{people}</div>);

  const event = <InEvent key="event" view={view} board={board} />;
  const around = [
    scheduled ? <Chance key="chance" view={view} board={board} /> : null,
    <Meetings key="meetings" view={view} board={board} />,
    scheduled || bare ? <Form key="form" view={view} board={board} /> : null,
  ];
  // With nothing of its own to show on the left (chess, under its board), the event takes it.
  const [one, two] = left.length ? [left, [event, ...around]] : [[event], around];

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
