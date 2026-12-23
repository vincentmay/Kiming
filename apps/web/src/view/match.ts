import {
  type Atlas,
  type Discipline,
  formatPoints,
  type GameResult,
  liveGame,
  type Match,
  raceTime,
  seriesScore,
  type Tournament,
  winnerOf,
} from "@bearing/domain";
import { cupDots, type Dot, gameDot, roundRows } from "./dots";
import { heat, inSentence, roundLabel, roundNamed } from "./rounds";
import { alike, extreme, inkOn, sideOf, type SideView } from "./side";
import { gameClock, type Times } from "./time";
import { capital } from "./words";

/**
 * Where a competitor stands in a field of more than two: their place once they are out or the
 * match is over, and in a heat by points their place so far. Undefined while they still race
 * in a knockout, or are not in it.
 */
export function fieldPlace(view: MatchView, id: string): number | undefined {
  const index = view.match.sides.findIndex((s) => s.competitorId === id);
  if (index < 0 || view.veiled || view.match.status === "scheduled") return undefined;
  const order = view.match.ranking ?? [];
  const at = order.indexOf(index);
  // A knockout being raced lists only those already out, below everyone still in.
  if (at >= 0) return view.match.sides.length - order.length + at + 1;
  if (view.race === "knockout") return undefined;
  const place = view.standings.findIndex((s) => s.index === index);
  return place >= 0 ? place + 1 : undefined;
}

/**
 * What the Bearing screens need to know about a match, worked out once from the domain model.
 * The rules behind it are in docs/BRAND.md: a team is a flat disc, a thing won is a flat dot,
 * and how much is shown depends on the room there is. Every word here is derived from match
 * state; nothing is guessed.
 */

/** Fixed colours for fields of more than two, in starting order. */
const FIELD = ["#00c978", "#ff8a00", "#7a5cff", "#19a8ff"];

export interface MatchView {
  match: Match;
  discipline: Discipline;
  tournament: Tournament;
  event: string;
  /** Where in the event this match sits: "Semifinals", "Round 3". */
  where: string;
  sides: SideView[];
  /** More than two competitors: there is no "a v b", only a field and its standings. */
  solo: boolean;
  /** The score to lead with, one entry per side; a single entry when there is no score yet. */
  headline: string[];
  status: string;
  live: boolean;
  /** Begun and to be continued: some games are played, the next is yet to come. */
  resumes: boolean;
  /** The game being played, if one is. */
  game?: GameResult;
  /** Left, middle and right of the small line under the score. */
  subs: [string, string, string];
  /** The small form: rows of dots. */
  rows: Dot[][];
  /** One dot per map or game, for a row. */
  series: Dot[];
  standings: { side: SideView; index: number; points: number; finalist: boolean }[];
  /**
   * The viewer keeps the result to watch later: there is no score, no winner and nobody ahead,
   * only the state. The standings keep the sides in the order they are named, with no points.
   */
  veiled: boolean;
  /** Over, with this many at the top whose order is not known: nobody is said to have won. */
  unplaced: number;
  /** A side of it came through a result kept hidden, and is kept back with it. */
  masked: boolean;
  /** A Trackmania field raced against the clock, or round by round until one is left. */
  race?: "time-attack" | "knockout";
}

/** Which side has White in a chess match's game being played, or the next one; else the last. */
function piecesOf(atlas: Atlas, match: Match): 0 | 1 | undefined {
  if (atlas.tournament(match.tournamentId)?.discipline !== "chess") return undefined;
  const game =
    match.games.find((g) => g.status === "live") ??
    match.games.find((g) => g.status === "scheduled") ??
    match.games.at(-1);
  const first = match.firstSide ?? game?.firstSide;
  return first === 0 || first === 1 ? first : undefined;
}

/**
 * Who can still fill an open slot, where one match feeds it and both its sides are known:
 * "Vitality or Aurora", not "Winner of Semifinal 2". Of a match with both slots open, each is
 * given one of the two matches that lead there, in their order.
 */
