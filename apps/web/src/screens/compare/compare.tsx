import {
  type Atlas,
  type Competitor,
  type DisciplineId,
  type GameResult,
  type Match,
  type PlayerLine,
  type Team,
  type Tournament,
  countryName,
  ordinal,
  playerTotals,
} from "@bearing/domain";
import {
  CHESS_LIVE_MODEL,
  type Speed,
  chessChance,
  liveRating,
  ownLive,
  teamChance,
} from "@bearing/domain/predict";
import type { HistoryGame } from "@bearing/domain/chess-history";
import {
  MEASURES,
  type MeasureKey,
  formatMeasure,
  isDifference,
} from "@bearing/domain/performance";
import { type Rated, isPredicted } from "@bearing/domain/rating";
import { CLUB_ORGS, type ClubLine, clubTable } from "@bearing/domain/seasons";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeftRight, Plus, Scale, Search as SearchIcon, Trophy } from "lucide-react";
import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type FidePlayer, useFidePlayer, useFideSearch } from "~/data/fide";
import { withheldOf } from "~/viewer/hidden-scores";
import { achievements } from "~/view/live";
import { type Performance, usePerformance } from "~/data/performance";
import { useAtHome, useTeamHistory } from "~/data/rosters";
import { useChessLive } from "~/data/live-rating";
import { hintGame, usePlayerHistory } from "~/data/history";
import { type Meeting, useHistory, useMeetings } from "~/data/meetings";
import { archivedMeetings } from "~/parts/chess/meetings";
import { usePrefs } from "~/viewer/prefs";
import { gameReachWords, useCoverage } from "~/data/results";
import { FIRST, useRatings, useRatingsOf, useTopRatings } from "~/data/ratings";
import { useSeasonBook, useSeasons } from "~/data/seasons";
import { useArchived, useDetailed, useFound } from "~/data/world/archive";
import { useFold } from "~/ui/kept";
import { AboutRatings } from "~/parts/ratings/about";
import { type Board, useBoard } from "~/view/board";
import { fold } from "~/screens/search/finder";
import { longDay } from "~/screens/player/chess-history";
import { Back } from "~/parts/back";
import { Go } from "~/parts/go";
import { fideSide } from "~/screens/schedule/schedule";
import { fieldPlace, memberOf, sideOf, type SideView } from "~/view/side";
import { summarize } from "~/view/match";
import {
  type Org,
  answersTo,
  orgById,
  orgIdOfTeam,
  orgSide,
  teamsOf,
  useOrgWorld,
} from "~/view/orgs";
import { More } from "~/ui/more";
import { CardSky } from "~/ui/sky/sky";
import { type EventLine, eventsOf, plain } from "~/view/past-events";
import { PastEvent } from "~/parts/record/past-event";
import { lineupOf, peopleOf, type Person } from "~/view/lineup";
import { rankOf } from "~/view/ranking-systems";
import { Champ, Role } from "~/parts/marks/champion";
import { positionOf } from "~/view/position";
import { Disc } from "~/parts/marks/disc";
import { EventFace } from "~/parts/marks/event";
import { Later } from "~/parts/score/score";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import { TopCard } from "~/ui/sky/top-card";
import { Waiting } from "~/ui/waiting";
import { rankingLabel } from "~/view/ranking-systems";

/**
 * Two of a kind beside each other: two teams or two players of one game, or two organisations
 * across games. What they did against each other first, as far back as Kiming has it, then
 * what each of them is on its own, side by side. Every figure is counted from what Kiming has;
 * where it has nothing, nothing is drawn. A result the viewer hides is not told here either.
 */

const STAFF = /coach|manager|analyst/i;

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
  children = "Compare",
}: {
  a: string;
  b?: string;
  org?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Link
      to="/compare"
      search={{ a, ...(b && b !== a && { b }), ...(org && { k: "org" as const }) }}
      className={className}
      data-k="quiet"
    >
      <Scale size={17} aria-hidden />
      <span className="bx-pp-fl">{children}</span>
    </Link>
  );
}

