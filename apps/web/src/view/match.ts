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
import { alike, extreme, inkOn, plainName, sideOf, type SideView } from "./side";
import { gameClock, type Times } from "./time";

/**
 * What the Bearing screens need to know about a match, worked out once from the domain model.
 * The rules behind it are in docs/BRAND.md: a team is a flat disc, a thing won is a flat dot,
 * and how much is shown depends on the room there is. Every word here is derived from match
 * state; nothing is guessed.
 */

/** Fixed colours for fields of more than two, in starting order. */
const FIELD = ["#00c978", "#ff8a00", "#7a5cff", "#19a8ff"];

/** One stop on the line of a series: a map or a game, or where the winner goes next. */
export interface Stop {
  kind: "done" | "now" | "next" | "later" | "end";
  label: string;
  sub: string;
  /** The side that won it, or "draw". */
  winner?: number | "draw";
  /** The game being played, for the stop that opens into its detail. */
  game?: GameResult;
}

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

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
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
  const gameIndex = game ? match.games.indexOf(game) : -1;
  const unit = cap(discipline.unit.one);
  const live = match.status === "live";
  const d = discipline.id;
  const single = match.bestOf === 1;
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

  let status: string;
  if (live && veiled) status = "Live";
  else if (live) {
    if (solo && race === "knockout") status = `Live · ${left} of ${sides.length} still in`;
    else if (solo && race === "time-attack") status = "Live · setting times";
    else if (solo) status = `Live · ${standings[0]?.side.name ?? ""} leads`;
    else if (!game) {
      // Between two games: say what has just been decided.
      const done = match.games.findLast((g) => g.status === "finished");
      if (!done) status = "Live";
      else if (done.winner === "draw" || done.winner === undefined) status = `${done.label} drawn`;
      else status = `${done.label} to ${sides[done.winner]?.name ?? ""}`;
    } else if (d === "cs2" && game.rounds)
      status = `Live · map ${gameIndex + 1} · round ${game.rounds.length + 1}`;
    else if (d === "lol" && game.clock !== undefined)
      status = `Live · game ${gameIndex + 1} · ${gameClock(game.clock)} played`;
    else if (d === "rocket-league" && game.clock !== undefined)
      status = `Live · game ${gameIndex + 1} · ${rocketLeft(game)}`;
    else if (d === "chess")
      status = single
        ? `Live · move ${game.chess?.move ?? 1}`
        : `Live · game ${gameIndex + 1} · move ${game.chess?.move ?? 1}`;
    else status = `Live · ${discipline.unit.one} ${gameIndex + 1}`;
  } else if (match.withdrawn) {
    // The organiser took it out of the event before it was over (`lichess.store`).
    status = "Withdrawn by the organiser";
  } else if (match.lapsed) {
    // Said to be under way long past when it can have ended: how it went is not known.
    status = "Result pending";
  } else if (match.status === "scheduled") {
    status = `${times.day(match.scheduledAt, now)} · ${times.clock(match.scheduledAt)}`;
    if (resumes) status = `Continues ${status.replace(/^[A-Z]/, (c) => c.toLowerCase())}`;
  } else {
    const w = winnerOf(match);
    // "Ended", never "Final": a final is a round of an event.
    status = w === "draw" ? "Drawn" : w === undefined ? "Ended" : `${sides[w]?.name ?? ""} won`;
    // A time attack is not won: its first is the fastest.
    if (race === "time-attack" && typeof w === "number") status = `${sides[w]?.name ?? ""} fastest`;
    // A field whose source stopped before the last were placed: who won is not known.
    if (solo && unplaced) status = "Ended, winner not known yet";
  }

  // The score to lead with is the smallest thing that has a real score.
  const inGame = live && (d === "cs2" || d === "rocket-league") && game?.scores;
  let headline = inGame ? game.scores!.map(String) : series.map(formatPoints);
  let subs: [string, string, string] = ["", single ? "" : bestOf(match.bestOf), ""];
  const many = discipline.unit.many;
  const count = (n: number) => `${formatPoints(n)} ${n === 1 ? discipline.unit.one : many}`;
  if (solo) {
    headline = [
      game?.cup
        ? `Round ${game.cup.round}`
        : live && race === "knockout"
          ? `${left} of ${sides.length} still in`
          : live
            ? "Live"
            : race === "time-attack" && standings[0] && !veiled
              ? `${standings[0].side.name} fastest`
              : unplaced
                ? "Winner not known yet"
                : wins(standings[0]?.side) || status,
    ];
    // Each with what they have: points, a time, or in a knockout nothing but their place.
    const times = (game ?? last)?.times;
    const withValue = (s: (typeof standings)[number]) =>
      times
        ? `${s.side.name} ${raceTime(times[s.index] ?? -1)}`
        : race === "knockout" || match.status === "scheduled"
          ? s.side.name
          : `${s.side.name} ${s.points}`;
    // A field of many names the first few and counts the rest.
    const rest = standings.slice(2);
    subs = [
      standings[0]
        ? `${withValue(standings[0])}${!times && race !== "knockout" && !veiled && match.status !== "scheduled" ? " points" : ""}`
        : "",
      standings[1] ? withValue(standings[1]) : "",
      rest.length > 4
        ? // Of a knockout being raced, the ones still in it are counted, not everyone who began.
          `${rest.slice(0, 2).map(withValue).join(" · ")} · ${(live && race === "knockout" ? left - 2 : rest.length) - 2} more`
        : rest.map(withValue).join(" · "),
    ];
  } else if (inGame) {
    subs = [
      count(series[0] ?? 0),
      d === "cs2" ? game.label : bestOf(match.bestOf),
      count(series[1] ?? 0),
    ];
  } else if (d === "lol" && game?.scores) {
    subs = [
      `${game.scores?.[0] ?? 0} kills`,
      bestOf(match.bestOf),
      `${game.scores?.[1] ?? 0} kills`,
    ];
  } else if (d === "chess") {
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
    subs =
      first === undefined
        ? ["", middle, ""]
        : [first === 0 ? "White" : "Black", middle, first === 0 ? "Black" : "White"];
    // A single game in progress has no score yet; its move count leads instead.
    if (single && game) headline = [`Move ${game.chess?.move ?? 1}`];
  } else if (single && last?.status === "finished") {
    subs = ["", last.label, ""];
  }
  // Kept to watch later: nothing that the games would say.
  if (veiled) {
    headline = [];
    subs = ["", single ? "" : bestOf(match.bestOf), ""];
  }

  const games = match.games.map((g, i) => gameDot(g, i, sides, unit));
  const seriesDots = match.status === "finished" ? games.filter((x) => x.k !== "open") : games;
  let rows: Dot[][];
  if (solo) rows = [cupDots(game ?? last, sides)];
  else if (d === "cs2" && game?.rounds) rows = roundRows(game, sides);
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
    live,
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