function openSlot(
  atlas: Atlas,
  match: Match,
  slot: number,
): { name: string; short: string } | undefined {
  const known = new Set(match.sides.map((s) => s.competitorId).filter(Boolean));
  const feeds = atlas
    .matchesOf(match.tournamentId)
    .filter(
      (m) =>
        (m.next?.winner === match.id || m.next?.loser === match.id) &&
        !m.sides.some((s) => s.competitorId && known.has(s.competitorId)),
    );
  const open = match.sides.flatMap((s, i) => (s.competitorId ? [] : [i]));
  if (feeds.length !== open.length) return undefined;
  const ids = feeds[open.indexOf(slot)]!.sides.map((s) => s.competitorId);
  if (ids.length !== 2 || !ids[0] || !ids[1]) return undefined;
  return eitherOf(atlas, ids[0], ids[1]);
}

/** "Vitality or Aurora": the two an open side is between, in short names where the full are long. */
function eitherOf(atlas: Atlas, x: string, y: string): { name: string; short: string } {
  const [a, b] = [sideOf(atlas, x), sideOf(atlas, y)];
  const short = `${a.label} or ${b.label}`;
  const name = `${a.name} or ${b.name}`;
  return { name: name.length > 30 ? short : name, short };
}

/** Whether there is something to say of who plays: one side at least, or who can still fill it. */
export function sidesKnown(atlas: Atlas, match: Match): boolean {
  return (
    match.sides.some((s) => s.competitorId) ||
    match.sides.every((s, i) => !!s.maybe?.length || !!openSlot(atlas, match, i))
  );
}

/** Whether an event has a result the viewer keeps hidden: what adds results up would tell it. */
export function keepsResults(matches: Match[]): boolean {
  return matches.some((m) => m.veiled && m.status === "finished");
}

function sidesOf(atlas: Atlas, match: Match, subject?: string): SideView[] {
  // Two sides with no colours of their own, as chess players always are in a match and a team
  // can be: one takes ink, the other the surface colour. Ink goes to the one the page is about,
  // else to the one the viewer follows, else to the first named.
  const chess = atlas.tournament(match.tournamentId)?.discipline === "chess";
  const ids = match.sides.map((s) => s.competitorId);
  const inked =
    subject && ids.includes(subject)
      ? ids.indexOf(subject)
      : atlas.followsCompetitor(ids[1]) && !atlas.followsCompetitor(ids[0])
        ? 1
        : 0;
  const sides = match.sides.map((s, i): SideView => {
    if (!s.competitorId) {
      // Who came through a result kept hidden: both who could have, where they are two.
      const two =
        s.maybe?.length === 2
          ? eitherOf(atlas, s.maybe[0]!, s.maybe[1]!)
          : openSlot(atlas, match, i);
      const name =
        two?.name ??
        s.placeholder
          ?.replace(/^(.+) · (\d+\w\w)$/, (_, from: string, place: string) => `${place} of ${from}`)
          .replace(/ of (.+)$/, (_, from: string) => ` of ${inSentence(roundLabel(from))}`) ??
        "To be decided";
      return {
        id: null,
        name,
        label: two?.short ?? name,
        short: "",
        color: "var(--sunk)",
        ink: "var(--ink)",
        plural: false,
      };
    }
    const side = sideOf(atlas, s.competitorId);
    if (chess) {
      // A game of chess is drawn in the pieces' colours, never in the players' own.
      side.color = "var(--ink)";
      side.ink = inkOn(side.color);
      side.own = undefined;
      side.mono = undefined;
    }
    if (match.sides.length > 2) {
      side.color = FIELD[i % FIELD.length] ?? "var(--ink)";
      side.ink = "#000";
    }
    return side;
  });
  const [a, b] = sides;
  // At the board the colours are the pieces': whoever has White in the game being played, or
  // the next one, is drawn white, the other black, in either theme.
  const white = piecesOf(atlas, match);
  if (sides.length === 2 && a && b && white !== undefined) {
    for (const [i, side] of [a, b].entries()) {
      if (side.color !== "var(--ink)") continue;
      side.color = i === white ? "#fff" : "#000";
      side.ink = i === white ? "#000" : "#fff";
    }
  } else if (sides.length === 2 && a && b && a.color === "var(--ink)" && b.color === "var(--ink)") {
    const pale = inked === 0 ? b : a;
    pale.color = "var(--surface)";
    pale.ink = "var(--ink)";
  }
  if (sides.length === 2 && a?.id && b?.id && alike(a.color, b.color)) {
    // The second-named team falls back to its second colour, then to ink. A second colour
    // that is nearly black or nearly white cannot be told from the page in one of the two
    // modes, so it counts as having none.
    const second = atlas.colors(b.id).secondary;
    b.color = alike(a.color, second) || extreme(second) ? "var(--ink)" : second;
    b.ink = inkOn(b.color);
  }
  return sides;
}