export function ComparePage({ a, b: asked, k }: CompareSearch) {
  // One against itself is one chosen, and the other still to choose.
  const b = asked === a ? undefined : asked;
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

/** Who is in a team now. */
type PeopleOf = (team: string) => Person[];

/** The team a player plays for now. */
const teamOf = (atlas: Atlas, id: string) =>
  atlas.team(atlas.world.stints.find((s) => s.playerId === id && !s.to)?.teamId ?? "");

/**
 * The matches a player's figures are counted over: their team's, as on their own page, the one
 * being played with them, so that the page and Compare say the same number.
 */
function linesOf(atlas: Atlas, c: Competitor | undefined): Match[] {
  if (!c) return [];
  const team = c.kind === "player" ? teamOf(atlas, c.id) : undefined;
  return atlas.matchesFor(team?.id ?? c.id).filter((m) => !m.veiled);
}

/** Two players of one team, in words: whose team-mates, and over how many maps Kiming has. */
function matesOf(atlas: Atlas, a: string, b: string): string | undefined {
  const team = teamOf(atlas, a);
  if (!team || teamOf(atlas, b)?.id !== team.id) return undefined;
  let together = 0;
  for (const m of atlas.matchesFor(team.id)) {
    if (m.veiled) continue;
    for (const g of m.games) {
      const la = g.lines?.find((l) => l.playerId === a);
      const lb = g.lines?.find((l) => l.playerId === b);
      if (la && lb && la.side === lb.side) together++;
    }
  }
  const unit = atlas.discipline(team.discipline).unit;
  const word = (together === 1 ? unit.one : unit.many).toLowerCase();
  return together
    ? `Team-mates at ${team.name}, ${together} ${word} together`
    : `Team-mates at ${team.name}`;
}

const TITLE: Record<string, string> = {
  GM: "Grandmaster",
  WGM: "Woman Grandmaster",
  IM: "International Master",
  WIM: "Woman International Master",
  FM: "FIDE Master",
  WFM: "Woman FIDE Master",
  CM: "Candidate Master",
};
/** A chess player's title in words, as the line under the name. */
const titled = (title: string | undefined, game: string) =>
  title ? (TITLE[title] ?? `${game}, ${title}`) : game;

function subjectOf(atlas: Atlas, id: string, fide: FidePlayer | null): Subject | undefined {
  const c = atlas.competitor(id);
  if (!c) {
    if (!fide) return undefined;
    return {
      id,
      kind: "player",
      game: "chess",
      name: fide.name,
      line: titled(fide.title, "Chess"),
      // By the family name in the rows, as a player of Kiming's events is.
      side: { ...fideSide(id, fide.name, fide), label: fide.family },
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
    name: (c.discipline === "chess" && c.name) || c.handle,
    line: team ? team.name : titled(c.title, d.name),
    side: team ? memberOf(atlas, id, team.id) : sideOf(atlas, id),
    to: { kind: "player", id },
  };
}

function PeopleCompare({ a, b }: { a?: string; b?: string }) {
  // The side being changed. Both stay as they are until another is chosen.
  const [changing, setChanging] = useState<0 | 1 | undefined>();
  const base = useBoard();
  const asked = useMemo(() => [a, b].filter((x): x is string => !!x), [a, b]);
  const archived = useArchived(base.atlas, NONE, asked);
  const fa = useFidePlayer(a ?? "");
  const fb = useFidePlayer(b ?? "");
  const first = useAtHome(archived.atlas, a, b);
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
  // League: who is in a team now, as Leaguepedia keeps it and as the teams' pages show it.
  const lol = (x: Competitor | undefined) =>
    x?.discipline !== "lol" ? undefined : x.kind === "team" ? x.id : teamOf(first, x.id)?.id;
  const homeA = useTeamHistory(first, lol(ca));
  const homeB = useTeamHistory(homeA.atlas, lol(cb));
  const squads = new Map([
    [lol(ca), homeA.squad],
    [lol(cb), homeB.squad],
  ]);
  const detailed = useDetailed(homeB.atlas, ids);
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
  // Two chess players: every game between them the archive has.
  const played = usePlayerHistory(chess && A && B ? A.id : "");
  const pastA = useHistory(teams && A ? A.id : undefined);
  const pastB = useHistory(teams && B ? B.id : undefined);
  const { ratings, places: ranked } = useRatingsOf(
    useMemo(() => (teams ? asked : NONE), [teams, asked]),
  );
  // The first places of Kiming's ratings, to offer: the chosen team's game, or with nothing
  // chosen the three games with most to compare. Always three asks, so the hooks stay in order;
  // a game Kiming does not rate asks nothing.
  const offer = !a || !b || changing !== undefined;
  const topA = useTopRatings(
    !offer ? "" : A?.game && !chess && A.game !== "trackmania" ? A.game : a ? "" : "cs2",
    FIRST,
  );
  const topB = useTopRatings(offer && !a ? "lol" : "", FIRST);
  const topC = useTopRatings(offer && !a ? "rocket-league" : "", FIRST);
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
  // The one the other is chosen for: the first, or the second where the first is to be changed
  // or was not found.
  const kept = changing === 0 || !A ? B : A;
  const mode: Mode = kept?.game
    ? { kind: kept.kind as "team" | "player", game: kept.game }
    : { kind: "any" };
  const [colA, colB] = colours(A?.side, B?.side);
  const style = { "--ca": colA, "--cb": colB } as CSSProperties;
  const matchesA = finishedOf(atlas, groundOf(atlas, ca)).filter((m) => !m.veiled);
  const matchesB = finishedOf(atlas, groundOf(atlas, cb)).filter((m) => !m.veiled);
  const lane = A && B && !teams && !chess ? laneMeetings(matchesA, A.id, B.id) : ([] as LaneGame[]);
  // Two of one team have no games against each other; what they have is their games together.
  const mates = A && B && !teams && !chess ? matesOf(atlas, A.id, B.id) : undefined;
  const met = chess
    ? withArchive(allMeetings(atlas, meetings, A?.id, B?.id), played.games, B?.id)
    : allMeetings(atlas, meetings, A?.id, B?.id);
  // Player against player is known only of the matches at hand: with none among them nothing is
  // said, for their teams may have met many times.
  const apart = !teams && !chess && A?.game !== "trackmania" && !lane.length && !mates;
  const tally: Tally | undefined =
    A && B && !apart
      ? teams || chess
        ? tallyOf(met)
        : {
            n: lane.length,
            a: lane.filter((g) => g.won === 0).length,
            b: lane.filter((g) => g.won === 1).length,
            unit: atlas
              .discipline(A.game as DisciplineId)
              .unit[lane.length === 1 ? "one" : "many"].toLowerCase(),
          }
      : undefined;
  // Drivers of one field have no games against each other: who came in ahead is counted.
  if (tally && A && B && A.game === "trackmania") {
    const shared = sharedRaces(board, matchesA, A.id, B.id);
    tally.n = shared.length;
    tally.a = shared.filter((x) => x.places[0] < x.places[1]).length;
    tally.b = shared.length - tally.a;
    tally.unit = shared.length === 1 ? "race" : "races";
  }
  if (tally && teams) tally.unit = tally.n === 1 ? "meeting" : "meetings";
  if (tally && chess) tally.unit = tally.n === 1 ? "game" : "games";
  // None on record can only be said once the archive has answered.
  const unread =
    !chess || !A || !B
      ? undefined
      : played.state === "waiting"
        ? "Looking up their games"
        : played.state === "failed"
          ? "The archive of games did not answer"
          : undefined;
  const pick = (o: Option) => {
    setChanging(undefined);
    if (o.kind === "organization") choose({ a: o.id, k: "org" });
    else if (!A || changing === 0) choose({ a: o.id, ...(B && { b: B.id }) });
    else choose({ a: A.id, b: o.id });
  };
  const top = [...(topA ?? []), ...(topB ?? []), ...(topC ?? [])].filter((r) => !r.kept);
  const people: PeopleOf = (id) => peopleOf(atlas, id, squads.get(id));
  const suggest = suggestionsFor(atlas, A, ca, top, people);
  const places = new Map(top.map((r) => [r.team, r.rank]));

  return (
    <div className="bx-cmp" style={style}>
      <Back />
      <Card
        style={style}
        A={A}
        B={B}
        tally={tally}
        none={mates ?? unread}
        lost={[
          a && !A ? "The one in this link was not found" : undefined,
          b && !B
            ? B0 && A
              ? `${B0.name} cannot be compared with ${A.name}`
              : "The one in this link was not found"
            : undefined,
        ]}
        now={
          A && B && (teams || chess)
            ? atlas
                .live()
                .find(
                  (m) =>
                    m.sides.some((x) => x.competitorId === A.id) &&
                    m.sides.some((x) => x.competitorId === B.id),
                )?.id
            : undefined
        }
        hide={hidden}
        onSwap={A && B && changing === undefined ? () => choose({ a: B.id, b: A.id }) : undefined}
        changing={changing}
        onChange={A ? setChanging : undefined}
      />
      {!A || !B || changing !== undefined ? (
        <Picker
          // Begun anew for each choice, so that the word searched for does not stay behind.
          key={`${changing ?? "first"} ${A?.id ?? ""} ${B?.id ?? ""}`}
          atlas={atlas}
          mode={mode}
          exclude={[A?.id ?? "", B?.id ?? ""]}
          suggest={
            kept !== A
              ? suggestionsFor(atlas, B, cb, top, people).filter((o) => o.id !== A?.id)
              : changing === 0
                ? suggestionsFor(atlas, undefined, undefined, top, people)
                : suggest.filter((o) => o.id !== B?.id)
          }
          places={places}
          onPick={pick}
          onCancel={changing !== undefined ? () => setChanging(undefined) : undefined}
          title={
            kept
              ? `Compare ${kept.name} with`
              : "Compare two teams, two players or two organisations"
          }
        />
      ) : teams ? (
        <TeamsCompare
          board={board}
          A={A}
          B={B}
          met={met}
          hide={hidden}
          people={people}
          past={[pastA, pastB]}
          ratings={[ratings.get(A.id), ratings.get(B.id)]}
          places={[A, B].map((x) => ratings.get(x.id)?.rank ?? ranked.get(x.id))}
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
          matches={[linesOf(atlas, ca), linesOf(atlas, cb)]}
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
  none,
  now,
  hide,
  onSwap,
  changing,
  onChange,
  extra,
  lost,
  style,
}: {
  style?: CSSProperties;
  A?: Subject;
  B?: Subject;
  tally?: Tally;
  /** What the two are to each other where they have never met: team-mates. */
  none?: string;
  /** Their match being played now: a meeting is counted only once it is over. */
  now?: string;
  hide: boolean;
  onSwap?: () => void;
  /** The side being changed, and the way to begin or give up changing one. */
  changing?: 0 | 1;
  onChange?: (side: 0 | 1 | undefined) => void;
  /** Asked for in the address and not to be had: why. */
  lost?: [string | undefined, string | undefined];
  /** Under the sides, beside the tally: for organisations, their games. */
  extra?: [ReactNode, ReactNode];
}) {
  const draws = tally ? tally.n - tally.a - tally.b : 0;
  // Won and lost, with the draws beside them, as the page of a match of the two counts them.
  const count = (wins: number) => String(wins);
  const long = !!tally && Math.max(count(tally.a).length, count(tally.b).length) > 3;
  return (
    <TopCard className="bx-stage bx-cmp-card" style={style}>
      <CardSky />
      <div className="bx-cmp-in">
        <div className="bx-cmp-vs">
          <Slot
            s={A}
            lost={lost?.[0]}
            changing={changing === 0}
            onChange={onChange && (() => onChange(changing === 0 ? undefined : 0))}
            extra={extra?.[0]}
          />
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
          <Slot
            s={B}
            lost={lost?.[1]}
            changing={changing === 1}
            onChange={onChange && (() => onChange(changing === 1 ? undefined : 1))}
            extra={extra?.[1]}
            end
          />
        </div>
        {tally ? (
          tally.n && !hide ? (
            <div className="bx-cmp-tally">
              <b
                data-s="a"
                data-on={tally.a > tally.b ? "" : undefined}
                data-long={long ? "" : undefined}
              >
                {count(tally.a)}
              </b>
              <span>
                <em>
                  {tally.n} {tally.unit}
                </em>
                {draws ? <small>{draws} drawn</small> : null}
              </span>
              <b
                data-s="b"
                data-on={tally.b > tally.a ? "" : undefined}
                data-long={long ? "" : undefined}
              >
                {count(tally.b)}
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
              ) : hide ? (
                "Meetings are hidden with your scores"
              ) : (
                (none ??
                `No ${tally.unit
                  .replace(/^meetings?$/, "meetings")
                  .replace(/^(game|map)s?$/, "$1s against each other")
                  .replace(/^races?$/, "races of both")} on record`)
              )}
            </p>
          )
        ) : null}
        {now ? (
          <Link to="/match/$matchId" params={{ matchId: now }} className="bx-cmp-now">
            <i aria-hidden />
            Playing each other now
          </Link>
        ) : null}
      </div>
    </TopCard>
  );
}

/** One side of the card: its mark, its name and what it is; or the place to choose one. */
function Slot({
  s,
  lost,
  onChange,
  changing,
  extra,
  end,
}: {
  s?: Subject;
  lost?: string;
  onChange?: () => void;
  changing?: boolean;
  extra?: ReactNode;
  end?: boolean;
}) {
  // The search field a choice is made in goes with the choice: the focus returns to where it began.
  const button = useRef<HTMLButtonElement>(null);
  const was = useRef(changing);
  useEffect(() => {
    if (was.current && !changing && document.activeElement === document.body)
      button.current?.focus({ preventScroll: true });
    was.current = changing;
  }, [changing]);
  if (!s)
    return (
      <label htmlFor="bx-cmp-q" className="bx-cmp-slot" data-end={end ? "" : undefined}>
        <span className="bx-cmp-empty" aria-hidden>
          <Plus size={26} />
        </span>
        <b className="bx-cmp-nm" data-quiet="">
          Choose
        </b>
        {lost ? <span className="bx-cmp-ln">{lost}</span> : null}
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
    <div
      className="bx-cmp-slot"
      data-end={end ? "" : undefined}
      data-changing={changing ? "" : undefined}
    >
      <Disc side={s.side} size={72} />
      {name}
      {s.line ? <span className="bx-cmp-ln">{s.line}</span> : null}
      {extra}
      {onChange ? (
        <button
          ref={button}
          type="button"
          className="bx-cmp-chg"
          onClick={onChange}
          aria-label={changing ? `Keep ${s.name}` : `Change ${s.name}`}
        >
          {changing ? "Keep" : "Change"}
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
  bare,
  sub,
  none,
}: {
  label: ReactNode;
  a: number | undefined;
  b: number | undefined;
  show?: (n: number) => ReactNode;
  lower?: boolean;
  /** Not a contest (a year of birth): no bars, no one ahead. */
  plain?: boolean;
  /** Figures without bars: a place has no length. */
  bare?: boolean;
  /** Small under each figure: a rank under a rating. */
  sub?: [ReactNode, ReactNode];
  /** Shown with a dash for both where neither has the figure: the label is worth its line. */
  none?: boolean;
}) {
  if (a === undefined && b === undefined && !none) return null;
  const both = a !== undefined && b !== undefined;
  // Two that read the same are level, whatever the decimals left out say.
  const even = both && (a === b || String(show(a)) === String(show(b)));
  const lead = !both || plain || even ? -1 : a! > b! !== !!lower ? 0 : 1;
  // Level: both bars in full colour, so that the same figure is the same bar.
  const level = even && !plain;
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
        {plain || bare ? null : (
          <span className="bx-cmp-bars" aria-hidden>
            <i
              data-s="a"
              data-on={lead === 0 || level ? "" : undefined}
              style={{ "--w": width(a) } as CSSProperties}
            />
            <i
              data-s="b"
              data-on={lead === 1 || level ? "" : undefined}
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

/**
 * Kiming's chance for each of the two as one bar shared between them, a draw in the middle: the
 * match page's chance, set between the two ratings it comes from.
 */
function ChanceRow({
  label,
  win,
  draw,
  rough,
  chess,
}: {
  label: string;
  win: number;
  draw: number;
  rough?: boolean;
  chess?: boolean;
}) {
  // Whole percentages that add up to a hundred.
  const first = Math.round(win * 100);
  const drawn = Math.round(draw * 100);
  const last = 100 - first - drawn;
  return (
    <div className="bx-cmp-duel bx-cmp-odds">
      <span className="bx-cmp-fig" data-on={first > last ? "" : undefined}>
        <b>{first}%</b>
      </span>
      <span className="bx-cmp-mid">
        <small>
          {label}
          <AboutRatings topic={chess ? "chess" : "teams"} on="chance" />
        </small>
        <Split a={first} b={last} draw={drawn} />
        {drawn || rough ? (
          <span className="bx-cmp-sys">
            {drawn ? `Draw ${drawn}%` : "Rough: few matches known"}
          </span>
        ) : null}
      </span>
      <span className="bx-cmp-fig" data-end="" data-on={last > first ? "" : undefined}>
        <b>{last}%</b>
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
  /** Between two organisations: the game it was in. */
  game?: DisciplineId;
  /** Between two chess players: the game of the archive it is. */
  archived?: HistoryGame;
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

/**
 * What the events of these weeks have between two chess players, and before them every game of
 * the archive. A day both have is told by the events: the same games would count twice.
 */
function withArchive(met: Met[], games: HistoryGame[] | undefined, b: string | undefined): Met[] {
  if (!games || !b) return met;
  const days = new Set(met.map((m) => m.at.slice(0, 10)));
  return [...met, ...archivedMeetings(games, b, days)].sort((x, y) => y.at.localeCompare(x.at));
}

/** Meetings with their results, and those kept back, the latest first. */
function allMeetings(atlas: Atlas, list: Meeting[], a?: string, b?: string): Met[] {
  return [...enrich(atlas, list), ...veiledMeetings(atlas, a, b)].sort((x, y) =>
    y.at.localeCompare(x.at),
  );
}

/** As many meetings as can still be told apart as dots on a line. */
const DOTS = 60;

/** How the archive files a game's pace, as FIDE's lists are named. */
const PACES: [HistoryGame["speed"], string][] = [
  ["s", "Classical"],
  ["r", "Rapid"],
  ["b", "Blitz"],
];

/** From this many meetings on, they are drawn through the years and counted by year and tier. */
const FEW = 3;

function tallyOf(met: Met[]): Tally {
  return {
    n: met.length,
    a: met.filter((m) => m.winner === 0).length,
    b: met.filter((m) => m.winner === 1).length,
    unit: "meetings",
  };
}

/** A time control as FIDE's lists are named. */
const CONTROL: Record<Speed, string> = { standard: "Classical", rapid: "Rapid", blitz: "Blitz" };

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
  const [all, setAll] = useFold("headToHead");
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
  const sum = (i: 0 | 1) => met.reduce((s, m) => s + (m.score[i] ?? 0), 0);
  // One or two meetings are their rows and nothing more: a line with one dot on it and bars of
  // one against none would say the same thing four times.
  const few = met.length < FEW;
  return (
    <>
      {few ? null : (
        <>
          <h2 className="bx-h2">
            Head to head
            <small>since {since}</small>
          </h2>
          <div className="bx-panel bx-cmp-pad">
            {hide ? null : <Heads A={A} B={B} />}
            {/* Hundreds of games would be a cloud of dots: they are told by how they were played. */}
            {met.length > DOTS ? null : (
              <Timeline met={met} hide={hide} now={board.now} A={A} B={B} />
            )}
            {hide || A.game !== "chess"
              ? null
              : PACES.map(([pace, name]) => {
                  const of = met.filter((m) => m.archived?.speed === pace);
                  const won = (i: 0 | 1) => of.filter((m) => m.winner === i).length;
                  const drawn = of.length - won(0) - won(1);
                  return of.length ? (
                    <Duel
                      key={pace}
                      label={`${name} won${drawn ? `, ${drawn} drawn` : ""}`}
                      a={won(0)}
                      b={won(1)}
                    />
                  ) : null;
                })}
            {hide || !unit ? null : <Duel label={`${upper(unit)} won`} a={sum(0)} b={sum(1)} />}
          </div>
        </>
      )}
      <h2 className="bx-h2">
        {few ? "Head to head" : "Meetings"}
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
  // The record may have only the year, or the month, of an old game.
  const when = m.archived
    ? longDay(m.archived.day)
    : m.at.startsWith(year())
      ? board.times.date(m.at)
      : `${board.times.date(m.at)} ${m.at.slice(0, 4)}`;
  const pace = m.archived && PACES.find(([p]) => p === m.archived!.speed)?.[1];
  const body = (
    <>
      <span className="bx-cmp-mw">
        <b>{m.event || (m.archived ? "Event not on record" : "–")}</b>
        <small>
          {m.game ? <Meta facts={[fact.tag(board.atlas.discipline(m.game).short)]} /> : null}
          {pace ? <Meta facts={[pace, when]} /> : when}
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
  if (m.archived)
    return (
      <Link
        to="/game/$gameId"
        params={{ gameId: m.archived.id }}
        className="bx-cmp-mr"
        onClick={() => hintGame(m.archived!)}
      >
        {body}
      </Link>
    );
  return m.matchId ? (
    <Link to="/match/$matchId" params={{ matchId: m.matchId }} className="bx-cmp-mr">
      {body}
    </Link>
  ) : (
    <div className="bx-cmp-mr">{body}</div>
  );
}

/**
 * The point of a drawing that is pointed at, touched, or reached with the arrow keys: its index,
 * and what the drawing needs to follow. `height` counts where points stand over one another.
 */
function usePointed(points: { x: number; y?: number }[]) {
  const [at, setAt] = useState<number | undefined>();
  const near = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const [x, y] = [event.clientX - box.left, event.clientY - box.top];
    const off = (p: { x: number; y?: number }) =>
      Math.hypot(p.x - x, p.y === undefined ? 0 : (p.y - y) / 2);
    let best = 0;
    for (let i = 1; i < points.length; i++) if (off(points[i]!) < off(points[best]!)) best = i;
    setAt(best);
  };
  return {
    at: at !== undefined && at < points.length ? at : undefined,
    follow: {
      tabIndex: 0,
      onPointerMove: near,
      onPointerDown: near,
      onPointerLeave: (event: PointerEvent) => event.pointerType === "mouse" && setAt(undefined),
      onBlur: () => setAt(undefined),
      onKeyDown: (event: KeyboardEvent) => {
        const to = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!to) return;
        event.preventDefault();
        setAt((i) =>
          Math.min(points.length - 1, Math.max(0, i === undefined ? points.length - 1 : i + to)),
        );
      },
    },
  };
}

/** What the point says, over the drawing: the day, then each side's figure in its colour. */
function Tip({ at, children }: { at: number; children: ReactNode }) {
  return (
    <span className="bx-cmp-tip" style={{ "--at": at } as CSSProperties} role="status">
      {children}
    </span>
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
  now,
  A,
  B,
}: {
  met: Met[];
  hide: boolean;
  now: number;
  A: Subject;
  B: Subject;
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
  const placed: { cx: number; cy: number; s: "a" | "b" | "d"; m: Met }[] = [];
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
    placed.push({ cx, cy, s, m });
  }
  const { at, follow } = usePointed(placed.map((p) => ({ x: p.cx, y: p.cy })));
  const told = at === undefined ? undefined : placed[at]!;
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
          {...follow}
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
          {placed.map((p, i) => (
            <circle
              key={i}
              cx={p.cx}
              cy={p.cy}
              r={i === at ? r + 2 : r}
              className="bx-cmp-dot"
              data-s={p.s}
            />
          ))}
        </svg>
      ) : null}
      {told ? (
        <Tip at={told.cx / width}>
          {longDay(told.m.at.slice(0, 10))}
          {hide || !told.m.score.length ? null : (
            <b>
              {told.s === "d" ? "" : `${(told.s === "a" ? A : B).side.label} `}
              {(told.s === "b" ? [...told.m.score].reverse() : told.m.score)
                .map((n) => half(n ?? 0))
                .join("–")}
            </b>
          )}
        </Tip>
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
  people,
  past,
  ratings,
  places,
}: {
  board: Board;
  A: Subject;
  B: Subject;
  met: Met[];
  hide: boolean;
  people: PeopleOf;
  past: [ReturnType<typeof useHistory>, ReturnType<typeof useHistory>];
  ratings: [Rated | undefined, Rated | undefined];
  /** Their places by Kiming's rating, which stand while a result kept back hides the rating. */
  places: (number | undefined)[];
}) {
  const { atlas } = board;
  const game = A.game!;
  const d = atlas.discipline(game);
  const y = year();
  const res = [resultsOf(atlas, A.id, past[0]), resultsOf(atlas, B.id, past[1])] as const;
  const thisYear = res.map((r) => r.filter((x) => x.at.startsWith(y)));
  // Kiming has some teams only from late in the year: then both are counted from the day it has
  // both, so that a few weeks are not set beside another team's whole year.
  const late = thisYear
    .map((r) => r.at(-1)?.at ?? "")
    .filter((at) => at.slice(5, 7) > "02")
    .sort()
    .at(-1);
  const ofYear = thisYear.map((r) => (late ? r.filter((x) => x.at >= late.slice(0, 10)) : r));
  const wins = ofYear.map((r) => r.filter((x) => x.won).length);
  const losses = ofYear.map((r) => r.filter((x) => !x.won).length);
  const share = (i: number) =>
    wins[i]! + losses[i]! ? wins[i]! / (wins[i]! + losses[i]!) : undefined;
  const rank = [rankOf(atlas, game, A.id), rankOf(atlas, game, B.id)];
  // Maps or games won, in the matches Kiming keeps: only these say who won each. Both are
  // counted from the day the later of the two begins.
  const over = [A.id, B.id].map((id) =>
    atlas.matchesFor(id).filter((m) => m.status === "finished" && !m.veiled),
  );
  const partsFrom = over
    .map((l) => l.reduce((x, m) => (!x || m.scheduledAt < x ? m.scheduledAt : x), ""))
    .sort()
    .at(-1)!;
  const parts = [A.id, B.id].map((id, i) => {
    let won = 0;
    let all = 0;
    for (const m of over[i]!) {
      if (m.scheduledAt < partsFrom.slice(0, 10)) continue;
      const me = m.sides.findIndex((s) => s.competitorId === id);
      for (const g of m.games)
        if (g.status === "finished" && typeof g.winner === "number") {
          all++;
          if (g.winner === me) won++;
        }
    }
    return { won, all };
  });
  const partsOf = (i: 0 | 1) => {
    const p = parts[i]!;
    return p.all ? `${p.won}–${p.all - p.won}` : undefined;
  };
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const recordOf = (i: number) => (ofYear[i]!.length ? `${wins[i]}–${losses[i]}` : undefined);
  const span = late ? `since ${shortDay(late)}` : `in ${y}`;
  const ra = ratings[0];
  const rb = ratings[1];
  // Kiming's chance, by the match page's rule (M4): a game whose chances passed their backtest,
  // both teams rated, and both known well enough. No match is at hand, so a best of three.
  const chance =
    !hide && ra && rb && isPredicted(game)
      ? teamChance(ra, rb, [A.id, B.id], game as Rated["game"], undefined, 3, board.now)?.forecast
      : undefined;
  return (
    <>
      <HeadToHead board={board} A={A} B={B} met={met} hide={hide} unit={d.unit.many} />
      <div className="bx-cmp-grid">
        <div>
          <h2 className="bx-h2">Side by side</h2>
          <div className="bx-panel bx-cmp-pad">
            <Heads A={A} B={B} />
            {hide ? (
              <Duel
                label="Kiming rating"
                a={places[0]}
                b={places[1]}
                lower
                bare
                show={(n) => `#${n}`}
              />
            ) : (
              <>
                <Duel
                  label="Kiming rating"
                  a={ra?.rating}
                  b={rb?.rating}
                  show={(n) => Math.round(n)}
                  sub={[ra?.rank ? `#${ra.rank}` : undefined, rb?.rank ? `#${rb.rank}` : undefined]}
                />
                {chance?.shown ? (
                  <ChanceRow
                    label="Kiming's chance in a best of 3"
                    win={chance.win}
                    draw={chance.draw}
                    rough={!chance.firm}
                  />
                ) : null}
              </>
            )}
            <Duel
              label={rankingLabel(atlas, game)}
              a={rank[0]}
              b={rank[1]}
              lower
              bare
              show={(n) => `#${n}`}
            />
            {hide ? null : (
              <>
                <Duel
                  label={`Series won ${span}`}
                  a={share(0)}
                  b={share(1)}
                  show={(n) => `${Math.round(n * 100)}%`}
                  sub={[recordOf(0), recordOf(1)]}
                />
                {/* A share of a handful says nothing. */}
                {Math.min(parts[0]!.all, parts[1]!.all) >= 10 ? (
                  <Duel
                    label={`${upper(d.unit.many)} won since ${shortDay(partsFrom)}`}
                    a={parts[0]!.won / parts[0]!.all}
                    b={parts[1]!.won / parts[1]!.all}
                    show={pct}
                    sub={[partsOf(0), partsOf(1)]}
                  />
                ) : null}
                <FormRow
                  label="Last 10 series"
                  a={res[0].slice(0, 10).map((r) => r.won)}
                  b={res[1].slice(0, 10).map((r) => r.won)}
                />
              </>
            )}
          </div>
          <Lineups board={board} A={A} B={B} people={people} />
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

const POSITIONS = ["top", "jungle", "mid", "bot", "support"];

/** The two line-ups, position against position where the game has positions (League). */
function Lineups({
  board,
  A,
  B,
  people,
}: {
  board: Board;
  A: Subject;
  B: Subject;
  people: PeopleOf;
}) {
  const { atlas } = board;
  const game = A.game!;
  const sides = [A.id, B.id].map((id) => {
    const matches = atlas.matchesFor(id);
    return { id, matches, playing: lineupOf(people(id), matches).playing };
  });
  if (!sides.some((s) => s.playing.length)) return null;
  const person = (i: number, p: (typeof sides)[number]["playing"][number] | undefined) => {
    if (!p) return <span className="bx-cmp-lp" data-end={i ? "" : undefined} />;
    return (
      <Go
        to={{ kind: "player", id: p.player.id }}
        className="bx-cmp-lp"
        data-end={i ? "" : undefined}
      >
        <Disc side={memberOf(atlas, p.player.id, sides[i]!.id)} size={34} />
        <span>
          <b>{p.player.handle}</b>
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
  const [all, setAll] = useFold("bothEvents");
  const older = [useHistory(A.id), useHistory(B.id)].map((l) =>
    l.filter((p) => !atlas.match(p.id)),
  );
  const la = eventsOf(board, A.id, game, atlas.matchesFor(A.id), older[0]);
  const lb = eventsOf(board, B.id, game, atlas.matchesFor(B.id), older[1]);
  const both = la.flatMap((x) => {
    const y = lb.find((e) => e.t.id === x.t.id);
    // One still to begin is neither's yet.
    return y && x.kind !== "later" ? [[x, y] as const] : [];
  });
  // Of events from before the weeks Kiming keeps as matches, how each did is its series won and
  // lost.
  const [pa, pb] = older.map((l) => {
    const known = new Set(both.flatMap(([x]) => [plain(x.t.name), plain(x.t.short)]));
    const by = new Map<
      string,
      { name: string; at: string; match: string; won: number; lost: number }
    >();
    for (const p of l) {
      const key = plain(p.event);
      if (!key || known.has(key)) continue;
      const line = by.get(key) ?? { name: p.event, at: p.at, match: p.id, won: 0, lost: 0 };
      if (p.won === true) line.won++;
      if (p.won === false) line.lost++;
      by.set(key, line);
    }
    return by;
  });
  const past = [...pa!].flatMap(([key, x]) => {
    const y = pb!.get(key);
    return y ? [{ key, x, y }] : [];
  });
  const shown = all ? past : past.slice(0, Math.max(0, 8 - both.length));
  if (!both.length && !past.length) return null;
  const record = (l: { won: number; lost: number }, end?: boolean) => (
    <span className="bx-cmp-eo" data-end={end ? "" : undefined}>
      <b>
        {l.won}–{l.lost}
      </b>
    </span>
  );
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
      <h2 className="bx-h2">
        Where both played
        {past.length > shown.length || all ? (
          <More open={all} count={both.length + past.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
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
        {shown.map(({ key, x, y }) => (
          <PastEvent key={key} name={x.name} game={game} match={x.match} className="bx-cmp-ev">
            {record(x)}
            <span className="bx-cmp-en">
              <span>
                <b>{x.name}</b>
                <small>{MONTH_YEAR.format(Date.parse(x.at))}</small>
              </span>
            </span>
            {record(y, true)}
          </PastEvent>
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

/**
 * A player's lines added up over the matches at hand. The totals (how many maps, the map rating,
 * kills, deaths and assists) are `playerTotals`', as on the player's page and in the roster, so
 * that one player has one figure everywhere; a map still being played does not count yet.
 */
function statsOf(matches: Match[], id: string) {
  const totals = playerTotals(matches, id);
  if (!totals) return undefined;
  const games = totals.games;
  let decided = 0;
  let won = 0;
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
  const pool = new Map<string, { games: number; won: number; key?: string; patch?: string }>();
  for (const m of matches)
    for (const g of m.games) {
      const line = g.lines?.find((l) => l.playerId === id);
      if (!line || g.status !== "finished") continue;
      if (typeof g.winner === "number") {
        decided++;
        if (g.winner === line.side) won++;
      }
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
  const per = (n: number) => n / games;
  return {
    games,
    decided,
    won,
    kda: (totals.kills + totals.assists) / Math.max(1, totals.deaths),
    kills: per(totals.kills),
    deaths: per(totals.deaths),
    assists: per(totals.assists),
    kp: shareGames ? share / shareGames : undefined,
    csm: minutes ? cs / minutes : undefined,
    gpm: minutes ? gold / minutes : undefined,
    dpm: minutes && damage ? damage / minutes : undefined,
    goals: rlGames ? goals / rlGames : undefined,
    saves: rlGames ? saves / rlGames : undefined,
    shots: rlGames ? shots / rlGames : undefined,
    score: rlGames && score ? score / rlGames : undefined,
    adr: totals.adr,
    rating: totals.rating,
    pool: [...pool.entries()]
      .map(([name, p]) => ({ name, ...p }))
      .sort((x, y) => y.games - x.games || y.won - x.won)
      .slice(0, 5),
  };
}

const one = (n: number) => n.toFixed(1);
const upper = (word: string) => word.slice(0, 1).toUpperCase() + word.slice(1);
const SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const MONTH_YEAR = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" });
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
                label={`${upper(many)} won`}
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

/** Two plain facts beside each other: no contest, no one ahead. */
function Facing({ label, a, b }: { label: string; a: ReactNode; b: ReactNode }) {
  if (!a && !b) return null;
  return (
    <div className="bx-cmp-duel" data-plain="">
      <span className="bx-cmp-fig">
        <b>{a || "–"}</b>
      </span>
      <span className="bx-cmp-mid">
        <small>{label}</small>
      </span>
      <span className="bx-cmp-fig" data-end="">
        <b>{b || "–"}</b>
      </span>
    </div>
  );
}

/** A race both drove in, with the place of each. */
interface Shared {
  match: Match;
  places: [number, number];
}

/** The races two drivers were both placed in, the latest first. */
function sharedRaces(board: Board, matches: Match[], a: string, b: string): Shared[] {
  return matches
    .filter((m) => m.sides.length > 2 && !m.veiled)
    .flatMap((m): Shared[] => {
      const view = board.view(m);
      const x = fieldPlace(view, a);
      const y = fieldPlace(view, b);
      return x && y ? [{ match: m, places: [x, y] }] : [];
    })
    .sort((x, y) => y.match.scheduledAt.localeCompare(x.match.scheduledAt));
}

/**
 * Two Trackmania drivers: who came in ahead where both drove, and what each has done on its own.
 * They have no games against each other to count, only places in the same field.
 */
function RaceCompare({
  board,
  A,
  B,
  matches,
}: {
  board: Board;
  A: Subject;
  B: Subject;
  matches: [Match[], Match[]];
}) {
  const { atlas } = board;
  const [all, setAll] = useFold("raceCompare");
  const shared = sharedRaces(board, matches[0], A.id, B.id);
  const own = ([0, 1] as const).map((i) => {
    const id = i ? B.id : A.id;
    // A race still being driven has no places yet.
    const places = matches[i].flatMap((m) => {
      const place =
        m.sides.length > 2 && m.status === "finished" ? fieldPlace(board.view(m), id) : undefined;
      return place ? [{ place, of: m.sides.length }] : [];
    });
    // Where the event's own table has them; a single race only for who has no event over yet.
    const top = achievements(atlas, id)[0];
    const race = [...places].sort((x, y) => x.place - y.place || y.of - x.of)[0];
    const best = top
      ? { place: top.p.rank, said: top.t.short || top.t.name }
      : race && { place: race.place, said: `of ${race.of} in a race` };
    return {
      races: places.length,
      // In the front half of the field: a place says little without how many drove.
      front: places.length
        ? places.filter((p) => p.place <= p.of / 2).length / places.length
        : undefined,
      best,
      country: (atlas.player(id)?.country && countryName(atlas.player(id)!.country)) || "",
    };
  });
  const shown = all ? shared : shared.slice(0, 5);
  return (
    <>
      {shared.length ? (
        <>
          <h2 className="bx-h2">
            Races both drove
            {shared.length > 5 ? (
              <More open={all} count={shared.length} onClick={() => setAll(!all)} />
            ) : null}
          </h2>
          <div className="bx-panel bx-cmp-list">
            {shown.map(({ match, places }) => {
              const t = atlas.tournamentOf(match);
              const live = match.status === "live";
              return (
                <Link
                  key={match.id}
                  to="/match/$matchId"
                  params={{ matchId: match.id }}
                  className="bx-cmp-mr"
                >
                  <span className="bx-cmp-mw">
                    <b>{t.short || t.name}</b>
                    <small>
                      {live ? (
                        <em className="bx-cmp-live">
                          <Ping /> Live
                        </em>
                      ) : (
                        board.times.date(match.scheduledAt)
                      )}
                      <span>{board.view(match).where}</span>
                    </small>
                  </span>
                  <span className="bx-cmp-ms" data-w={places[0] < places[1] ? "a" : "b"}>
                    <b data-s="a">{ordinal(places[0])}</b>
                    <i />
                    <b data-s="b">{ordinal(places[1])}</b>
                    <small aria-hidden>
                      {places[0] < places[1] ? A.side.label : B.side.label} ahead
                    </small>
                  </span>
                </Link>
              );
            })}
          </div>
        </>
      ) : null}
      <h2 className="bx-h2">Side by side</h2>
      <div className="bx-panel bx-cmp-pad">
        <Heads A={A} B={B} />
        <Duel
          label={rankingLabel(atlas, "trackmania")}
          a={rankOf(atlas, "trackmania", A.id)}
          b={rankOf(atlas, "trackmania", B.id)}
          lower
          bare
          show={(n) => `#${n}`}
        />
        <Duel label="Races on record" a={own[0]!.races} b={own[1]!.races} plain />
        <Duel
          label="Best place"
          a={own[0]!.best?.place}
          b={own[1]!.best?.place}
          lower
          bare
          show={(n) => ordinal(n)}
          sub={[own[0]!.best?.said, own[1]!.best?.said]}
        />
        <Duel
          label="In the front half of the field"
          a={own[0]!.front}
          b={own[1]!.front}
          show={(n) => `${Math.round(n * 100)}%`}
        />
        <Facing label="Country" a={own[0]!.country} b={own[1]!.country} />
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
  const own = [A.id, B.id].map((id) => atlas.player(id));
  const { states } = useChessLive(useMemo(() => [A.id, B.id], [A.id, B.id]));
  // FIDE's list in a control, by way of Lichess; classical also as the event gives it.
  const listed = (i: 0 | 1, speed: Speed) =>
    fide[i]?.ratings.find((r) => r.label === CONTROL[speed])?.value ??
    (speed === "standard" && own[i]?.rating?.system === "FIDE"
      ? own[i]!.rating!.value
      : states.get(i ? B.id : A.id)?.[speed]?.base);
  // Kiming's live rating in a control, only where Kiming keeps one for the player there.
  const live = (i: 0 | 1, speed: Speed) => {
    const state = states.get(i ? B.id : A.id);
    return state && !hide ? ownLive(state, speed) : undefined;
  };
  const fideOf = (i: 0 | 1, speed: Speed) => {
    const [own, list] = [live(i, speed), listed(i, speed)];
    return own !== undefined && list !== undefined && Math.round(own) !== list
      ? `FIDE ${list}`
      : undefined;
  };
  // The chances of one classical game, as a game's page works them out (M4): from both live
  // ratings, FIDE's list standing in where Kiming has no row yet; who has White is not known.
  const la = liveRating(states.get(A.id) ?? {}, "standard", listed(0, "standard"));
  const lb = liveRating(states.get(B.id) ?? {}, "standard", listed(1, "standard"));
  const odds =
    la !== undefined && lb !== undefined
      ? chessChance(la, lb, "standard", undefined, CHESS_LIVE_MODEL)
      : undefined;
  const born = [fide[0]?.born, fide[1]?.born];
  // Points from the games Kiming keeps: a win one, a draw a half.
  const scored = ([0, 1] as const).map((i) => {
    const id = i ? B.id : A.id;
    let points = 0;
    let games = 0;
    for (const m of matches[i]) {
      const me = m.sides.findIndex((s) => s.competitorId === id);
      // Single games only: a long match of blitz against one opponent would outweigh them all.
      if (me < 0 || m.sides.length !== 2 || m.bestOf > 1) continue;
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
        {(["standard", "rapid", "blitz"] as const).map((speed) => (
          <Fragment key={speed}>
            {/* The live figure, with FIDE's own under it where the games since have moved it. */}
            <Duel
              label={
                <>
                  {CONTROL[speed]}
                  <span className="bx-cmp-sys">
                    {fideOf(0, speed) || fideOf(1, speed) ? "Kiming live" : "FIDE"}
                  </span>
                </>
              }
              a={live(0, speed) ?? listed(0, speed)}
              b={live(1, speed) ?? listed(1, speed)}
              show={(n) => Math.round(n)}
              sub={[fideOf(0, speed), fideOf(1, speed)]}
            />
            {speed === "standard" && odds && !hide ? (
              <ChanceRow
                label="Kiming's chances in a classical game"
                win={odds.win}
                draw={odds.draw}
                chess
              />
            ) : null}
          </Fragment>
        ))}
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
        <Duel label="Born" a={born[0]} b={born[1]} plain />
        {hide ? null : (
          <Duel
            label={firstOf ? `Score in games since ${shortDay(firstOf)}` : "Score"}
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
function placeOf(atlas: Atlas, team: Team, kiming: number | undefined) {
  const world = rankOf(atlas, team.discipline, team.id);
  return { world, kiming };
}

function OrgCompare({ a, b }: { a?: string; b?: string }) {
  const [changing, setChanging] = useState<0 | 1 | undefined>();
  const base = useBoard();
  const first = useOrgWorld(base.atlas, a);
  const second = useOrgWorld(first.atlas, b);
  const atlas = second.atlas;
  const orgA = a ? orgById(atlas, a) : undefined;
  const orgB = b ? orgById(atlas, b) : undefined;
  const teamsA = useMemo(() => (orgA ? teamsOf(atlas, orgA) : []), [atlas, orgA]);
  const teamsB = useMemo(() => (orgB ? teamsOf(atlas, orgB) : []), [atlas, orgB]);
  const { ratings, places } = useRatingsOf(
    useMemo(() => [...teamsA, ...teamsB].map((t) => t.id), [teamsA, teamsB]),
  );
  const standing = (id: string) => ratings.get(id)?.rank ?? places.get(id);
  const orgs = useMemo(() => [orgA, orgB] as [Org | undefined, Org | undefined], [orgA, orgB]);
  const cups = useCupRows(atlas, base.now, orgs);
  // Their teams of one game against each other: one pair for each game, always one ask a game,
  // so that the hooks stay in order; a game without a pair asks nothing.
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
  const m5 = useMeetings(atlas, pairs[5]?.[0].id ?? null, pairs[5]?.[1].id ?? null);
  const m6 = useMeetings(atlas, pairs[6]?.[0].id ?? null, pairs[6]?.[1].id ?? null);
  const m7 = useMeetings(atlas, pairs[7]?.[0].id ?? null, pairs[7]?.[1].id ?? null);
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
  const byGame = GAMES.map((game, i) => ({
    game,
    pair: pairs[i],
    met: allMeetings(
      atlas,
      [m0, m1, m2, m3, m4, m5, m6, m7][i] ?? [],
      pairs[i]?.[0].id,
      pairs[i]?.[1].id,
    ).map((m) => ({ ...m, game })),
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
        onSwap={
          A && B && changing === undefined
            ? () => choose({ a: B.id, b: A.id, k: "org" })
            : undefined
        }
        changing={changing}
        onChange={A ? setChanging : undefined}
      />
      {!A || !B || changing !== undefined ? (
        <Picker
          // Begun anew for each choice, so that the word searched for does not stay behind.
          key={`${changing ?? "first"} ${A?.id ?? ""} ${B?.id ?? ""}`}
          atlas={atlas}
          mode={{ kind: "organization" }}
          exclude={[A?.id ?? "", B?.id ?? ""]}
          suggest={suggest.filter((o) => o.id !== A?.id && o.id !== B?.id)}
          onPick={(o) => {
            setChanging(undefined);
            choose(
              !A || changing === 0
                ? { a: o.id, ...(B && { b: B.id }), k: "org" }
                : { a: A.id, b: o.id, k: "org" },
            );
          }}
          onCancel={changing !== undefined ? () => setChanging(undefined) : undefined}
          title={
            (!A || changing === 0) && B
              ? `Compare ${B.name} with`
              : A && changing !== 0
                ? `Compare ${A.name} with`
                : "Compare two organisations"
          }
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
                  const px = x ? placeOf(atlas, x, standing(x.id)) : undefined;
                  const py = y ? placeOf(atlas, y, standing(y.id)) : undefined;
                  // One system for both, so that the places can be set against each other:
                  // Kiming's rating where it places either, else the game's own ranking.
                  const kiming = px?.kiming !== undefined || py?.kiming !== undefined;
                  const world = !kiming && (px?.world !== undefined || py?.world !== undefined);
                  const nx = world ? px?.world : px?.kiming;
                  const ny = world ? py?.world : py?.kiming;
                  const points = (t: Team | undefined) => {
                    const r = t && kiming ? ratings.get(t.id) : undefined;
                    return r ? Math.round(r.rating) : undefined;
                  };
                  const pm = byGame.find((b) => b.game === g) ?? { met: [] as Met[] };
                  return (
                    <div key={g} className="bx-cmp-og">
                      <OrgTeam team={x} atlas={atlas} />
                      <Duel
                        label={
                          <>
                            {atlas.discipline(g).name}
                            <span className="bx-cmp-sys">
                              {world
                                ? rankingLabel(atlas, g)
                                : nx || ny
                                  ? "Kiming rating"
                                  : "Not ranked"}
                            </span>
                          </>
                        }
                        a={nx}
                        b={ny}
                        lower
                        bare
                        none
                        show={(n) => `#${n}`}
                        sub={[points(x), points(y)]}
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
                        bare
                        show={(n) => ordinal(n)}
                        // Kiming's partial points only until the official places are out.
                        sub={
                          c.finals[0] || c.finals[1]
                            ? undefined
                            : [
                                c.lines[0]
                                  ? `${c.lines[0].points.toLocaleString("en")} points so far`
                                  : undefined,
                                c.lines[1]
                                  ? `${c.lines[1].points.toLocaleString("en")} points so far`
                                  : undefined,
                              ]
                        }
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
  const [all, setAll] = useFold("headToHeadList");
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
      {list.length < FEW ? null : (
        <div className="bx-panel bx-cmp-pad" style={{ marginBottom: 12 }}>
          {hide ? null : <Heads A={A} B={B} />}
          <Timeline met={list} hide={hide} now={board.now} A={A} B={B} />
        </div>
      )}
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
  /** The heading it is offered under, before anything is typed. */
  group?: string;
}

/**
 * One to choose. Where every row is of one game (`within`), the game is not said on each: a
 * team says its place by Kiming's rating, else where it is from; a player their name and team.
 */
function optionOf(atlas: Atlas, c: Competitor, within?: boolean, place?: number): Option {
  const d = atlas.discipline(c.discipline);
  if (c.kind === "team") {
    const where = place ? `#${place} by Kiming rating` : within ? c.region : "";
    const line = within ? where : [d.name, where].filter(Boolean).join(", ");
    return { id: c.id, kind: "team", name: c.name, line, side: sideOf(atlas, c.id) };
  }
  const team = teamOf(atlas, c.id);
  const what =
    team?.name ??
    (c.rating ? `${c.title ?? ""} ${c.rating.system} ${c.rating.value}`.trim() : c.title);
  return {
    id: c.id,
    kind: "player",
    name: c.handle,
    line: [c.name, what, within ? undefined : team ? undefined : d.name].filter(Boolean).join(", "),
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

const FOLLOWED = "You follow";
const TOP = "Top by Kiming rating";

/**
 * Who to offer before anything is typed. With nothing chosen: what the viewer follows, then the
 * first places of Kiming's ratings. For a team: whom it met lately, then its game's first
 * places. For a player: those in the same position in the teams faced lately.
 */
function suggestionsFor(
  atlas: Atlas,
  A: Subject | undefined,
  c: Competitor | undefined,
  top: Rated[],
  people: PeopleOf,
): Option[] {
  const out = new Map<string, Option>();
  const places = new Map(top.map((r) => [r.team, r.rank]));
  const add = (id: string | null | undefined, group: string, cap = 8) => {
    if (!id || id === A?.id || out.has(id)) return;
    if ([...out.values()].filter((o) => o.group === group).length >= cap) return;
    const found = atlas.competitor(id);
    if (found && (!c || (found.kind === c.kind && found.discipline === c.discipline)))
      out.set(id, { ...optionOf(atlas, found, !!c, places.get(id)), group });
  };
  if (!A || !c) {
    for (const f of atlas.world.follows) {
      if (f.kind === "team" || f.kind === "player") add(f.id, FOLLOWED, 5);
      const org = f.kind === "organization" ? orgById(atlas, f.id) : undefined;
      if (org && !out.has(org.id) && out.size < 5)
        out.set(org.id, { ...orgOption(atlas, org), group: FOLLOWED });
    }
    // The first two of each game Kiming rates, a game at a time.
    const games = [...new Set(top.map((r) => r.game))];
    for (const g of games)
      for (const r of top.filter((x) => x.game === g && x.rank).slice(0, 3)) add(r.team, TOP, 99);
    return [...out.values()];
  }
  const recent = finishedOf(atlas, groundOf(atlas, c));
  if (c.kind === "team") {
    for (const m of recent) for (const s of m.sides) add(s.competitorId, "Met lately", 4);
    for (const r of top) if (r.rank) add(r.team, TOP, 6);
  } else if (c.discipline === "chess") {
    for (const m of recent) for (const s of m.sides) add(s.competitorId, "Met lately", 4);
    const ranking = atlas.world.rankings.find((r) => r.discipline === c.discipline);
    for (const e of ranking?.entries.slice(0, 10) ?? []) add(e.competitorId, ranking!.title, 6);
  } else if (c.discipline === "trackmania") {
    // Whoever drove in the same races lately, the best placed first.
    const field = (m: Match) => {
      const order = m.ranking ?? [];
      return [...order.map((i) => m.sides[i]), ...m.sides.filter((_, i) => !order.includes(i))];
    };
    for (const m of recent) for (const s of field(m)) add(s?.competitorId, "Raced lately");
    const ranking = atlas.world.rankings.find((r) => r.discipline === c.discipline);
    for (const e of ranking?.entries.slice(0, 10) ?? []) add(e.competitorId, ranking!.title, 6);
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
          if (!pos || positionOf(r.stint.role) === pos) add(r.player.id, "Faced lately");
      }
    if (pos)
      for (const t of top)
        for (const r of lineupOf(atlas.roster(t.team), atlas.matchesFor(t.team)).playing)
          if (t.rank && positionOf(r.stint.role) === pos)
            add(r.player.id, "Same position in the top teams", 6);
    // Their own team-mates last: a comparison within one team.
    // Those who take the field: a team's list also keeps guests of a show match.
    for (const t of teams)
      for (const r of lineupOf(people(t), atlas.matchesFor(t)).playing)
        add(r.player.id, "Team-mates", 5);
  }
  return [...out.values()];
}

/**
 * Organisations to offer: those the viewer follows, then those with teams Kiming has, the ones
 * that play the first's games before the rest, the ones in most games first. One without a team
 * here would be a comparison with nothing in it.
 */
function orgSuggestions(atlas: Atlas, A: Org | undefined): Option[] {
  const seen = new Set<string>();
  const mine = new Set(A ? teamsOf(atlas, A).map((t) => t.discipline) : []);
  const followed = new Set(
    atlas.world.follows.filter((f) => f.kind === "organization").map((f) => f.id),
  );
  const rows: { o: Option; follows: boolean; shared: number; teams: number }[] = [];
  for (const o of [...atlas.world.organizations, ...CLUB_ORGS]) {
    if (o.id === A?.id || seen.has(o.id)) continue;
    seen.add(o.id);
    const teams = teamsOf(atlas, o);
    if (!teams.length) continue;
    rows.push({
      o: orgOption(atlas, o),
      follows: followed.has(o.id),
      shared: teams.filter((t) => mine.has(t.discipline)).length,
      teams: teams.length,
    });
  }
  return rows
    .sort(
      (x, y) => Number(y.follows) - Number(x.follows) || y.shared - x.shared || y.teams - x.teams,
    )
    .slice(0, 8)
    .map((r) => r.o);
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
  onCancel,
  title,
  places,
}: {
  atlas: Atlas;
  mode: Mode;
  exclude: string[];
  suggest: Option[];
  onPick: (o: Option) => void;
  /** Leave the pair as it was (Escape too), where one was there already. */
  onCancel?: () => void;
  title: string;
  /** Teams' places by Kiming's rating, said on a team's row where all rows are one game's. */
  places?: Map<string, number | undefined>;
}) {
  const [query, setQuery] = useState("");
  // The one the arrow keys stand on, which Enter takes.
  const [at, setAt] = useState(0);
  const typed = fold(query);
  const found = useFound(atlas, query);
  const chessPlayers = mode.kind === "player" && mode.game === "chess";
  const fide = useFideSearch(chessPlayers ? query : "");
  const options = useMemo(() => {
    if (!typed) return suggest;
    // How much there is of each, for names that answer equally well: the higher placed team,
    // the organisation in more games.
    const hits: (Option & { rank: number; weight?: number })[] = [];
    if (mode.kind !== "organization")
      for (const c of found.world.competitors) {
        if (exclude.includes(c.id)) continue;
        if (mode.kind !== "any" && (c.kind !== mode.kind || c.discipline !== mode.game)) continue;
        // Staff play no games: there is nothing of theirs to set beside a player's.
        if (mode.kind === "player" && c.kind === "player" && STAFF.test(c.role ?? "")) continue;
        const words = fold(
          c.kind === "team" ? `${c.name} ${c.short}` : `${c.handle} ${c.name ?? ""}`,
        );
        const rank = score(words, typed);
        if (rank < 3)
          hits.push({
            ...optionOf(found, c, mode.kind !== "any", places?.get(c.id)),
            rank,
            weight: 1 / (places?.get(c.id) ?? Infinity),
          });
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
        if (rank < 3) hits.push({ ...orgOption(found, o), rank, weight: teamsOf(found, o).length });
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
    return hits
      .sort(
        (x, y) =>
          x.rank - y.rank || (y.weight ?? 0) - (x.weight ?? 0) || x.name.length - y.name.length,
      )
      .slice(0, 10);
  }, [typed, suggest, found, mode, exclude, fide, chessPlayers, places]);
  const placeholder =
    mode.kind === "organization"
      ? "Organisation"
      : mode.kind === "team"
        ? `${atlas.discipline(mode.game).name} team`
        : mode.kind === "player"
          ? `${atlas.discipline(mode.game).name} player`
          : "Search for a team, a player or an organisation";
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
          autoFocus={!!onCancel}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          aria-activedescendant={typed && options.length ? `bx-cmp-o${at}` : undefined}
          onKeyDown={(e) => {
            const n = options.length;
            if ((e.key === "ArrowDown" || e.key === "ArrowUp") && n && typed) {
              e.preventDefault();
              const to = (at + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
              setAt(to);
              document.getElementById(`bx-cmp-o${to}`)?.scrollIntoView({ block: "nearest" });
            }
            if (e.key === "Escape" && onCancel && !query) {
              e.preventDefault();
              onCancel();
            }
            const chosen = options[at] ?? options[0];
            if (e.key === "Enter" && chosen) {
              e.preventDefault();
              onPick(chosen);
            }
          }}
        />
      </label>
      {options.length ? (
        <div className="bx-panel bx-cmp-opts">
          {options.map((o, i) => (
            <Fragment key={`${o.kind}:${o.id}`}>
              {o.group && o.group !== options[i - 1]?.group ? (
                <h3 className="bx-cmp-grp">{o.group}</h3>
              ) : null}
              <button
                type="button"
                className="bx-cmp-opt"
                id={`bx-cmp-o${i}`}
                data-at={typed && i === at ? "" : undefined}
                onClick={() => onPick(o)}
              >
                <Disc side={o.side} size={36} />
                <span>
                  <b>{o.name}</b>
                  {o.line ? <small>{o.line}</small> : null}
                </span>
                <Scale size={17} aria-hidden />
              </button>
            </Fragment>
          ))}
        </div>
      ) : typed ? (
        <p className="bx-quiet">
          {mode.kind === "any" || mode.kind === "organization"
            ? `Nothing found for "${query.trim()}"`
            : `No ${placeholder} found for "${query.trim()}"`}
        </p>
      ) : null}
    </section>
  );
}
