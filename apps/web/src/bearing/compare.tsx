import "./pages-people.css";
import "./pages-compare.css";
import {
  type Atlas,
  type Competitor,
  type DisciplineId,
  type GameResult,
  type Match,
  type PlayerLine,
  type Team,
  type Tournament,
  ordinal,
  playerForm,
} from "@bearing/domain";
import type { Rated } from "@bearing/domain/rating";
import { CLUB_ORGS, type ClubLine, clubTable } from "@bearing/domain/seasons";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeftRight, Plus, Scale, Search as SearchIcon, Trophy } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type FidePlayer, useFidePlayer, useFideSearch } from "../lib/fide";
import { withheldOf } from "../lib/later";
import { type Meeting, useHistory, useMeetings } from "../lib/meetings";
import { usePrefs } from "../lib/prefs";
import { gameReachWords, useCoverage } from "../lib/results";
import { useRatings } from "../lib/ratings";
import { useSeasonBook, useSeasons } from "../lib/seasons";
import { achievements } from "../lib/view";
import { useArchived, useDetailed, useFound } from "../lib/world";
import { type Board, useBoard } from "./board";
import { fold } from "./find";
import { Back, Go } from "./links";
import { fideSide } from "./lists";
import { type SideView, memberOf, sideOf, summarize } from "./model";
import { type Org, answersTo, orgById, orgIdOfTeam, orgSide, teamsOf, useOrgWorld } from "./orgs";
import { More } from "./roster";
import { CardSky } from "./sky";
import { type EventLine, eventsOf, formFor, lineupOf, rankOf } from "./team";
import { Champ, Disc, EventFace, Later, Role, TopCard, Waiting, positionOf } from "./ui";
import { rankingLabel } from "./systems";

/**
 * Two of a kind beside each other: two teams or two players of one game, or two organisations
 * across games. What they did against each other first, as far back as Kiming has it, then
 * what each of them is on its own, side by side. Every figure is counted from what Kiming has;
 * where it has nothing, nothing is drawn. A result the viewer hides is not told here either.
 */

export interface CompareSearch {
  a?: string;
  b?: string;
  k?: "org";
}

/**
 * The way in from a page: to compare this team, player or organisation with another, or two
 * that are about to meet. A button in the manner of Follow on a top card.
 */
export function CompareLink({
  a,
  b,
  org,
  className = "bx-btn bx-pp-follow",
}: {
  a: string;
  b?: string;
  org?: boolean;
  className?: string;
}) {
  return (
    <Link
      to="/compare"
      search={{ a, ...(b && b !== a && { b }), ...(org && { k: "org" as const }) }}
      className={className}
      data-k="quiet"
    >
      <Scale size={17} aria-hidden />
      <span className="bx-pp-fl">Compare</span>
    </Link>
  );
}

export function ComparePage({ a, b, k }: CompareSearch) {
  if (k === "org") return <OrgCompare a={a} b={b} />;
  return <PeopleCompare a={a} b={b} />;
}

// ---------------------------------------------------------------------------------------------
// What is compared

type Kind = "team" | "player" | "organization";

/** One of the two, as the card draws it. */
interface Subject {
  id: string;
  kind: Kind;
  game?: DisciplineId;
  name: string;
  /** Under the name: the game, or the team a player plays for. */
  line?: string;
  side: SideView;
  to?: { kind: Kind; id: string };
}

/** What the second may be, given the first. */
type Mode =
  | { kind: "any" }
  | { kind: "team" | "player"; game: DisciplineId }
  | { kind: "organization" };

const NONE: string[] = [];
const year = () => String(new Date().getFullYear());

/** Go to another pair without adding a step to the way back: choosing is part of this page. */
function useChoose() {
  const navigate = useNavigate();
  return (s: CompareSearch) => void navigate({ to: "/compare", search: s, replace: true });
}

/**
 * The two colours the page draws the sides in. Where they are too alike to tell apart (two red
 * teams), the second is drawn in ink.
 */