const COUNT: Record<number, string> = { 1: "one", 3: "three", 5: "five", 7: "seven" };

export function bestOf(n: number): string {
  return `Best of ${COUNT[n] ?? n}`;
}

/** Time left in a Rocket League game, or how far into overtime it is. */
export function rocketClock({ clock = 0 }: { clock?: number }): string {
  return clock > 300 ? `+${gameClock(clock - 300)}` : gameClock(300 - clock);
}

/** The Rocket League clock in words: "1:12 left", or "overtime +0:30". */
function rocketLeft(game: GameResult): string {
  const clock = rocketClock(game);
  return clock.startsWith("+") ? `overtime ${clock}` : `${clock} left`;
}

function wins(side: SideView | undefined): string {
  return side ? `${side.name} ${side.plural ? "win" : "wins"}` : "";
}

type Race = NonNullable<MatchView["race"]>;
type Standing = MatchView["standings"][number];

/** What a list or a card needs of a match, and what its status and its score are said from. */
interface Read {
  atlas: Atlas;
  match: Match;
  discipline: Discipline;
  sides: SideView[];
  /** A field of more than two. */
  solo: boolean;
  /** The game being played. */
  game: GameResult | undefined;
  gameIndex: number;
  race: Race | undefined;
  /** How many are still without a place. */
  left: number;
  /** Over, with more than one without a place (`fieldPlaces` in the domain). */
  unplaced: boolean;
  standings: Standing[];
}

/** What is being played now, in words, results not hidden. */
function liveStatus({
  match,
  discipline,
  sides,
  solo,
  game,
  gameIndex,
  race,
  left,
  standings,
}: Read) {
  if (solo && race === "knockout") return `Live · ${left} of ${sides.length} still in`;
  if (solo && race === "time-attack") return "Live · setting times";
  if (solo) return `Live · ${standings[0]?.side.name ?? ""} leads`;
  if (!game) {
    // Between two games: say what has just been decided.
    const done = match.games.findLast((g) => g.status === "finished");
    if (!done) return "Live";
    if (done.winner === "draw" || done.winner === undefined) return `${done.label} drawn`;
    return `${done.label} to ${sides[done.winner]?.name ?? ""}`;
  }
  const d = discipline.id;
  const n = gameIndex + 1;
  if (d === "cs2" && game.rounds) return `Live · map ${n} · round ${game.rounds.length + 1}`;
  if (d === "lol" && game.clock !== undefined)
    return `Live · game ${n} · ${gameClock(game.clock)} played`;
  if (d === "rocket-league" && game.clock !== undefined)
    return `Live · game ${n} · ${rocketLeft(game)}`;
  if (d === "chess") {
    const move = `move ${game.chess?.move ?? 1}`;
    return match.bestOf === 1 ? `Live · ${move}` : `Live · game ${n} · ${move}`;
  }
  return `Live · ${discipline.unit.one} ${n}`;
}