/** The small line under a match's title: its game and event, or for a field, who is in it. */
export function lineOf(view: MatchView): string {
  const line = `${view.discipline.short} · ${view.event}`;
  if (!view.solo) return line;
  const known = view.sides.filter((s) => s.id).map((s) => s.name);
  // A field of many: the first few, and how many more.
  const named =
    known.length > 6
      ? `${known.slice(0, 4).join(", ")} and ${known.length - 4} more`
      : known.join(", ");
  return `${line} · ${known.length ? named : "field not decided yet"}`;
}

/** "A v B", or the event when there is a whole field. */
export function titleOf(view: MatchView): string {
  if (view.solo) return view.where;
  return view.sides.map((s) => s.name).join(" vs ");
}

/** The series as a line of stops: what is done, what is on, what is still to come, and where the winner goes. */
export function stopsOf(atlas: Atlas, view: MatchView, times: Times): Stop[] {
  const { match, sides, discipline } = view;
  const d = discipline.id;
  // A single game is not a series, and there is nothing to draw as a line.
  if (match.bestOf === 1 && !view.solo) return [];
  const series = seriesScore(match);
  const need = Math.floor(match.bestOf / 2) + 1;
  const over = match.status === "finished";
  const played = match.games.filter((g) => g.status === "finished").length;
  // Games that will certainly be played: those already done plus what the leader still needs.
  const certain = played + Math.max(0, need - Math.max(0, ...series));
  const nextIndex = match.games.findIndex((g) => g.status === "scheduled");
  const hasLive = match.games.some((g) => g.status === "live");
  const short = match.games.length > 5;

  const stops: Stop[] = match.games.map((g, i): Stop => {
    const name =
      d === "cs2"
        ? g.label
        : view.solo
          ? g.label
          : short && g.status !== "live"
            ? `G${i + 1}`
            : `Game ${i + 1}`;
    if (g.status === "finished") {
      let sub = "";
      if (view.solo) sub = `${sides[typeof g.winner === "number" ? g.winner : 0]?.name ?? ""} won`;
      else if (d === "lol") sub = g.clock ? `${Math.round(g.clock / 60)} min` : "";
      else if (d === "chess")
        sub = g.winner === "draw" ? "Draw" : `${sides[g.winner as number]?.name ?? ""} won`;
      else if (g.scores) sub = g.scores.join("–");
      // Only who won it is known.
      if (!sub && typeof g.winner === "number") sub = `${sides[g.winner]?.label ?? ""} won`;
      return { kind: "done", label: name, sub, winner: g.winner };
    }
    if (g.status === "live") {
      let sub = "";
      if (d === "cs2" && g.rounds) sub = `Round ${g.rounds.length + 1}, first to 13`;
      else if (d === "lol" && g.clock !== undefined)
        sub = `${gameClock(g.clock)} · kills ${(g.scores ?? [0, 0]).join("–")}`;
      else if (d === "rocket-league" && g.clock !== undefined)
        sub = g.clock > 300 ? `Overtime ${rocketClock(g)}` : `${rocketClock(g)} left`;
      else if (d === "chess") sub = `Move ${g.chess?.move ?? 1}`;
      else if (g.cup) sub = `Round ${g.cup.round} · first to ${g.cup.limit}, then one round`;
      return { kind: "now", label: name, sub: sub || "Being played", game: g };
    }
    if (over) return { kind: "later", label: name, sub: "Not needed" };
    if (i === nextIndex && !hasLive && match.status === "live")
      return { kind: "next", label: name, sub: "Next" };
    return { kind: "later", label: name, sub: i < certain ? "" : "If needed" };
  });

  const ahead = match.next?.winner ? atlas.match(match.next.winner) : undefined;
  if (ahead) {
    // Once the match is over the line ends in who went on, not in a time that has passed.
    const won = over ? winnerOf(match) : undefined;
    const through = typeof won === "number" ? sides[won] : undefined;
    if (!over || through)
      stops.push({
        kind: "end",
        label: roundNamed(atlas, ahead)?.name ?? "Next",
        sub: through
          ? `${through.label} went on`
          : `${times.weekday(ahead.scheduledAt)} ${times.dayOfMonth(ahead.scheduledAt)}, ${times.clock(ahead.scheduledAt)}`,
        winner: typeof won === "number" ? won : undefined,
      });
  }
  return stops;
}

