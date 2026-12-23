import { Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { countryName, type GameResult, type Match, type PlayerLine } from "@bearing/domain";
import {
  formatMeasure,
  isDifference,
  type MeasureKey,
  MEASURES,
} from "@bearing/domain/performance";
import { useHistory } from "~/data/meetings";
import { type Performance, usePerformance } from "~/data/performance";
import { useRatings } from "~/data/ratings";
import { Champ } from "~/parts/marks/champion";
import { Later } from "~/parts/score/score";
import { useFold } from "~/ui/kept";
import { More } from "~/ui/more";
import type { Board } from "~/view/board";
import { capital } from "~/view/words";
import { Duel, Heads } from "./duel";
import { Facing, RaceCompare } from "./races";
import { statsOf } from "./stats";
import { type Subject, teamOf, year } from "./subject";
import { resultsOf } from "./teams";

// ---------------------------------------------------------------------------------------------
// Players of team games

export interface LaneGame {
  match: Match;
  game: GameResult;
  a: PlayerLine;
  b: PlayerLine;
  won?: 0 | 1;
}

/** The games in which the two played on opposite sides, the latest first. */
export function laneMeetings(matches: Match[], a: string, b: string): LaneGame[] {
  const out: LaneGame[] = [];
  for (const match of matches)
    for (const game of match.games) {
      if (game.status !== "finished") continue;
      const la = game.lines?.find((l) => l.playerId === a);
      const lb = game.lines?.find((l) => l.playerId === b);
      if (!la || !lb || la.side === lb.side) continue;
      const won = game.winner === la.side ? 0 : game.winner === lb.side ? 1 : undefined;
      out.push({ match, game, a: la, b: lb, ...(won !== undefined && { won }) });
    }
  return out;
}

const one = (n: number) => n.toFixed(1);

const whole = (n: number) => Math.round(n).toLocaleString("en");

export function PlayersCompare({
  board,
  A,
  B,
  lane,
  hide,
  matches,
}: {
  board: Board;
  A: Subject;
  B: Subject;
  lane: LaneGame[];
  hide: boolean;
  matches: [Match[], Match[]];
}) {
  const game = A.game!;
  const unit = board.atlas.discipline(game).unit;
  const a1 = unit.one.toLowerCase();
  const many = unit.many.toLowerCase();
  const sa = statsOf(matches[0], A.id);
  const sb = statsOf(matches[1], B.id);
  const [all, setAll] = useFold("playersCompare");
  const lol = game === "lol";
  const year0 = usePerformance(board.atlas, board.atlas.player(A.id));
  const year1 = usePerformance(board.atlas, board.atlas.player(B.id));
  if (hide)
    return (
      <p className="bx-quiet">
        <Later size="s" /> Results are hidden for these players
      </p>
    );
  if (game === "trackmania") return <RaceCompare board={board} A={A} B={B} matches={matches} />;
  // Where the players' pages have figures of a whole year, those; else of the weeks at hand.
  const yearly = year0?.measures.length || year1?.measures.length;
  if (!sa && !sb && !yearly) return <WithoutFigures board={board} A={A} B={B} />;
  const pools = lol && !!(sa?.pool.length || sb?.pool.length);
  const shown = all ? lane : lane.slice(0, 5);
  const v = (f: (s: NonNullable<typeof sa>) => number | undefined) =>
    [sa ? f(sa) : undefined, sb ? f(sb) : undefined] as const;
  const pair = (f: (s: NonNullable<typeof sa>) => number | undefined) => {
    const [a, b] = v(f);
    return { a, b };
  };
  return (
    <>
      {lane.length ? (
        <>
          <h2 className="bx-h2">
            Against each other
            <small>Kills / deaths / assists</small>
            {lane.length > 5 ? (
              <More open={all} count={lane.length} onClick={() => setAll(!all)} />
            ) : null}
          </h2>
          <div className="bx-panel bx-cmp-list">
            {shown.map((g, i) => (
              <LaneRow key={`${g.match.id}-${i}`} g={g} board={board} />
            ))}
          </div>
        </>
      ) : null}
      {yearly ? (
        <YearSideBySide A={A} B={B} a={year0} b={year1} />
      ) : (
        <>
          <h2 className="bx-h2">
            Side by side
            <small>
              {sa && sb && sa.games === sb.games
                ? `${sa.games} ${sa.games === 1 ? a1 : many} each`
                : `${sa?.games ?? 0} and ${sb?.games ?? 0} ${many}`}
            </small>
          </h2>
          <div className={pools ? "bx-cmp-grid" : undefined}>
            <div className="bx-panel bx-cmp-pad">
              <Heads A={A} B={B} />
              {/* The rating first, where the game has one: the source's own, a map at a time. */}
              {sa?.rating !== undefined || sb?.rating !== undefined ? (
                <Duel
                  label="Rating (1.00 is average)"
                  {...pair((s) => s.rating)}
                  show={(n) => n.toFixed(2)}
                />
              ) : null}
              <Duel
                label={`${capital(many)} won`}
                {...pair((s) => (s.decided ? s.won / s.decided : undefined))}
                show={(n) => `${Math.round(n * 100)}%`}
                sub={[
                  sa?.decided ? `${sa.won}–${sa.decided - sa.won}` : undefined,
                  sb?.decided ? `${sb.won}–${sb.decided - sb.won}` : undefined,
                ]}
              />
              {sa?.adr !== undefined || sb?.adr !== undefined ? (
                <Duel label="Damage a round" {...pair((s) => s.adr)} show={one} />
              ) : null}
              {game === "rocket-league" ? (
                <>
                  <Duel label="Goals a game" {...pair((s) => s.goals)} show={(n) => n.toFixed(2)} />
                  <Duel
                    label="Assists a game"
                    {...pair((s) => (s.goals === undefined ? undefined : s.assists))}
                    show={(n) => n.toFixed(2)}
                  />
                  <Duel label="Saves a game" {...pair((s) => s.saves)} show={(n) => n.toFixed(2)} />
                  <Duel label="Shots a game" {...pair((s) => s.shots)} show={(n) => n.toFixed(2)} />
                  <Duel label="Score a game" {...pair((s) => s.score)} show={whole} />
                </>
              ) : (
                <>
                  <Duel label="KDA" {...pair((s) => s.kda)} show={(n) => n.toFixed(2)} />
                  <Duel label={`Kills a ${a1}`} {...pair((s) => s.kills)} show={one} />
                  <Duel
                    label={
                      <>
                        Deaths a {a1}
                        <span className="bx-cmp-sys">fewer is better</span>
                      </>
                    }
                    {...pair((s) => s.deaths)}
                    show={one}
                    lower
                  />
                  <Duel label={`Assists a ${a1}`} {...pair((s) => s.assists)} show={one} />
                  {lol ? (
                    <>
                      <Duel
                        label="Kill share"
                        {...pair((s) => s.kp)}
                        show={(n) => `${Math.round(n * 100)}%`}
                      />
                      <Duel label="CS a minute" {...pair((s) => s.csm)} show={one} />
                      <Duel label="Gold a minute" {...pair((s) => s.gpm)} show={whole} />
                      <Duel label="Damage a minute" {...pair((s) => s.dpm)} show={whole} />
                    </>
                  ) : null}
                </>
              )}
            </div>
            <div>
              {pools ? (
                <div className="bx-panel bx-cmp-pad bx-cmp-pools">
                  <h3 className="bx-cmp-h3">Champions</h3>
                  <div>
                    {[sa, sb].map((s, i) => (
                      <span key={i} className="bx-cmp-pool" data-end={i ? "" : undefined}>
                        {(s?.pool ?? []).map((c) => (
                          <span key={c.name} title={`${c.name}: ${c.won} of ${c.games} won`}>
                            <Champ
                              champion={{ name: c.name, key: c.key }}
                              patch={c.patch}
                              size={34}
                            />
                            <small>
                              {c.won}–{c.games - c.won}
                            </small>
                          </span>
                        ))}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </>
      )}
    </>
  );
}

/** How the two played over the last 12 months: the measures of their own pages. */
function YearSideBySide({
  A,
  B,
  a,
  b,
}: {
  A: Subject;
  B: Subject;
  a: Performance | undefined;
  b: Performance | undefined;
}) {
  const of = (p: Performance | undefined, key: MeasureKey) =>
    p?.measures.find((m) => m.key === key)?.value;
  const game = (a ?? b)!.game;
  return (
    <>
      <h2 className="bx-h2">
        Side by side
        <small>
          {a?.maps ?? 0} and {b?.maps ?? 0} games in 12 months
        </small>
      </h2>
      <div className="bx-panel bx-cmp-pad">
        <Heads A={A} B={B} />
        {MEASURES.map((m) => (
          <Duel
            key={m.key}
            label={
              isDifference(m.key) ? (
                <>
                  {m.label[game]}
                  <span className="bx-cmp-sys">against the opponent in the same role</span>
                </>
              ) : m.key === "deaths10" ? (
                <>
                  {m.label[game]}
                  <span className="bx-cmp-sys">fewer is better</span>
                </>
              ) : (
                m.label[game]
              )
            }
            a={of(a, m.key)}
            b={of(b, m.key)}
            show={(n) => formatMeasure(m.key, n)}
            lower={m.key === "deaths10"}
            bare={isDifference(m.key)}
          />
        ))}
      </div>
    </>
  );
}

/**
 * Two players of a team game whose own figures no source gives: who they are, and how their
 * teams stand, which is what is known. The teams' own comparison is one press away.
 */
function WithoutFigures({ board, A, B }: { board: Board; A: Subject; B: Subject }) {
  const { atlas, now } = board;
  const teams = [teamOf(atlas, A.id), teamOf(atlas, B.id)] as const;
  const ids = [teams[0]?.id ?? "", teams[1]?.id ?? ""];
  const ratings = useRatings(useMemo(() => ids.filter(Boolean), [ids.join()]));
  const past = [useHistory(teams[0]?.id), useHistory(teams[1]?.id)] as const;
  const y = year();
  const year0 = ([0, 1] as const).map((i) => {
    const list = teams[i]
      ? resultsOf(atlas, teams[i].id, past[i]).filter((r) => r.at.startsWith(y))
      : [];
    const won = list.filter((r) => r.won).length;
    return { won, all: list.length };
  });
  const people = [atlas.player(A.id), atlas.player(B.id)];
  const roleOf = (i: 0 | 1) => {
    const id = i ? B.id : A.id;
    return (
      atlas.world.stints.find((s) => s.playerId === id && !s.to)?.role || people[i]?.role || ""
    );
  };
  const age = (i: 0 | 1) => {
    const born = people[i]?.born;
    const years = born ? Math.floor((now - Date.parse(born)) / 31_557_600_000) : NaN;
    return Number.isFinite(years) ? years : undefined;
  };
  const r = [ratings.get(ids[0]!), ratings.get(ids[1]!)];
  const share = (i: 0 | 1) => (year0[i]!.all ? year0[i]!.won / year0[i]!.all : undefined);
  const record = (i: 0 | 1) =>
    year0[i]!.all ? `${year0[i]!.won}–${year0[i]!.all - year0[i]!.won}` : undefined;
  return (
    <>
      <h2 className="bx-h2">
        Side by side
        {teams[0] && teams[1] && teams[0].id !== teams[1].id ? (
          <Link to="/compare" search={{ a: teams[0].id, b: teams[1].id }}>
            Compare their teams
          </Link>
        ) : null}
      </h2>
      <div className="bx-panel bx-cmp-pad">
        <Heads A={A} B={B} />
        <Facing label="Role" a={roleOf(0)} b={roleOf(1)} />
        <Duel label="Age" a={age(0)} b={age(1)} plain />
        <Facing
          label="Country"
          a={people[0]?.country ? countryName(people[0].country) : ""}
          b={people[1]?.country ? countryName(people[1].country) : ""}
        />
        <Duel
          label="Their team's Kiming rating"
          a={r[0]?.rating}
          b={r[1]?.rating}
          show={(n) => Math.round(n)}
          sub={[r[0]?.rank ? `#${r[0].rank}` : undefined, r[1]?.rank ? `#${r[1].rank}` : undefined]}
        />
        <Duel
          label={`Their team's series won in ${y}`}
          a={share(0)}
          b={share(1)}
          show={(n) => `${Math.round(n * 100)}%`}
          sub={[record(0), record(1)]}
        />
      </div>
      <p className="bx-quiet">No source Kiming may use gives these players' own figures.</p>
    </>
  );
}

/** One game the two played against each other: champions, lines, who won. */
function LaneRow({ g, board }: { g: LaneGame; board: Board }) {
  const { atlas } = board;
  const t = atlas.tournament(g.match.tournamentId);
  const pick = (l: PlayerLine) => g.game.draft?.picks[l.side]?.find((c) => c.name === l.champion);
  const side = (l: PlayerLine, s: "a" | "b") => (
    <span className="bx-cmp-lg" data-s={s} data-on={g.won === (s === "a" ? 0 : 1) ? "" : undefined}>
      {l.champion ? (
        <Champ champion={pick(l) ?? { name: l.champion }} patch={g.game.draft?.patch} size={30} />
      ) : null}
      <b>
        {l.kills}/{l.deaths}/{l.assists}
      </b>
    </span>
  );
  return (
    <Link to="/match/$matchId" params={{ matchId: g.match.id }} className="bx-cmp-mr bx-cmp-lane">
      {side(g.a, "a")}
      <span className="bx-cmp-mw" data-mid="">
        <b>{t?.short ?? t?.name ?? "–"}</b>
        <small>
          {board.times.date(g.match.scheduledAt)} {g.game.label}
        </small>
      </span>
      {side(g.b, "b")}
    </Link>
  );
}