function colours(a: SideView | undefined, b: SideView | undefined): [string, string] {
  const ca = a?.color ?? "var(--ink)";
  const cb = b?.color ?? "var(--ink)";
  const rgb = (c: string) => {
    const m = /^#([0-9a-f]{6})$/i.exec(c.trim());
    if (!m) return undefined;
    const n = parseInt(m[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
  };
  const x = rgb(ca);
  const y = rgb(cb);
  const near = x && y ? Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 110 : ca === cb;
  return [ca, near ? (ca === "var(--ink)" ? "var(--ink3)" : "var(--ink)") : cb];
}

// ---------------------------------------------------------------------------------------------
// Teams and players

/** A competitor and the teams whose matches carry their games: a player's are their teams'. */
function groundOf(atlas: Atlas, c: Competitor | undefined): string[] {
  if (!c) return [];
  if (c.kind === "team") return [c.id];
  const teams = atlas.world.stints.filter((s) => s.playerId === c.id).map((s) => s.teamId);
  return [c.id, ...new Set(teams)];
}

/** Finished matches of these, the latest first, each once. */
function finishedOf(atlas: Atlas, ids: string[]): Match[] {
  const seen = new Map<string, Match>();
  for (const id of ids)
    for (const m of atlas.matchesFor(id)) if (m.status === "finished") seen.set(m.id, m);
  return [...seen.values()].sort((x, y) => y.scheduledAt.localeCompare(x.scheduledAt));
}

function subjectOf(atlas: Atlas, id: string, fide: FidePlayer | null): Subject | undefined {
  const c = atlas.competitor(id);
  if (!c) {
    if (!fide) return undefined;
    return {
      id,
      kind: "player",
      game: "chess",
      name: fide.name,
      line: [fide.title, "Chess"].filter(Boolean).join(" "),
      side: fideSide(id, fide.name, fide),
      to: { kind: "player", id },
    };
  }
  const d = atlas.discipline(c.discipline);
  if (c.kind === "team")
    return {
      id,
      kind: "team",
      game: c.discipline,
      name: c.name,
      line: d.name,
      side: sideOf(atlas, id),
      to: { kind: "team", id },
    };
  const team = atlas.team(atlas.world.stints.find((s) => s.playerId === id && !s.to)?.teamId ?? "");
  return {
    id,
    kind: "player",
    game: c.discipline,
    name: c.handle,
    line: team ? team.name : c.title ? `${c.title} ${d.name}` : d.name,
    side: team ? memberOf(atlas, id, team.id) : sideOf(atlas, id),
    to: { kind: "player", id },
  };
}

function PeopleCompare({ a, b }: { a?: string; b?: string }) {
  const base = useBoard();
  const asked = useMemo(() => [a, b].filter((x): x is string => !!x), [a, b]);
  const archived = useArchived(base.atlas, NONE, asked);
  const fa = useFidePlayer(a ?? "");
  const fb = useFidePlayer(b ?? "");
  const first = archived.atlas;
  const ca = a ? first.competitor(a) : undefined;
  const cb0 = b ? first.competitor(b) : undefined;
  // The second must be of the first's kind and game; another is left out, and asked for again.
  const fits = (c: Competitor | undefined) =>
    !ca || !c || (c.kind === ca.kind && c.discipline === ca.discipline);
  const cb = fits(cb0) ? cb0 : undefined;
  const ids = useMemo(() => {
    const out: string[] = [];
    for (const c of [ca, cb])
      out.push(
        ...finishedOf(first, groundOf(first, c))
          .slice(0, 90)
          .map((m) => m.id),
      );
    return out;
  }, [first, ca, cb]);
  const detailed = useDetailed(first, ids);
  const atlas = detailed.atlas;
  const board: Board = useMemo(
    () => ({
      ...base,
      atlas,
      view: (m: Match) => summarize(atlas, m, base.now, base.times),
    }),
    [base, atlas],
  );
  const A = a ? subjectOf(atlas, a, fa.player) : undefined;
  const B0 = b ? subjectOf(atlas, b, fb.player) : undefined;
  const B = B0 && (!A || (B0.kind === A.kind && B0.game === A.game)) ? B0 : undefined;
  const teams = A?.kind === "team";
  const chess = A?.game === "chess";
  // Meetings of two sides are of teams, and of chess players, who are sides themselves.
  const meetings = useMeetings(atlas, A && (teams || chess) ? A.id : null, B ? B.id : null);
  const pastA = useHistory(teams && A ? A.id : undefined);
  const pastB = useHistory(teams && B ? B.id : undefined);
  const ratings = useRatings(useMemo(() => (teams ? asked : NONE), [teams, asked]));
  const prefs = usePrefs();
  const choose = useChoose();
  const waiting =
    (!!a && !A && (archived.loading || fa.waiting)) ||
    (!!b && !B0 && (archived.loading || fb.waiting));
  if (waiting) return <Waiting inner at="compare" />;

  // While the viewer hides results of either, nothing that adds results up is shown: the
  // meetings and the history read from the store are not veiled.
  const withheld = withheldOf(atlas);
  const involved = [...groundOf(atlas, ca), ...groundOf(atlas, cb)];
  const hide =
    prefs.scores === "all" ||
    involved.some(
      (id) => withheld.has(id) || (prefs.scores === "followed" && atlas.followsCompetitor(id)),
    );
  // A meeting kept back hides every count of the two, as a hidden result does on their pages.
  const hidden = hide || (!!a && !!b && veiledMeetings(atlas, a, b).length > 0);
  const mode: Mode = A?.game
    ? { kind: A.kind as "team" | "player", game: A.game }
    : { kind: "any" };
  const [colA, colB] = colours(A?.side, B?.side);
  const style = { "--ca": colA, "--cb": colB } as CSSProperties;
  const matchesA = finishedOf(atlas, groundOf(atlas, ca)).filter((m) => !m.veiled);
  const matchesB = finishedOf(atlas, groundOf(atlas, cb)).filter((m) => !m.veiled);
  const lane = A && B && !teams && !chess ? laneMeetings(matchesA, A.id, B.id) : ([] as LaneGame[]);
  const met = allMeetings(atlas, meetings, A?.id, B?.id);
  const tally: Tally | undefined =
    A && B
      ? teams || chess
        ? tallyOf(met)
        : {
            n: lane.length,
            a: lane.filter((g) => g.won === 0).length,
            b: lane.filter((g) => g.won === 1).length,
            unit: lane.length === 1 ? "game" : "games",
          }
      : undefined;
  if (tally && (teams || chess)) tally.unit = tally.n === 1 ? "meeting" : "meetings";
  const pick = (o: Option) =>
    o.kind === "organization"
      ? choose({ a: o.id, k: "org" })
      : !A
        ? choose({ a: o.id })
        : choose({ a: A.id, b: o.id });
  const suggest = suggestionsFor(atlas, A, ca);

  return (
    <div className="bx-cmp" style={style}>
      <Back />
      <Card
        style={style}
        A={A}
        B={B}
        tally={tally}
        hide={hidden}
        onSwap={A && B ? () => choose({ a: B.id, b: A.id }) : undefined}
        onChangeA={() => choose(B ? { a: B.id } : {})}
        onChangeB={A ? () => choose({ a: A.id }) : undefined}
      />
      {!A || !B ? (
        <Picker
          atlas={atlas}
          mode={mode}
          exclude={[A?.id ?? ""]}
          suggest={suggest}
          onPick={pick}
          title={A ? `Compare ${A.name} with` : "Compare"}
        />
      ) : teams ? (
        <TeamsCompare
          board={board}
          A={A}
          B={B}
          met={met}
          hide={hidden}
          past={[pastA, pastB]}
          ratings={[ratings.get(A.id), ratings.get(B.id)]}
        />
      ) : chess ? (
        <ChessCompare
          board={board}
          A={A}
          B={B}
          met={met}
          hide={hidden}
          fide={[fa.player, fb.player]}
          matches={[matchesA, matchesB]}
        />
      ) : (
        <PlayersCompare
          board={board}
          A={A}
          B={B}
          lane={lane}
          hide={hidden}
          matches={[matchesA, matchesB]}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// The card

interface Tally {
  n: number;
  a: number;
  b: number;
  unit: string;
}

function Card({
  A,
  B,
  tally,
  hide,
  onSwap,
  onChangeA,
  onChangeB,
  extra,
  style,
}: {
  style?: CSSProperties;
  A?: Subject;
  B?: Subject;
  tally?: Tally;
  hide: boolean;
  onSwap?: () => void;
  onChangeA?: () => void;
  onChangeB?: () => void;
  /** Under the sides, beside the tally: for organisations, their games. */
  extra?: [ReactNode, ReactNode];
}) {
  const draws = tally ? tally.n - tally.a - tally.b : 0;
  return (
    <TopCard className="bx-stage bx-cmp-card" style={style}>
      <CardSky />
      <div className="bx-cmp-in">
        <div className="bx-cmp-vs">
          <Slot s={A} onChange={onChangeA} extra={extra?.[0]} />
          {onSwap ? (
            <button
              type="button"
              className="bx-cmp-swap"
              aria-label="Swap sides"
              title="Swap sides"
              onClick={onSwap}
            >
              <ArrowLeftRight size={18} aria-hidden />
            </button>
          ) : (
            <span className="bx-cmp-v" aria-hidden>
              vs
            </span>
          )}
          <Slot s={B} onChange={onChangeB} extra={extra?.[1]} end />
        </div>
        {tally ? (
          tally.n && !hide ? (
            <div className="bx-cmp-tally">
              <b data-s="a" data-on={tally.a > tally.b ? "" : undefined}>
                {tally.a}
              </b>
              <span>
                <em>
                  {tally.n} {tally.unit}
                </em>
                {draws ? <small>{draws} drawn</small> : null}
              </span>
              <b data-s="b" data-on={tally.b > tally.a ? "" : undefined}>
                {tally.b}
              </b>
              <Split a={tally.a} b={tally.b} draw={draws} />
            </div>
          ) : (
            <p className="bx-cmp-none">
              {tally.n ? (
                <>
                  <Later size="s" />
                  {tally.n} {tally.unit}
                </>
              ) : (
                `No ${tally.unit.replace(/^meeting$/, "meetings").replace(/^game$/, "games")} on record`
              )}
            </p>
          )
        ) : null}
      </div>
    </TopCard>
  );
}

/** One side of the card: its mark, its name and what it is; or the place to choose one. */
function Slot({
  s,
  onChange,
  extra,
  end,
}: {
  s?: Subject;
  onChange?: () => void;
  extra?: ReactNode;
  end?: boolean;
}) {
  if (!s)
    return (
      <label htmlFor="bx-cmp-q" className="bx-cmp-slot" data-end={end ? "" : undefined}>
        <span className="bx-cmp-empty" aria-hidden>
          <Plus size={26} />
        </span>
        <b className="bx-cmp-nm" data-quiet="">
          Choose
        </b>
      </label>
    );
  const name = s.to ? (
    <Go to={s.to} className="bx-cmp-nm">
      {s.name}
    </Go>
  ) : (
    <b className="bx-cmp-nm">{s.name}</b>
  );
  return (
    <div className="bx-cmp-slot" data-end={end ? "" : undefined}>
      <Disc side={s.side} size={72} />
      {name}
      {s.line ? <span className="bx-cmp-ln">{s.line}</span> : null}
      {extra}
      {onChange ? (
        <button type="button" className="bx-cmp-chg" onClick={onChange}>
          Change
        </button>
      ) : null}
    </div>
  );
}

/** A bar split between the two by their share, draws in the middle. */
function Split({ a, b, draw = 0 }: { a: number; b: number; draw?: number }) {
  const all = a + b + draw;
  if (!all) return null;
  return (
    <span className="bx-cmp-split" aria-hidden>
      {a ? <i data-s="a" style={{ flexGrow: a }} /> : null}
      {draw ? <i data-s="d" style={{ flexGrow: draw }} /> : null}
      {b ? <i data-s="b" style={{ flexGrow: b }} /> : null}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// Rows that set the two against each other

/**
 * One measure of both: the figures on the outside, a bar growing out from the middle for each,
 * the better one in full colour. `lower` where less is better (deaths, a place).
 */
function Duel({
  label,
  a,
  b,
  show = (n) => String(n),
  lower,
  plain,
  sub,
}: {
  label: ReactNode;
  a: number | undefined;
  b: number | undefined;
  show?: (n: number) => ReactNode;
  lower?: boolean;
  /** Not a contest (a year of birth): no bars, no one ahead. */
  plain?: boolean;
  /** Small under each figure: a rank under a rating. */
  sub?: [ReactNode, ReactNode];
}) {
  if (a === undefined && b === undefined) return null;
  const both = a !== undefined && b !== undefined;
  const lead = !both || plain || a === b ? -1 : a! > b! !== !!lower ? 0 : 1;
  const width = (x: number | undefined) => {
    if (x === undefined || plain) return 0;
    const values = [a, b].filter((v): v is number => v !== undefined);
    if (lower) {
      const best = Math.min(...values);
      return x <= 0 ? 1 : Math.max(0.08, best / x);
    }
    const top = Math.max(...values);
    return top <= 0 ? 0 : Math.max(0.04, x / top);
  };
  return (
    <div className="bx-cmp-duel" data-plain={plain ? "" : undefined}>
      <span className="bx-cmp-fig" data-on={lead === 0 ? "" : undefined}>
        <b>{a === undefined ? "–" : show(a)}</b>
        {sub?.[0] ? <small>{sub[0]}</small> : null}
      </span>
      <span className="bx-cmp-mid">
        <small>{label}</small>
        {plain ? null : (
          <span className="bx-cmp-bars" aria-hidden>
            <i
              data-s="a"
              data-on={lead === 0 ? "" : undefined}
              style={{ "--w": width(a) } as CSSProperties}
            />
            <i
              data-s="b"
              data-on={lead === 1 ? "" : undefined}
              style={{ "--w": width(b) } as CSSProperties}
            />
          </span>
        )}
      </span>
      <span className="bx-cmp-fig" data-end="" data-on={lead === 1 ? "" : undefined}>
        <b>{b === undefined ? "–" : show(b)}</b>
        {sub?.[1] ? <small>{sub[1]}</small> : null}
      </span>
    </div>
  );
}

/** A row of the two's last results, mirrored: the latest next to the middle. */
function FormRow({ label, a, b }: { label: string; a: boolean[]; b: boolean[] }) {
  if (!a.length && !b.length) return null;
  const dots = (list: boolean[], s: "a" | "b") =>
    list.map((won, i) => (
      <i key={i} data-s={s} data-on={won ? "" : undefined} aria-label={won ? "Won" : "Lost"} />
    ));
  return (
    <div className="bx-cmp-form">
      <span
        data-s="a"
        role="img"
        aria-label={`${a.filter(Boolean).length} of the last ${a.length} won`}
      >
        {dots(a, "a")}
      </span>
      <small>{label}</small>
      <span
        data-s="b"
        role="img"
        aria-label={`${b.filter(Boolean).length} of the last ${b.length} won`}
      >
        {dots(b, "b")}
      </span>
    </div>
  );
}

/** The two names over a panel of rows, each in its colour, so that no row needs to say whose. */
function Heads({ A, B }: { A: Subject; B: Subject }) {
  return (
    <div className="bx-cmp-heads" aria-hidden>
      <span data-s="a">
        <Disc side={A.side} size={22} />
        {A.side.label}
      </span>
      <span data-s="b">
        {B.side.label}
        <Disc side={B.side} size={22} />
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Head to head

interface Met extends Meeting {
  tier?: Tournament["tier"];
  eventId?: string;
}

function enrich(atlas: Atlas, list: Meeting[]): Met[] {
  return list.map((m) => {
    const match = m.matchId ? atlas.match(m.matchId) : undefined;
    const t = match ? atlas.tournament(match.tournamentId) : undefined;
    return { ...m, ...(t && { tier: t.tier, eventId: t.id }) };
  });
}

/**
 * The meetings whose results the viewer keeps back: `useMeetings` leaves them out, but that they
 * met is no secret, only how it went. Without them a hidden meeting would read as none at all.
 */
function veiledMeetings(atlas: Atlas, a: string | undefined, b: string | undefined): Met[] {
  if (!a || !b) return [];
  return atlas.world.matches
    .filter(
      (m) =>
        m.veiled &&
        m.status === "finished" &&
        m.sides.some((s) => s.competitorId === a) &&
        m.sides.some((s) => s.competitorId === b),
    )
    .map((m) => {
      const t = atlas.tournament(m.tournamentId);
      return {
        matchId: m.id,
        at: m.scheduledAt,
        event: t?.name ?? "",
        score: [],
        ...(t && { tier: t.tier, eventId: t.id }),
      };
    });
}

/** Meetings with their results, and those kept back, the latest first. */
function allMeetings(atlas: Atlas, list: Meeting[], a?: string, b?: string): Met[] {
  return [...enrich(atlas, list), ...veiledMeetings(atlas, a, b)].sort((x, y) =>
    y.at.localeCompare(x.at),
  );
}

function tallyOf(met: Met[]): Tally {
  return {
    n: met.length,
    a: met.filter((m) => m.winner === 0).length,
    b: met.filter((m) => m.winner === 1).length,
    unit: "meetings",
  };
}

/** A figure as chess writes it: halves as ½. */
function half(n: number): string {
  if (n % 1 === 0) return String(n);
  const whole = Math.floor(n);
  return `${whole || ""}½`;
}

function HeadToHead({
  board,
  A,
  B,
  met,
  hide,
  unit,
}: {
  board: Board;
  A: Subject;
  B: Subject;
  met: Met[];
  hide: boolean;
  /** What one part of a series is called: maps, games. Absent where a meeting is one game. */
  unit?: string;
}) {
  const [all, setAll] = useState(false);
  const coverage = useCoverage(A.kind === "team" ? A.game : undefined);
  if (!met.length) return null;
  const since = met.at(-1)!.at.slice(0, 4);
  const reach =
    A.kind === "team" && A.game
      ? gameReachWords(
          board.atlas.discipline(A.game).name,
          coverage,
          new Date(board.now).getUTCFullYear(),
        )
      : "";
  const shown = all ? met : met.slice(0, 6);
  const years = [...new Set(met.map((m) => m.at.slice(0, 4)))].sort().reverse();
  const tiers = (["S", "A", "B", "C", "D"] as const).filter((t) => met.some((m) => m.tier === t));
  const sum = (i: 0 | 1) => met.reduce((s, m) => s + (m.score[i] ?? 0), 0);
  const margin = (m: Met, i: 0 | 1) => (m.score[i] ?? 0) - (m.score[1 - i] ?? 0);
  const biggest = (i: 0 | 1) =>
    met
      .filter((m) => m.winner === i)
      .sort((x, y) => margin(y, i) - margin(x, i) || y.at.localeCompare(x.at))[0];
  const big = [biggest(0), biggest(1)] as const;
  return (
    <>
      <h2 className="bx-h2">
        Head to head
        <small>since {since}</small>
      </h2>
      <div className="bx-panel bx-cmp-pad">
        <Timeline met={met} hide={hide} A={A} B={B} now={board.now} />
      </div>
      {hide ? null : (
        <div className="bx-cmp-grid">
          <div className="bx-panel bx-cmp-pad">
            <Heads A={A} B={B} />
            {unit ? <Duel label={`${upper(unit)} won`} a={sum(0)} b={sum(1)} /> : null}
            {years.map((y) => {
              const of = met.filter((m) => m.at.startsWith(y));
              return (
                <Duel
                  key={y}
                  label={y}
                  a={of.filter((m) => m.winner === 0).length}
                  b={of.filter((m) => m.winner === 1).length}
                />
              );
            })}
          </div>
          <div className="bx-panel bx-cmp-pad">
            <Heads A={A} B={B} />
            {tiers.map((t) => {
              const of = met.filter((m) => m.tier === t);
              return (
                <Duel
                  key={t}
                  label={`${t}-tier`}
                  a={of.filter((m) => m.winner === 0).length}
                  b={of.filter((m) => m.winner === 1).length}
                />
              );
            })}
            {big.some(Boolean) ? (
              <div className="bx-cmp-big">
                {big.map((m, i) => (
                  <span key={i} data-s={i ? "b" : "a"}>
                    <small>Biggest win</small>
                    {m ? (
                      <>
                        <b>
                          {half(m.score[i] ?? 0)}–{half(m.score[1 - i] ?? 0)}
                        </b>
                        <em>
                          {/* The year once, where the event's name does not say it already. */}
                          {m.event && m.event.includes(m.at.slice(0, 4))
                            ? m.event
                            : `${m.event || "–"} ${m.at.slice(0, 4)}`}
                        </em>
                      </>
                    ) : (
                      <b>–</b>
                    )}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      )}
      <h2 className="bx-h2">
        Meetings
        {met.length > 6 ? (
          <More open={all} count={met.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-panel bx-cmp-list">
        {shown.map((m, i) => (
          <MeetingRow
            key={m.matchId ?? `${m.at}-${i}`}
            m={m}
            board={board}
            hide={hide}
            A={A}
            B={B}
          />
        ))}
      </div>
      {reach ? <p className="bx-yr-note">{reach}</p> : null}
    </>
  );
}

function MeetingRow({
  m,
  board,
  hide,
  A,
  B,
}: {
  m: Met;
  board: Board;
  hide: boolean;
  A: Subject;
  B: Subject;
}) {
  const when = m.at.startsWith(year())
    ? board.times.date(m.at)
    : `${board.times.date(m.at)} ${m.at.slice(0, 4)}`;
  const body = (
    <>
      <span className="bx-cmp-mw">
        <b>{m.event || "–"}</b>
        <small>
          {when}
          {m.tier ? <em data-t={m.tier}>{m.tier}-tier</em> : null}
        </small>
      </span>
      {hide ? (
        <Later size="s" />
      ) : (
        <span className="bx-cmp-ms" data-w={m.winner === 0 ? "a" : m.winner === 1 ? "b" : ""}>
          <b data-s="a">{half(m.score[0] ?? 0)}</b>
          <i>–</i>
          <b data-s="b">{half(m.score[1] ?? 0)}</b>
          <small aria-hidden>
            {m.winner === 0 ? A.side.label : m.winner === 1 ? B.side.label : "Draw"}
          </small>
        </span>
      )}
    </>
  );
  return m.matchId ? (
    <Link to="/match/$matchId" params={{ matchId: m.matchId }} className="bx-cmp-mr">
      {body}
    </Link>
  ) : (
    <div className="bx-cmp-mr">{body}</div>
  );
}

/** The width an element is drawn at, kept as it changes. */
function useWidth(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const seen = new ResizeObserver(() => setWidth(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, width];
}

/**
 * Every meeting on a line through the years: the first's wins above it, the second's below, a
 * draw on it. Where results are hidden, only when they met.
 */
function Timeline({
  met,
  hide,
  A,
  B,
  now,
}: {
  met: Met[];
  hide: boolean;
  A: Subject;
  B: Subject;
  now: number;
}) {
  const [ref, width] = useWidth();
  const H = 132;
  const mid = 60;
  const r = 5.5;
  const left = 12;
  const right = 12;
  const first = Date.parse(`${met.at(-1)!.at.slice(0, 4)}-01-01T00:00:00Z`);
  const last = Math.max(now, Date.parse(met[0]!.at));
  const x = (t: number) =>
    left + ((t - first) / Math.max(1, last - first)) * (width - left - right);
  // Dots that would lie on one another climb away from the line.
  const placed: { cx: number; cy: number; s: "a" | "b" | "d" }[] = [];
  const reach = { a: [] as number[], b: [] as number[], d: [] as number[] };
  for (const m of [...met].reverse()) {
    const s = hide || m.winner === undefined ? "d" : m.winner === 0 ? "a" : "b";
    const cx = x(Date.parse(m.at));
    const lane = reach[s];
    let level = lane.findIndex((end) => cx - end >= r * 2 + 1);
    if (level < 0) level = lane.length;
    if (level > 3) level = 3;
    lane[level] = cx;
    const step = level * (r * 2 + 1.5);
    const cy =
      s === "a"
        ? mid - 14 - step
        : s === "b"
          ? mid + 14 + step
          : mid - (s === "d" && hide ? 0 : 0) - step;
    placed.push({ cx, cy, s });
  }
  const years: number[] = [];
  for (let y = new Date(first).getUTCFullYear(); y <= new Date(last).getUTCFullYear(); y++)
    years.push(y);
  const yearX = (y: number) => x(Date.parse(`${y}-01-01T00:00:00Z`));
  const gap = years.length > 1 ? yearX(years[1]!) - yearX(years[0]!) : width;
  const every = Math.max(1, Math.ceil(40 / Math.max(1, gap)));
  return (
    <div ref={ref} className="bx-cmp-tl">
      {width ? (
        <svg
          width={width}
          height={H}
          viewBox={`0 0 ${width} ${H}`}
          role="img"
          aria-label="Meetings over the years"
        >
          <line x1={left} x2={width - right} y1={mid} y2={mid} className="bx-cmp-axis" />
          {years.map((y, i) => (
            <g key={y}>
              <line x1={yearX(y)} x2={yearX(y)} y1={mid - 4} y2={mid + 4} className="bx-cmp-axis" />
              {i % every === 0 ? (
                <text
                  x={Math.min(width - right - 14, yearX(y) + 2)}
                  y={H - 4}
                  className="bx-cmp-tick"
                >
                  {y}
                </text>
              ) : null}
            </g>
          ))}
          {hide ? null : (
            <>
              <circle cx={width - right - 4} cy={8} r={4} className="bx-cmp-dot" data-s="a" />
              <text x={width - right - 13} y={12} textAnchor="end" className="bx-cmp-who">
                {A.side.label}
              </text>
              <circle
                cx={width - right - 4}
                cy={mid + 46}
                r={4}
                className="bx-cmp-dot"
                data-s="b"
              />
              <text x={width - right - 13} y={mid + 50} textAnchor="end" className="bx-cmp-who">
                {B.side.label}
              </text>
            </>
          )}
          {placed.map((p, i) => (
            <circle key={i} cx={p.cx} cy={p.cy} r={r} className="bx-cmp-dot" data-s={p.s} />
          ))}
        </svg>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Teams

interface Result {
  at: string;
  won: boolean;
}

/** A team's series results, the latest first: Kiming's matches, then the store's looked-up past. */
function resultsOf(atlas: Atlas, id: string, past: ReturnType<typeof useHistory>): Result[] {
  const own = atlas
    .matchesFor(id)
    .filter((m) => m.status === "finished" && !m.veiled && m.sides.length === 2)
    .flatMap((m): Result[] => {
      const me = m.sides.findIndex((s) => s.competitorId === id);
      const score = m.games.filter((g) => g.status === "finished" && typeof g.winner === "number");
      if (!score.length) return [];
      const mine = score.filter((g) => g.winner === me).length;
      const theirs = score.length - mine;
      return mine === theirs ? [] : [{ at: m.scheduledAt, won: mine > theirs }];
    });
  const older = past
    .filter((p) => !atlas.match(p.id) && p.won !== undefined)
    .map((p) => ({ at: p.at, won: p.won! }));
  return [...own, ...older].sort((x, y) => y.at.localeCompare(x.at));
}

function TeamsCompare({
  board,
  A,
  B,
  met,
  hide,
  past,
  ratings,
}: {
  board: Board;
  A: Subject;
  B: Subject;
  met: Met[];
  hide: boolean;
  past: [ReturnType<typeof useHistory>, ReturnType<typeof useHistory>];
  ratings: [Rated | undefined, Rated | undefined];
}) {
  const { atlas } = board;
  const game = A.game!;
  const d = atlas.discipline(game);
  const y = year();
  const res = [resultsOf(atlas, A.id, past[0]), resultsOf(atlas, B.id, past[1])] as const;
  const ofYear = res.map((r) => r.filter((x) => x.at.startsWith(y)));
  const wins = ofYear.map((r) => r.filter((x) => x.won).length);
  const losses = ofYear.map((r) => r.filter((x) => !x.won).length);
  const share = (i: number) =>
    wins[i]! + losses[i]! ? wins[i]! / (wins[i]! + losses[i]!) : undefined;
  const rank = [rankOf(atlas, game, A.id), rankOf(atlas, game, B.id)];
  const titles = [A.id, B.id].map(
    (id) => achievements(atlas, id).filter((x) => x.p.rank === 1).length,
  );
  // Maps or games won, in the matches Kiming keeps.
  const parts = [A.id, B.id].map((id) => {
    let won = 0;
    let all = 0;
    for (const m of atlas.matchesFor(id)) {
      if (m.status !== "finished" || m.veiled) continue;
      const me = m.sides.findIndex((s) => s.competitorId === id);
      for (const g of m.games)
        if (g.status === "finished" && typeof g.winner === "number") {
          all++;
          if (g.winner === me) won++;
        }
    }
    return { won, all };
  });
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  // A count that Kiming has only from late in the year says from when, so that a few weeks are
  // not read as the whole year beside another team's.
  const recordOf = (i: number) => {
    const list = ofYear[i]!;
    if (!list.length) return undefined;
    const from = list.at(-1)!.at;
    const late = from.slice(5, 7) > "02";
    return `${wins[i]}–${losses[i]}${late ? ` since ${shortDay(from)}` : ""}`;
  };
  const ra = ratings[0];
  const rb = ratings[1];
  return (
    <>
      <HeadToHead board={board} A={A} B={B} met={met} hide={hide} unit={d.unit.many} />
      <h2 className="bx-h2">Side by side</h2>
      <div className="bx-cmp-grid">
        <div className="bx-panel bx-cmp-pad">
          <Heads A={A} B={B} />
          <Duel
            label={rankingLabel(atlas, game)}
            a={rank[0]}
            b={rank[1]}
            lower
            show={(n) => `#${n}`}
          />
          {hide ? null : (
            <>
              <Duel
                label="Kiming rating"
                a={ra?.rating}
                b={rb?.rating}
                show={(n) => Math.round(n)}
                sub={[ra?.rank ? `#${ra.rank}` : undefined, rb?.rank ? `#${rb.rank}` : undefined]}
              />
              <Duel
                label={`Matches in ${y}`}
                a={share(0)}
                b={share(1)}
                show={(n) => `${Math.round(n * 100)}%`}
                sub={[recordOf(0), recordOf(1)]}
              />
              <Duel
                label={`${upper(d.unit.many)} won`}
                a={parts[0]!.all ? parts[0]!.won / parts[0]!.all : undefined}
                b={parts[1]!.all ? parts[1]!.won / parts[1]!.all : undefined}
                show={pct}
                sub={[
                  parts[0]!.all ? `${parts[0]!.won}–${parts[0]!.all - parts[0]!.won}` : undefined,
                  parts[1]!.all ? `${parts[1]!.won}–${parts[1]!.all - parts[1]!.won}` : undefined,
                ]}
              />
              {titles[0] || titles[1] ? (
                <Duel label="Events won" a={titles[0]} b={titles[1]} />
              ) : null}
              <FormRow
                label="Last 10"
                a={res[0].slice(0, 10).map((r) => r.won)}
                b={res[1].slice(0, 10).map((r) => r.won)}
              />
            </>
          )}
        </div>
        {hide ? null : (
          <div className="bx-panel bx-cmp-pad">
            <h3 className="bx-cmp-h3">{y}</h3>
            <Run
              series={[
                { s: "a", label: A.side.label, list: [...ofYear[0]!].reverse() },
                { s: "b", label: B.side.label, list: [...ofYear[1]!].reverse() },
              ]}
              year={Number(y)}
            />
          </div>
        )}
      </div>
      <div className="bx-cmp-grid">
        <div>
          <Lineups board={board} A={A} B={B} hide={hide} />
        </div>
        {hide ? null : (
          <div>
            <BothEvents board={board} A={A} B={B} />
          </div>
        )}
      </div>
    </>
  );
}

/**
 * The year as a walk: up a step for each series won, down for each lost, both teams on one
 * scale. Where each ends says the year's balance.
 */
function Run({
  series,
  year: y,
}: {
  series: { s: "a" | "b"; label: string; list: Result[] }[];
  year: number;
}) {
  const [ref, width] = useWidth();
  const H = 170;
  const top = 14;
  const bottom = 22;
  const right = 40;
  const left = 6;
  const start = Date.parse(`${y}-01-01T00:00:00Z`);
  const end = Date.parse(`${y + 1}-01-01T00:00:00Z`);
  const walks = series.map((w) => {
    let v = 0;
    return {
      ...w,
      // A walk begins where Kiming's record of it begins, not on the first of January.
      pts: [
        { t: w.list[0] ? Math.max(start, Date.parse(w.list[0].at) - 86_400_000) : start, v: 0 },
        ...w.list.map((r) => ({ t: Date.parse(r.at), v: (v += r.won ? 1 : -1) })),
      ],
    };
  });
  if (!walks.some((w) => w.pts.length > 1))
    return <p className="bx-cmp-quiet">No results this year</p>;
  const all = walks.flatMap((w) => w.pts.map((p) => p.v));
  const hi = Math.max(1, ...all);
  const lo = Math.min(-1, ...all);
  const X = (t: number) => left + ((t - start) / (end - start)) * (width - left - right);
  const Y = (v: number) => top + ((hi - v) / (hi - lo)) * (H - top - bottom);
  const months = "JFMAMJJASOND".split("");
  return (
    <div ref={ref} className="bx-cmp-run">
      {width ? (
        <svg
          width={width}
          height={H}
          viewBox={`0 0 ${width} ${H}`}
          role="img"
          aria-label="Wins less losses through the year"
        >
          <line x1={left} x2={width - right} y1={Y(0)} y2={Y(0)} className="bx-cmp-axis" />
          {months.map((m, i) => (
            <text
              key={i}
              x={X(Date.UTC(y, i, 15))}
              y={H - 4}
              textAnchor="middle"
              className="bx-cmp-tick"
            >
              {m}
            </text>
          ))}
          {walks.map((w) => {
            const d = w.pts
              .map((p, i) => {
                const px = X(p.t).toFixed(1);
                // A step: along at the old level, then up or down on the day.
                if (i === 0) return `M${px},${Y(p.v).toFixed(1)}`;
                return `H${px}V${Y(p.v).toFixed(1)}`;
              })
              .join("");
            const lastPt = w.pts.at(-1)!;
            return (
              <g key={w.s}>
                <path d={d} className="bx-cmp-walk" data-s={w.s} />
                <circle
                  cx={X(lastPt.t)}
                  cy={Y(lastPt.v)}
                  r={4}
                  className="bx-cmp-dot"
                  data-s={w.s}
                />
                <text x={X(lastPt.t) + 8} y={Y(lastPt.v) + 4} className="bx-cmp-end" data-s={w.s}>
                  {lastPt.v > 0 ? `+${lastPt.v}` : lastPt.v}
                </text>
              </g>
            );
          })}
        </svg>
      ) : null}
    </div>
  );
}

const POSITIONS = ["top", "jungle", "mid", "bot", "support"];

/** The two line-ups, position against position where the game has positions (League). */
function Lineups({ board, A, B, hide }: { board: Board; A: Subject; B: Subject; hide: boolean }) {
  const { atlas } = board;
  const game = A.game!;
  const sides = [A.id, B.id].map((id) => {
    const matches = atlas.matchesFor(id);
    return { id, matches, playing: lineupOf(atlas.roster(id), matches).playing };
  });
  if (!sides.some((s) => s.playing.length)) return null;
  const person = (i: number, p: (typeof sides)[number]["playing"][number] | undefined) => {
    if (!p) return <span className="bx-cmp-lp" data-end={i ? "" : undefined} />;
    const form = hide ? undefined : formFor(sides[i]!.matches, p.player.id, game);
    return (
      <Go
        to={{ kind: "player", id: p.player.id }}
        className="bx-cmp-lp"
        data-end={i ? "" : undefined}
      >
        <Disc side={memberOf(atlas, p.player.id, sides[i]!.id)} size={34} />
        <span>
          <b>{p.player.handle}</b>
          {form ? <small data-p={form.provisional ? "" : undefined}>{form.value}</small> : null}
        </span>
      </Go>
    );
  };
  const byRole = game === "lol";
  const rows: [ReactNode, ReactNode, ReactNode][] = byRole
    ? POSITIONS.map((pos) => {
        const at = (s: (typeof sides)[number]) =>
          s.playing.find((p) => positionOf(p.stint.role) === pos);
        return [
          person(0, at(sides[0]!)),
          <Role key="r" role={pos} bare />,
          person(1, at(sides[1]!)),
        ];
      })
    : Array.from(
        { length: Math.max(sides[0]!.playing.length, sides[1]!.playing.length) },
        (_, i) => [
          person(0, sides[0]!.playing[i]),
          <span key="r" />,
          person(1, sides[1]!.playing[i]),
        ],
      );
  return (
    <>
      <h2 className="bx-h2">Line-ups</h2>
      <div className="bx-panel bx-cmp-pad">
        <Heads A={A} B={B} />
        {rows.map(([x, mid, y], i) => (
          <div key={i} className="bx-cmp-lu" data-role={byRole ? "" : undefined}>
            {x}
            <span className="bx-cmp-lr">{mid}</span>
            {y}
          </div>
        ))}
      </div>
    </>
  );
}

/** The events both played that Kiming has, and how each did there. */
function BothEvents({ board, A, B }: { board: Board; A: Subject; B: Subject }) {
  const { atlas } = board;
  const game = A.game!;
  const la = eventsOf(board, A.id, game, atlas.matchesFor(A.id));
  const lb = eventsOf(board, B.id, game, atlas.matchesFor(B.id));
  const both = la.flatMap((x) => {
    const y = lb.find((e) => e.t.id === x.t.id);
    return y ? [[x, y] as const] : [];
  });
  if (!both.length) return null;
  const out = (e: EventLine, end?: boolean) => (
    <span className="bx-cmp-eo" data-end={end ? "" : undefined} data-k={e.kind}>
      <b>
        {e.kind === "won" ? <Trophy size={15} aria-hidden /> : null}
        {e.big || "–"}
      </b>
      {e.small ? <small>{e.small}</small> : null}
    </span>
  );
  return (
    <>
      <h2 className="bx-h2">Where both played</h2>
      <div className="bx-panel bx-cmp-pad">
        <Heads A={A} B={B} />
        {both.map(([x, y]) => (
          <Go key={x.t.id} to={{ kind: "tournament", id: x.t.id }} className="bx-cmp-ev">
            {out(x)}
            <span className="bx-cmp-en">
              <EventFace image={x.t.image} game={x.t.discipline} size={26} />
              <b>{x.t.name}</b>
            </span>
            {out(y, true)}
          </Go>
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Players of team games

interface LaneGame {
  match: Match;
  game: GameResult;
  a: PlayerLine;
  b: PlayerLine;
  won?: 0 | 1;
}

/** The games in which the two played on opposite sides, the latest first. */
function laneMeetings(matches: Match[], a: string, b: string): LaneGame[] {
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

/** A player's lines added up, by game, over the matches at hand. */
function statsOf(matches: Match[], id: string) {
  let games = 0;
  let won = 0;
  let kills = 0;
  let deaths = 0;
  let assists = 0;
  let share = 0;
  let shareGames = 0;
  let minutes = 0;
  let cs = 0;
  let gold = 0;
  let damage = 0;
  let goals = 0;
  let saves = 0;
  let shots = 0;
  let score = 0;
  let rlGames = 0;
  let adr = 0;
  let adrGames = 0;
  let rating = 0;
  let ratingGames = 0;
  const pool = new Map<string, { games: number; won: number; key?: string; patch?: string }>();
  for (const m of matches)
    for (const g of m.games) {
      if (g.status !== "finished") continue;
      const line = g.lines?.find((l) => l.playerId === id);
      if (!line) continue;
      games++;
      if (g.winner === line.side) won++;
      kills += line.kills;
      deaths += line.deaths;
      assists += line.assists;
      const team = (g.lines ?? [])
        .filter((l) => l.side === line.side)
        .reduce((s, l) => s + l.kills, 0);
      if (team > 0) {
        share += (line.kills + line.assists) / team;
        shareGames++;
      }
      if (g.clock && line.cs !== undefined && line.gold !== undefined) {
        minutes += g.clock / 60;
        cs += line.cs;
        gold += line.gold;
        damage += line.damage ?? 0;
      }
      if (line.goals !== undefined) {
        rlGames++;
        goals += line.goals;
        saves += line.saves ?? 0;
        shots += line.shots ?? 0;
        score += line.score ?? 0;
      }
      if (line.adr !== undefined) {
        adr += line.adr;
        adrGames++;
      }
      if (line.rating !== undefined) {
        rating += line.rating;
        ratingGames++;
      }
      if (line.champion) {
        const pick = g.draft?.picks[line.side]?.find((c) => c.name === line.champion);
        const was = pool.get(line.champion) ?? { games: 0, won: 0 };
        pool.set(line.champion, {
          games: was.games + 1,
          won: was.won + (g.winner === line.side ? 1 : 0),
          key: was.key ?? pick?.key,
          patch: was.patch ?? g.draft?.patch,
        });
      }
    }
  if (!games) return undefined;
  const per = (n: number) => n / games;
  return {
    games,
    won,
    kda: (kills + assists) / Math.max(1, deaths),
    kills: per(kills),
    deaths: per(deaths),
    assists: per(assists),
    kp: shareGames ? share / shareGames : undefined,
    csm: minutes ? cs / minutes : undefined,
    gpm: minutes ? gold / minutes : undefined,
    dpm: minutes && damage ? damage / minutes : undefined,
    goals: rlGames ? goals / rlGames : undefined,
    saves: rlGames ? saves / rlGames : undefined,
    shots: rlGames ? shots / rlGames : undefined,
    score: rlGames && score ? score / rlGames : undefined,
    adr: adrGames ? adr / adrGames : undefined,
    rating: ratingGames ? rating / ratingGames : undefined,
    pool: [...pool.entries()]
      .map(([name, p]) => ({ name, ...p }))
      .sort((x, y) => y.games - x.games || y.won - x.won)
      .slice(0, 5),
  };
}

const one = (n: number) => n.toFixed(1);
const upper = (word: string) => word.slice(0, 1).toUpperCase() + word.slice(1);
const SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
/** "3 Nov": the day a count begins, where it begins later than the year. */
const shortDay = (at: string) => SHORT.format(new Date(at));
const whole = (n: number) => Math.round(n).toLocaleString("en");

function PlayersCompare({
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
  const sa = statsOf(matches[0], A.id);
  const sb = statsOf(matches[1], B.id);
  const fa = playerForm(matches[0], A.id, game);
  const fb = playerForm(matches[1], B.id, game);
  const [all, setAll] = useState(false);
  const lol = game === "lol";
  if (hide)
    return (
      <p className="bx-quiet">
        <Later size="s" /> Results are hidden for these players
      </p>
    );
  if (!sa && !sb)
    return <p className="bx-quiet">Kiming has no games of either with their own lines yet</p>;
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
      <h2 className="bx-h2">
        Side by side
        <small>
          {sa?.games ?? 0} and {sb?.games ?? 0} games
        </small>
      </h2>
      <div className="bx-cmp-grid">
        <div className="bx-panel bx-cmp-pad">
          <Heads A={A} B={B} />
          <Duel label="Form" a={fa?.rating} b={fb?.rating} show={(n) => n.toFixed(2)} />
          <Duel
            label="Games won"
            {...pair((s) => s.won / s.games)}
            show={(n) => `${Math.round(n * 100)}%`}
            sub={[
              sa ? `${sa.won}–${sa.games - sa.won}` : undefined,
              sb ? `${sb.won}–${sb.games - sb.won}` : undefined,
            ]}
          />
          {sa?.rating !== undefined || sb?.rating !== undefined ? (
            <Duel label="Rating" {...pair((s) => s.rating)} show={(n) => n.toFixed(2)} />
          ) : null}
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
              <Duel label="Kills a game" {...pair((s) => s.kills)} show={one} />
              <Duel label="Deaths a game" {...pair((s) => s.deaths)} show={one} lower />
              <Duel label="Assists a game" {...pair((s) => s.assists)} show={one} />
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
          {fa?.recent.length || fb?.recent.length ? (
            <div className="bx-panel bx-cmp-pad">
              <h3 className="bx-cmp-h3">Form, game by game</h3>
              <FormLines
                a={[...(fa?.recent ?? [])].reverse()}
                b={[...(fb?.recent ?? [])].reverse()}
              />
            </div>
          ) : null}
          {lol && (sa?.pool.length || sb?.pool.length) ? (
            <div className="bx-panel bx-cmp-pad bx-cmp-pools">
              <h3 className="bx-cmp-h3">Champions</h3>
              <div>
                {[sa, sb].map((s, i) => (
                  <span key={i} className="bx-cmp-pool" data-end={i ? "" : undefined}>
                    {(s?.pool ?? []).map((c) => (
                      <span key={c.name} title={`${c.name}: ${c.won} of ${c.games} won`}>
                        <Champ champion={{ name: c.name, key: c.key }} patch={c.patch} size={34} />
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

/** The scores of each one's latest games as two lines, 1.00 (level) drawn across. */
function FormLines({ a, b }: { a: number[]; b: number[] }) {
  const [ref, width] = useWidth();
  const H = 150;
  const pad = 14;
  const right = 40;
  const all = [...a, ...b, 1];
  const hi = Math.max(...all) + 0.1;
  const lo = Math.min(...all) - 0.1;
  const n = Math.max(a.length, b.length, 2);
  const X = (i: number, len: number) => pad + ((i + (n - len)) / (n - 1)) * (width - pad - right);
  const Y = (v: number) => pad + ((hi - v) / (hi - lo)) * (H - pad * 2);
  return (
    <div ref={ref} className="bx-cmp-run">
      {width ? (
        <svg
          width={width}
          height={H}
          viewBox={`0 0 ${width} ${H}`}
          role="img"
          aria-label="Form over the latest games"
        >
          <line
            x1={pad}
            x2={width - right}
            y1={Y(1)}
            y2={Y(1)}
            className="bx-cmp-axis"
            data-dash=""
          />
          <text x={width - right + 6} y={Y(1) + 4} className="bx-cmp-tick">
            1.00
          </text>
          {(
            [
              ["a", a],
              ["b", b],
            ] as const
          ).map(([s, list]) =>
            list.length ? (
              <g key={s}>
                <polyline
                  points={list
                    .map((v, i) => `${X(i, list.length).toFixed(1)},${Y(v).toFixed(1)}`)
                    .join(" ")}
                  className="bx-cmp-walk"
                  data-s={s}
                />
                {list.map((v, i) => (
                  <circle
                    key={i}
                    cx={X(i, list.length)}
                    cy={Y(v)}
                    r={3}
                    className="bx-cmp-dot"
                    data-s={s}
                  />
                ))}
              </g>
            ) : null,
          )}
        </svg>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Chess players

function ChessCompare({
  board,
  A,
  B,
  met,
  hide,
  fide,
  matches,
}: {
  board: Board;
  A: Subject;
  B: Subject;
  met: Met[];
  hide: boolean;
  fide: [FidePlayer | null, FidePlayer | null];
  matches: [Match[], Match[]];
}) {
  const { atlas } = board;
  const rating = (i: 0 | 1, label: string) =>
    fide[i]?.ratings.find((r) => r.label === label)?.value;
  const own = [A.id, B.id].map((id) => atlas.player(id));
  const born = [fide[0]?.born, fide[1]?.born];
  // Points from the games Kiming keeps: a win one, a draw a half.
  const scored = ([0, 1] as const).map((i) => {
    const id = i ? B.id : A.id;
    let points = 0;
    let games = 0;
    for (const m of matches[i]) {
      const me = m.sides.findIndex((s) => s.competitorId === id);
      if (me < 0 || m.sides.length !== 2) continue;
      for (const g of m.games) {
        if (g.status !== "finished" || g.winner === undefined) continue;
        games++;
        points += g.winner === "draw" ? 0.5 : g.winner === me ? 1 : 0;
      }
    }
    const first = matches[i].at(-1)?.scheduledAt;
    return { points, games, first };
  });
  const firstOf = [scored[0]!.first, scored[1]!.first].filter((x): x is string => !!x).sort()[0];
  const titles = [own[0]?.title ?? fide[0]?.title, own[1]?.title ?? fide[1]?.title];
  return (
    <>
      <HeadToHead board={board} A={A} B={B} met={met} hide={hide} />
      <h2 className="bx-h2">Side by side</h2>
      <div className="bx-panel bx-cmp-pad">
        <Heads A={A} B={B} />
        {titles[0] || titles[1] ? (
          <div className="bx-cmp-duel" data-plain="">
            <span className="bx-cmp-fig">
              <b>{titles[0] ?? "–"}</b>
            </span>
            <span className="bx-cmp-mid">
              <small>Title</small>
            </span>
            <span className="bx-cmp-fig" data-end="">
              <b>{titles[1] ?? "–"}</b>
            </span>
          </div>
        ) : null}
        <Duel label="Classical" a={rating(0, "Classical")} b={rating(1, "Classical")} />
        <Duel label="Rapid" a={rating(0, "Rapid")} b={rating(1, "Rapid")} />
        <Duel label="Blitz" a={rating(0, "Blitz")} b={rating(1, "Blitz")} />
        <Duel label="Born" a={born[0]} b={born[1]} plain />
        {hide ? null : (
          <Duel
            label={firstOf ? `Score since ${shortDay(firstOf)}` : "Score"}
            a={scored[0]!.games ? scored[0]!.points / scored[0]!.games : undefined}
            b={scored[1]!.games ? scored[1]!.points / scored[1]!.games : undefined}
            show={(n) => `${Math.round(n * 100)}%`}
            sub={[
              scored[0]!.games ? `${half(scored[0]!.points)}/${scored[0]!.games}` : undefined,
              scored[1]!.games ? `${half(scored[1]!.points)}/${scored[1]!.games}` : undefined,
            ]}
          />
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Organisations

/** One Club Championship and where each of the two stands in it. */
interface CupRow {
  season: string;
  name: string;
  lines: [ClubLine | undefined, ClubLine | undefined];
  finals: [
    { rank: number; prize: number } | undefined,
    { rank: number; prize: number } | undefined,
  ];
}

function useCupRows(atlas: Atlas, now: number, orgs: [Org | undefined, Org | undefined]): CupRow[] {
  const book = useSeasonBook();
  const seasons = useMemo(() => (book ?? []).filter((s) => s.clubs), [book]);
  const read = useSeasons(atlas, seasons, now);
  return useMemo(
    () =>
      read.reads.flatMap((r): CupRow[] => {
        const rules = r.season.clubs!;
        const table = clubTable(r, read.atlas);
        const lineOf = (org: Org | undefined) =>
          org
            ? table.find((l) => l.key === org.id || answersTo(org, l.name) || answersTo(org, l.key))
            : undefined;
        const finalOf = (org: Org | undefined, line: ClubLine | undefined) =>
          org ? (rules.final?.find((f) => answersTo(org, f.club)) ?? line?.final) : undefined;
        const lines = [lineOf(orgs[0]), lineOf(orgs[1])] as [
          ClubLine | undefined,
          ClubLine | undefined,
        ];
        const finals = [finalOf(orgs[0], lines[0]), finalOf(orgs[1], lines[1])] as CupRow["finals"];
        if (!lines.some(Boolean) && !finals.some(Boolean)) return [];
        return [{ season: r.season.id, name: r.season.name, lines, finals }];
      }),
    [read.reads, read.atlas, orgs],
  );
}

const GAMES: DisciplineId[] = [
  "cs2",
  "lol",
  "valorant",
  "dota2",
  "r6siege",
  "rocket-league",
  "trackmania",
  "chess",
];

/** Where a team stands: Valve's world ranking, or Kiming's place. */
function placeOf(atlas: Atlas, team: Team, rating: Rated | undefined) {
  const world = rankOf(atlas, team.discipline, team.id);
  return { world, kiming: rating?.rank };
}

function OrgCompare({ a, b }: { a?: string; b?: string }) {
  const base = useBoard();
  const first = useOrgWorld(base.atlas, a);
  const second = useOrgWorld(first.atlas, b);
  const atlas = second.atlas;
  const orgA = a ? orgById(atlas, a) : undefined;
  const orgB = b ? orgById(atlas, b) : undefined;
  const teamsA = useMemo(() => (orgA ? teamsOf(atlas, orgA) : []), [atlas, orgA]);
  const teamsB = useMemo(() => (orgB ? teamsOf(atlas, orgB) : []), [atlas, orgB]);
  const ratings = useRatings(
    useMemo(() => [...teamsA, ...teamsB].map((t) => t.id), [teamsA, teamsB]),
  );
  const orgs = useMemo(() => [orgA, orgB] as [Org | undefined, Org | undefined], [orgA, orgB]);
  const cups = useCupRows(atlas, base.now, orgs);
  // Their teams of one game against each other: one pair for each game, always five asks, so
  // that the hooks stay in order; a game without a pair asks nothing.
  const pairs = GAMES.map((g) => {
    const x = teamsA.find((t) => t.discipline === g);
    const y = teamsB.find((t) => t.discipline === g);
    return x && y ? ([x, y] as const) : undefined;
  });
  const m0 = useMeetings(atlas, pairs[0]?.[0].id ?? null, pairs[0]?.[1].id ?? null);
  const m1 = useMeetings(atlas, pairs[1]?.[0].id ?? null, pairs[1]?.[1].id ?? null);
  const m2 = useMeetings(atlas, pairs[2]?.[0].id ?? null, pairs[2]?.[1].id ?? null);
  const m3 = useMeetings(atlas, pairs[3]?.[0].id ?? null, pairs[3]?.[1].id ?? null);
  const m4 = useMeetings(atlas, pairs[4]?.[0].id ?? null, pairs[4]?.[1].id ?? null);
  const prefs = usePrefs();
  const choose = useChoose();
  if ((a && !orgA && (first.loading || base.loading)) || (b && !orgB && second.loading))
    return <Waiting inner at="compare" />;
  const side = (org: Org | undefined, teams: Team[]): Subject | undefined =>
    org
      ? {
          id: org.id,
          kind: "organization",
          name: org.name,
          side: orgSide(atlas, org, teams),
          to: { kind: "organization", id: org.id },
        }
      : undefined;
  const A = side(orgA, teamsA);
  const B = side(orgB, teamsB);
  const [colA, colB] = colours(A?.side, B?.side);
  const withheld = withheldOf(atlas);
  const all = [...teamsA, ...teamsB].map((t) => t.id);
  const hiding =
    prefs.scores === "all" ||
    all.some(
      (id) => withheld.has(id) || (prefs.scores === "followed" && atlas.followsCompetitor(id)),
    );
  const byGame = [m0, m1, m2, m3, m4].map((list, i) => ({
    game: GAMES[i]!,
    pair: pairs[i],
    met: allMeetings(atlas, list, pairs[i]?.[0].id, pairs[i]?.[1].id),
  }));
  const met = byGame.flatMap((g) => g.met);
  const hide = hiding || met.some((m) => !m.score.length);
  const tally: Tally | undefined =
    A && B ? { ...tallyOf(met), unit: met.length === 1 ? "meeting" : "meetings" } : undefined;
  const chips = (teams: Team[]) =>
    teams.length ? (
      <span className="bx-cmp-games">
        {[...new Set(teams.map((t) => atlas.discipline(t.discipline).short))].map((g) => (
          <em key={g}>{g}</em>
        ))}
      </span>
    ) : null;
  const titles = [teamsA, teamsB].map((ts) =>
    ts.reduce((n, t) => n + achievements(atlas, t.id).filter((x) => x.p.rank === 1).length, 0),
  );
  const games = GAMES.filter(
    (g) => teamsA.some((t) => t.discipline === g) || teamsB.some((t) => t.discipline === g),
  );
  const suggest = orgSuggestions(atlas, orgA);

  const style = { "--ca": colA, "--cb": colB } as CSSProperties;
  return (
    <div className="bx-cmp" style={style}>
      <Back />
      <Card
        style={style}
        A={A}
        B={B}
        tally={tally}
        hide={hide}
        extra={[chips(teamsA), chips(teamsB)]}
        onSwap={A && B ? () => choose({ a: B.id, b: A.id, k: "org" }) : undefined}
        onChangeA={() => choose(B ? { a: B.id, k: "org" } : { k: "org" })}
        onChangeB={A ? () => choose({ a: A.id, k: "org" }) : undefined}
      />
      {!A || !B ? (
        <Picker
          atlas={atlas}
          mode={{ kind: "organization" }}
          exclude={[A?.id ?? ""]}
          suggest={suggest}
          onPick={(o) => choose(A ? { a: A.id, b: o.id, k: "org" } : { a: o.id, k: "org" })}
          title={A ? `Compare ${A.name} with` : "Compare organisations"}
        />
      ) : (
        <>
          <div className="bx-cmp-grid">
            <div>
              <h2 className="bx-h2">
                Game by game
                <small>{games.length} games</small>
              </h2>
              <div className="bx-panel bx-cmp-pad">
                <Heads A={A} B={B} />
                {games.map((g) => {
                  const x = teamsA.find((t) => t.discipline === g);
                  const y = teamsB.find((t) => t.discipline === g);
                  const px = x ? placeOf(atlas, x, ratings.get(x.id)) : undefined;
                  const py = y ? placeOf(atlas, y, ratings.get(y.id)) : undefined;
                  // One system for both, so that the places can be set against each other.
                  const world = px?.world !== undefined || py?.world !== undefined;
                  const nx = world ? px?.world : px?.kiming;
                  const ny = world ? py?.world : py?.kiming;
                  const pm = byGame.find((b) => b.game === g)!;
                  return (
                    <div key={g} className="bx-cmp-og">
                      <OrgTeam team={x} atlas={atlas} />
                      <Duel
                        label={
                          <>
                            {atlas.discipline(g).name}
                            <span className="bx-cmp-sys">
                              {world ? rankingLabel(atlas, g) : nx || ny ? "Kiming rating" : ""}
                            </span>
                          </>
                        }
                        a={nx}
                        b={ny}
                        lower
                        show={(n) => `#${n}`}
                      />
                      <OrgTeam team={y} atlas={atlas} end />
                      {pm.met.length && !hide ? (
                        <span className="bx-cmp-ogm">
                          <b data-s="a">{pm.met.filter((m) => m.winner === 0).length}</b>
                          <small>
                            {pm.met.length} {pm.met.length === 1 ? "meeting" : "meetings"}
                          </small>
                          <b data-s="b">{pm.met.filter((m) => m.winner === 1).length}</b>
                        </span>
                      ) : null}
                    </div>
                  );
                })}
                {hide ? null : titles[0] || titles[1] ? (
                  <Duel label="Events won" a={titles[0]} b={titles[1]} />
                ) : null}
              </div>
            </div>
            {cups.length ? (
              <div>
                <h2 className="bx-h2">Club Championship</h2>
                <div className="bx-panel bx-cmp-pad">
                  <Heads A={A} B={B} />
                  {cups.map((c) => (
                    <Link
                      key={c.season}
                      to="/season/$seasonId"
                      params={{ seasonId: c.season }}
                      className="bx-cmp-cup"
                    >
                      <Duel
                        label={c.name.replace(/^Esports World Cup/, "EWC")}
                        a={c.finals[0]?.rank}
                        b={c.finals[1]?.rank}
                        lower
                        show={(n) => ordinal(n)}
                        sub={[
                          c.lines[0] ? `${c.lines[0].points.toLocaleString("en")} pts` : undefined,
                          c.lines[1] ? `${c.lines[1].points.toLocaleString("en")} pts` : undefined,
                        ]}
                      />
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
          {met.length ? (
            <HeadToHeadList board={{ ...base, atlas }} A={A} B={B} met={met} hide={hide} />
          ) : null}
        </>
      )}
    </div>
  );
}

/** The meetings of two organisations' teams, every game together, the latest first. */
function HeadToHeadList({
  board,
  A,
  B,
  met,
  hide,
}: {
  board: Board;
  A: Subject;
  B: Subject;
  met: Met[];
  hide: boolean;
}) {
  const [all, setAll] = useState(false);
  const list = [...met].sort((x, y) => y.at.localeCompare(x.at));
  const shown = all ? list : list.slice(0, 6);
  return (
    <>
      <h2 className="bx-h2">
        Head to head
        {list.length > 6 ? (
          <More open={all} count={list.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-panel bx-cmp-pad">
        <Timeline met={list} hide={hide} A={A} B={B} now={board.now} />
      </div>
      <div className="bx-panel bx-cmp-list" style={{ marginTop: 12 }}>
        {shown.map((m, i) => (
          <MeetingRow
            key={m.matchId ?? `${m.at}-${i}`}
            m={m}
            board={board}
            hide={hide}
            A={A}
            B={B}
          />
        ))}
      </div>
    </>
  );
}

function OrgTeam({ team, atlas, end }: { team?: Team; atlas: Atlas; end?: boolean }) {
  if (!team) return <span className="bx-cmp-ot" data-end={end ? "" : undefined} />;
  return (
    <Go to={{ kind: "team", id: team.id }} className="bx-cmp-ot" data-k={end ? "end" : undefined}>
      <Disc side={sideOf(atlas, team.id)} size={28} />
      <span>{team.name}</span>
    </Go>
  );
}

// ---------------------------------------------------------------------------------------------
// Choosing a side

interface Option {
  id: string;
  kind: Kind;
  name: string;
  line: string;
  side: SideView;
}

function optionOf(atlas: Atlas, c: Competitor): Option {
  const d = atlas.discipline(c.discipline);
  if (c.kind === "team")
    return { id: c.id, kind: "team", name: c.name, line: d.name, side: sideOf(atlas, c.id) };
  const team = atlas.team(
    atlas.world.stints.find((s) => s.playerId === c.id && !s.to)?.teamId ?? "",
  );
  return {
    id: c.id,
    kind: "player",
    name: c.handle,
    line: [c.name, team?.name ?? d.name].filter(Boolean).join(", "),
    side: sideOf(atlas, c.id),
  };
}

function orgOption(atlas: Atlas, org: Org): Option {
  const teams = teamsOf(atlas, org);
  const games = [...new Set(teams.map((t) => atlas.discipline(t.discipline).short))];
  return {
    id: org.id,
    kind: "organization",
    name: org.name,
    line: games.length ? games.join(", ") : "Organisation",
    side: orgSide(atlas, org, teams),
  };
}

/** Who to offer before anything is typed: those the first has met lately, then the best. */
function suggestionsFor(atlas: Atlas, A: Subject | undefined, c: Competitor | undefined): Option[] {
  const out = new Map<string, Option>();
  const add = (id: string | null | undefined) => {
    if (!id || id === A?.id || out.has(id)) return;
    const found = atlas.competitor(id);
    if (found && (!c || (found.kind === c.kind && found.discipline === c.discipline)))
      out.set(id, optionOf(atlas, found));
  };
  if (!A || !c) {
    for (const f of atlas.world.follows) if (f.kind === "team" || f.kind === "player") add(f.id);
    return [...out.values()].slice(0, 8);
  }
  const recent = finishedOf(atlas, groundOf(atlas, c));
  if (c.kind === "team" || c.discipline === "chess") {
    for (const m of recent) for (const s of m.sides) add(s.competitorId);
    const ranking = atlas.world.rankings.find((r) => r.discipline === c.discipline);
    for (const e of ranking?.entries.slice(0, 10) ?? []) add(e.competitorId);
  } else {
    // A player of a team game: those in the same position in the teams faced lately.
    const pos = positionOf(
      atlas.world.stints.find((s) => s.playerId === c.id && !s.to)?.role ?? c.role,
    );
    const teams = groundOf(atlas, c).slice(1);
    for (const m of recent)
      for (const s of m.sides) {
        if (!s.competitorId || teams.includes(s.competitorId)) continue;
        for (const r of atlas.roster(s.competitorId))
          if (!pos || positionOf(r.stint.role) === pos) add(r.player.id);
      }
  }
  return [...out.values()].slice(0, 8);
}

function orgSuggestions(atlas: Atlas, A: Org | undefined): Option[] {
  const seen = new Set<string>();
  const out: Option[] = [];
  for (const o of [...atlas.world.organizations, ...CLUB_ORGS]) {
    if (o.id === A?.id || seen.has(o.id)) continue;
    seen.add(o.id);
    out.push(orgOption(atlas, o));
  }
  return out.slice(0, 8);
}

/** How well a name answers what was typed: 0 best, 3 not at all. */
function score(words: string, typed: string): number {
  if (words.startsWith(typed)) return 0;
  if (words.includes(` ${typed}`)) return 1;
  if (words.includes(typed)) return 2;
  return 3;
}

/**
 * The search for the other side, in the page: only what can be compared with the first (a
 * team of the same game, a player of the same game, an organisation).
 */
function Picker({
  atlas,
  mode,
  exclude,
  suggest,
  onPick,
  title,
}: {
  atlas: Atlas;
  mode: Mode;
  exclude: string[];
  suggest: Option[];
  onPick: (o: Option) => void;
  title: string;
}) {
  const [query, setQuery] = useState("");
  const typed = fold(query);
  const found = useFound(atlas, query);
  const chessPlayers = mode.kind === "player" && mode.game === "chess";
  const fide = useFideSearch(chessPlayers ? query : "");
  const options = useMemo(() => {
    if (!typed) return suggest;
    const hits: (Option & { rank: number })[] = [];
    if (mode.kind !== "organization")
      for (const c of found.world.competitors) {
        if (exclude.includes(c.id)) continue;
        if (mode.kind !== "any" && (c.kind !== mode.kind || c.discipline !== mode.game)) continue;
        const words = fold(
          c.kind === "team" ? `${c.name} ${c.short}` : `${c.handle} ${c.name ?? ""}`,
        );
        const rank = score(words, typed);
        if (rank < 3) hits.push({ ...optionOf(found, c), rank });
      }
    if (mode.kind === "organization" || mode.kind === "any") {
      const seen = new Set<string>();
      const orgs: Org[] = [...found.world.organizations, ...CLUB_ORGS];
      for (const c of found.world.competitors)
        if (c.kind === "team") {
          const id = orgIdOfTeam(found, c);
          const org = id ? orgById(found, id) : undefined;
          if (org) orgs.push(org);
        }
      for (const o of orgs) {
        if (seen.has(o.id) || exclude.includes(o.id)) continue;
        seen.add(o.id);
        const rank = score(fold(o.name), typed);
        if (rank < 3) hits.push({ ...orgOption(found, o), rank });
      }
    }
    if (chessPlayers)
      for (const p of fide)
        if (!hits.some((h) => h.id === p.id) && !exclude.includes(p.id))
          hits.push({
            id: p.id,
            kind: "player",
            name: p.name,
            line: [p.title, p.ratings[0] && String(p.ratings[0].value)].filter(Boolean).join(" "),
            side: fideSide(p.id, p.name, p),
            rank: 2,
          });
    return hits.sort((x, y) => x.rank - y.rank || x.name.length - y.name.length).slice(0, 10);
  }, [typed, suggest, found, mode, exclude, fide, chessPlayers]);
  const placeholder =
    mode.kind === "organization"
      ? "Organisation"
      : mode.kind === "team"
        ? `${atlas.discipline(mode.game).name} team`
        : mode.kind === "player"
          ? `${atlas.discipline(mode.game).name} player`
          : "Team, player or organisation";
  return (
    <section className="bx-cmp-pick">
      <h2 className="bx-h2">{title}</h2>
      <label className="bx-cmp-inp">
        <SearchIcon size={19} aria-hidden />
        <span className="bx-only">{placeholder}</span>
        <input
          id="bx-cmp-q"
          type="search"
          placeholder={placeholder}
          value={query}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && options[0]) {
              e.preventDefault();
              onPick(options[0]);
            }
          }}
        />
      </label>
      {options.length ? (
        <div className="bx-panel bx-cmp-opts">
          {options.map((o) => (
            <button
              key={`${o.kind}:${o.id}`}
              type="button"
              className="bx-cmp-opt"
              onClick={() => onPick(o)}
            >
              <Disc side={o.side} size={36} />
              <span>
                <b>{o.name}</b>
                <small>{o.line}</small>
              </span>
              <Scale size={17} aria-hidden />
            </button>
          ))}
        </div>
      ) : typed ? (
        <p className="bx-quiet">Nothing found for "{query.trim()}"</p>
      ) : null}
    </section>
  );
}