/** Where a match sits in its event and what the winner plays for, in a sentence. */
export function placeOf(
  atlas: Atlas,
  view: MatchView,
  now: number,
  times: Times,
  /** Where the stage itself puts the match, where it says more than the round's name. */
  spot?: string,
): string {
  const { match, tournament } = view;
  const stage = atlas.stageOf(match);
  const round = roundNamed(atlas, match);
  const where =
    spot ??
    (stage.format === "round-robin" || stage.format === "swiss"
      ? `${round?.name ?? stage.name} of the ${stage.name.toLowerCase()}`
      : heat(atlas, match).replace(/finals$/, "final"));
  const ahead = match.next?.winner ? atlas.match(match.next.winner) : undefined;
  let next = "";
  if (ahead) {
    const round2 = (roundNamed(atlas, ahead)?.name ?? "next round")
      .toLowerCase()
      .replace(/finals$/, "final");
    const waiting = ahead.sides.find(
      (s) => s.competitorId && !match.sides.some((x) => x.competitorId === s.competitorId),
    );
    const when = `${times.day(ahead.scheduledAt, now)} at ${times.clock(ahead.scheduledAt)}`;
    const through =
      (stage.rules?.advancePerMatch ?? 1) > 1
        ? `The top ${stage.rules?.advancePerMatch === 2 ? "two" : stage.rules?.advancePerMatch} go`
        : "The winner goes";
    const w = winnerOf(match);
    const winner = typeof w === "number" ? view.sides[w] : undefined;
    next =
      match.status === "finished"
        ? // Said only while it is still ahead of them.
          winner && ahead.sides.length === 2 && ahead.status !== "finished"
          ? ` ${winner.name} ${winner.plural ? "go" : "goes"} to the ${round2}, ${lower(when)}.`
          : ""
        : waiting && ahead.sides.length === 2
          ? ` ${through} to the ${round2} against ${plainName(atlas, waiting.competitorId)}, ${lower(when)}.`
          : ` ${through} to the ${round2}, ${lower(when)}.`;
  } else if (/final/i.test(round?.name ?? "") && match.status !== "finished") {
    next = " The winner takes the title.";
  }
  return `${cap(where)}, ${tournament.name}.${next}`;
}

function lower(s: string): string {
  return /^(Today|Tomorrow|Yesterday)/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : `on ${s}`;
}