/** Where a match stands, in a few words: when it is, what is being played, or how it went. */
function statusOf(read: Read, resumes: boolean, now: number, times: Times): string {
  const { match, sides, solo, race, unplaced } = read;
  if (match.status === "live") return match.veiled ? "Live" : liveStatus(read);
  // The organiser took it out of the event before it was over (`lichess.store`).
  if (match.withdrawn) return "Withdrawn by the organiser";
  // Said to be under way long past when it can have ended: how it went is not known.
  if (match.lapsed) return "Result pending";
  if (match.status === "scheduled") {
    const when = `${times.day(match.scheduledAt, now)} · ${times.clock(match.scheduledAt)}`;
    return resumes ? `Continues ${when.replace(/^[A-Z]/, (c) => c.toLowerCase())}` : when;
  }
  // A field whose source stopped before the last were placed: who won is not known.
  if (solo && unplaced) return "Ended, winner not known yet";
  const w = winnerOf(match);
  // "Ended", never "Final": a final is a round of an event.
  if (w === undefined) return "Ended";
  if (w === "draw") return "Drawn";
  // A time attack is not won: its first is the fastest.
  return `${sides[w]?.name ?? ""} ${race === "time-attack" ? "fastest" : "won"}`;
}

type Subs = [string, string, string];

/** A field: what leads it now or who won, and under it the first few with what they have. */
function fieldLead(read: Read, status: string): { headline: string[]; subs: Subs } {
  const { match, sides, game, race, left, unplaced, standings } = read;
  const live = match.status === "live";
  const veiled = !!match.veiled;
  const headline = game?.cup
    ? `Round ${game.cup.round}`
    : live && race === "knockout"
      ? `${left} of ${sides.length} still in`
      : live
        ? "Live"
        : race === "time-attack" && standings[0] && !veiled
          ? `${standings[0].side.name} fastest`
          : unplaced
            ? "Winner not known yet"
            : wins(standings[0]?.side) || status;
  // Each with what they have: points, a time, or in a knockout nothing but their place.
  const times = (game ?? match.games.at(-1))?.times;
  const placed = race === "knockout" || match.status === "scheduled";
  const withValue = (s: Standing) =>
    times
      ? `${s.side.name} ${raceTime(times[s.index] ?? -1)}`
      : placed
        ? s.side.name
        : `${s.side.name} ${s.points}`;
  // A field of many names the first few and counts the rest.
  const rest = standings.slice(2);
  return {
    headline: [headline],
    subs: [
      standings[0]
        ? `${withValue(standings[0])}${!times && !placed && !veiled ? " points" : ""}`
        : "",
      standings[1] ? withValue(standings[1]) : "",
      rest.length > 4
        ? // Of a knockout being raced, the ones still in it are counted, not everyone who began.
          `${rest.slice(0, 2).map(withValue).join(" · ")} · ${(live && race === "knockout" ? left - 2 : rest.length) - 2} more`
        : rest.map(withValue).join(" · "),
    ],
  };
}

/**
 * The score a match is led with, the smallest thing that has a real one, and what stands under
 * it: something for each side, and something between the two.
 */
function leadOf(read: Read, status: string): { headline: string[]; subs: Subs } {
  const { atlas, match, discipline, game, gameIndex } = read;
  const d = discipline.id;
  const live = match.status === "live";
  const single = match.bestOf === 1;
  const length = single ? "" : bestOf(match.bestOf);
  // Kept to watch later: nothing that the games would say.
  if (match.veiled) return { headline: [], subs: ["", length, ""] };
  if (read.solo) return fieldLead(read, status);
  const series = seriesScore(match);
  const headline = series.map(formatPoints);
  if (live && (d === "cs2" || d === "rocket-league") && game?.scores) {
    const count = (n: number) =>
      `${formatPoints(n)} ${n === 1 ? discipline.unit.one : discipline.unit.many}`;
    return {
      headline: game.scores.map(String),
      subs: [
        count(series[0] ?? 0),
        d === "cs2" ? game.label : bestOf(match.bestOf),
        count(series[1] ?? 0),
      ],
    };
  }
  if (d === "lol" && game?.scores)
    return {
      headline,
      subs: [`${game.scores[0] ?? 0} kills`, bestOf(match.bestOf), `${game.scores[1] ?? 0} kills`],
    };
  if (d === "chess") {
    // In a match of several games the colours change; they are said for the game being
    // played, or the one that is next. Once it is over there is nothing to say.
    const next = game ?? match.games.find((g) => g.status === "scheduled");
    const first = (single ? match.games[0] : next)?.firstSide;
    const begun = match.games.filter((g) => g.status !== "scheduled").length;
    const middle = single
      ? (roundNamed(atlas, match)?.name ?? "")
      : match.status === "finished"
        ? `${begun} games`
        : `Game ${Math.max(1, game ? gameIndex + 1 : begun + 1)} of ${match.bestOf}`;
    return {
      // A single game in progress has no score yet; its move count leads instead.
      headline: single && game ? [`Move ${game.chess?.move ?? 1}`] : headline,
      subs:
        first === undefined
          ? ["", middle, ""]
          : [first === 0 ? "White" : "Black", middle, first === 0 ? "Black" : "White"],
    };
  }
  const last = match.games.at(-1);
  if (single && last?.status === "finished") return { headline, subs: ["", last.label, ""] };
  return { headline, subs: ["", length, ""] };
}

export function summarize(
  atlas: Atlas,
  match: Match,
  now: number,
  times: Times,
  /** The team or player the page is about, if it is about one. */
  subject?: string,
): MatchView {
  const tournament = atlas.tournamentOf(match);
  const discipline = atlas.discipline(tournament.discipline);
  const sides = sidesOf(atlas, match, subject);
  const solo = sides.length > 2;
  const series = seriesScore(match);
  const game = liveGame(match);
  const unit = capital(discipline.unit.one);
  const resumes =
    !match.lapsed &&
    !match.withdrawn &&
    match.status === "scheduled" &&
    match.games.some((g) => g.status === "finished");

  const last = match.games.at(-1);
  const points = (game ?? last)?.scores ?? series;
  const finalists = (game ?? last)?.cup?.finalists ?? [];
  const order = match.ranking;
  const veiled = !!match.veiled;
  const standings = sides
    .map((side, index) => ({
      side,
      index,
      points: points[index] ?? 0,
      finalist: finalists.includes(index),
    }))
    .sort((x, y) =>
      veiled
        ? x.index - y.index
        : order
          ? order.indexOf(x.index) - order.indexOf(y.index)
          : y.points - x.points,
    );

  // A Trackmania field raced against the clock, or round by round until one is left.
  const race = tournament.stages.find((s) => s.id === match.stageId)?.rules?.race;
  const left = sides.length - (order?.length ?? 0);
  // Over, with more than one without a place (`fieldPlaces` in the domain).
  const unplaced = match.status === "finished" && !!order && left > 1;

  const read: Read = {
    atlas,
    match,
    discipline,
    sides,
    solo,
    game,
    gameIndex: game ? match.games.indexOf(game) : -1,
    race,
    left,
    unplaced,
    standings,
  };
  const status = statusOf(read, resumes, now, times);
  const { headline, subs } = leadOf(read, status);

  const games = match.games.map((g, i) => gameDot(g, i, sides, unit));
  const seriesDots = match.status === "finished" ? games.filter((x) => x.k !== "open") : games;
  let rows: Dot[][];
  if (solo) rows = [cupDots(game ?? last, sides)];
  else if (discipline.id === "cs2" && game?.rounds) rows = roundRows(game, sides);
  else rows = [seriesDots];

  return {
    match,
    discipline,
    tournament,
    event: tournament.short,
    where: heat(atlas, match),
    sides,
    solo,
    headline,
    status,
    live: match.status === "live",
    resumes,
    game,
    subs,
    rows,
    series: solo ? (rows[0] ?? []) : seriesDots,
    standings,
    veiled,
    unplaced: unplaced ? left : 0,
    masked: match.sides.some((s) => s.maybe),
    race,
  };
}
