import { formatPoints, seriesScore, winnerOf } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronRight, Eye, LayoutGrid, Rows3, Star, Zap } from "lucide-react";
import { type PointerEvent, type ReactNode, useSyncExternalStore } from "react";
import { nameSides, prefsNow, usePrefs } from "~/viewer/prefs";
import type { Board } from "~/view/board";
import { MainWatch, type Watching, offersWatch, watch as play } from "~/parts/streams/streams";
import { Go } from "~/parts/links";
import type { MatchView } from "~/view/match";
import type { SideView } from "~/view/side";
import { roundNamed } from "~/view/rounds";
import { CardSky, light } from "~/ui/sky/sky";
import { said } from "~/parts/chess/judge";
import { until } from "~/view/time";
import { usePrevious } from "~/view/trail";
import { timeControlOf } from "~/screens/match/match";
import { MatchCalendar } from "~/parts/alerts/calendar";
import { MatchNotify } from "~/parts/alerts/alerts";
import { Disc } from "~/parts/marks/disc";
import { EventMark } from "~/parts/marks/event";
import { fact, type FactIn, Meta } from "~/ui/facts";
import { Later, revealed, Score } from "~/parts/score/score";
import { Ping } from "~/ui/ping";
import { Tick } from "~/ui/tick";
import { TopCard } from "~/ui/sky/top-card";

const ROOM = "(min-width: 1100px) and (min-height: 720px)";

/** True when the window has room for the large card: wide enough, and not short. */
export function useRoom(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const query = window.matchMedia(ROOM);
      query.addEventListener("change", listener);
      return () => query.removeEventListener("change", listener);
    },
    () => window.matchMedia(ROOM).matches,
    () => false,
  );
}

/**
 * How far ahead the first side is, from -1 to 1: the series first, then the game being played.
 * It decides how much of the card's sky each side's colour takes.
 */
export function leadOf(view: MatchView): number {
  const { match, game } = view;
  if (view.solo || view.sides.length !== 2) return 0;
  const series = seriesScore(match);
  const need = Math.max(1, Math.ceil(match.bestOf / 2));
  let lead = ((series[0] ?? 0) - (series[1] ?? 0)) / need;
  const [a, b] = game?.scores ?? [];
  if (a !== undefined && b !== undefined && a + b > 0) {
    // A map to thirteen, a game of goals, a fight in kills: how far apart they are in it.
    const most = view.discipline.id === "cs2" ? 13 : Math.max(a, b, 4);
    lead += ((a - b) / most) * 0.5;
  }
  return Math.max(-1, Math.min(1, lead));
}

/** How far a side's colour reaches and how strong it is, as factors of the card's own measure. */
function lights(view: MatchView): [[number, number], [number, number]] {
  const status = view.match.status;
  if (status === "finished") {
    const w = winnerOf(view.match);
    if (w === 0)
      return [
        [1.15, 1],
        [0.6, 0.16],
      ];
    if (w === 1)
      return [
        [0.6, 0.16],
        [1.15, 1],
      ];
    return [
      [0.8, 0.5],
      [0.8, 0.5],
    ];
  }
  if (status === "live") {
    const lead = leadOf(view);
    return [
      [1 + 0.24 * lead, 0.8 + 0.2 * lead],
      [1 - 0.24 * lead, 0.8 - 0.2 * lead],
    ];
  }
  // Before the start both wait.
  return [
    [0.8, 0.5],
    [0.8, 0.5],
  ];
}

/**
 * The colour a side gives the sky. A player's own signature, since in chess a side's colour is
 * that of its pieces; a team's own colour, even one too pale or too dark to draw on the page's
 * ground, since the sky is neither.
 */
function toneOf(board: Board, side: SideView): string | undefined {
  const c = side.id ? board.atlas.competitor(side.id) : undefined;
  if (c?.kind === "player") return board.atlas.signature(c).primary;
  const own = c?.colors?.primary;
  if (own?.startsWith("#")) return own;
  return side.color.startsWith("#") ? side.color : undefined;
}

/**
 * The light each of a match's two sides gives the sky of a card it is drawn on (`CardSky`):
 * its colour, as far and as strong as the match stands for it. To spread on the side's mark.
 */
export function sideLights(
  view: MatchView,
  board: Board,
  reach = 560,
): [{ "data-light"?: string }, { "data-light"?: string }] {
  const [a, b] = view.sides;
  const [la, lb] = lights(view);
  return [
    a ? light(toneOf(board, a), reach * la[0], la[1]) : {},
    b ? light(toneOf(board, b), reach * lb[0], lb[1]) : {},
  ];
}

/** The state of a match as a small tag: live, starting within the hour, later, or over. */
export function StateTag({ view, now }: { view: MatchView; now: number }) {
  const { match } = view;
  if (view.live)
    return (
      <span className="bx-tag">
        <Ping />
        Live
      </span>
    );
  // "Ended", not "Final": a final is a round of an event.
  if (match.status === "finished")
    return (
      <span className="bx-tag" data-k="done">
        Ended
      </span>
    );
  if (match.withdrawn)
    return (
      <span className="bx-tag" data-k="done">
        Withdrawn
      </span>
    );
  if (match.lapsed)
    return (
      <span className="bx-tag" data-k="done">
        Result pending
      </span>
    );
  const soon = Date.parse(match.scheduledAt) - now < 60 * 60_000;
  return (
    <span className="bx-tag" data-k={soon ? "soon" : "later"}>
      {view.resumes ? "Continues" : "Starts"} {until(match.scheduledAt, now)}
    </span>
  );
}

/** The maps or games of the series, as small chips: what is done, what is on, what may come. */
function Chips({ view }: { view: MatchView }) {
  const { match, sides } = view;
  if (view.solo || match.bestOf < 2 || match.games.length < 2) return null;
  // A long match (fourteen games of chess) is not a row of chips, and a match that has not
  // begun has nothing to say in them yet.
  if (match.games.length > 5 || match.games.every((g) => g.status === "scheduled")) return null;
  return (
    <div className="bx-chips">
      {match.games.map((g, i) => {
        const score = g.scores && g.status !== "scheduled" ? g.scores.join("–") : undefined;
        const won = typeof g.winner === "number" ? sides[g.winner] : undefined;
        return (
          <span
            key={i}
            data-k={g.status === "live" ? "now" : g.status === "scheduled" ? "open" : undefined}
          >
            {g.status === "live" ? <Ping /> : null}
            {g.label}
            {score ? <b>{score}</b> : null}
            {/* Who took it, by name: a dot in a team's colour says nothing on its own. */}
            {won ? <small>{won.short}</small> : null}
          </span>
        );
      })}
    </div>
  );
}

/** A single game of chess being played: the game itself is the match. */
function chessNow(view: MatchView) {
  const { match, game } = view;
  if (view.discipline.id !== "chess" || match.bestOf > 1 || !game?.chess) return undefined;
  // The moves played say whose turn it is, as the board and its list show; the position a
  // source sends can lag a move behind them.
  const played = game.moves?.length;
  const black = played ? played % 2 === 1 : game.chess.fen.split(" ")[1] === "b";
  // Without the engine nothing judges: not the board, and not the card over it.
  const pawns = prefsNow().engine ? (game.chess.eval ?? game.evals?.at(-1)) : undefined;
  return {
    toMove: `${black ? "Black" : "White"} to move`,
    better: pawns === undefined ? undefined : said(pawns),
    move: `Move ${played ? Math.floor(played / 2) + 1 : game.chess.move}`,
  };
}

/**
 * On a match's own page the large figure is always the series (maps or games won), whatever the
 * game; the one being played is said under it in words. A single game leads with its own state.
 */
function headOf(view: MatchView, page: boolean): string[] {
  const { match } = view;
  if (view.solo || view.sides.length !== 2) return view.headline;
  const now = page ? chessNow(view) : undefined;
  if (now) return [now.better && now.better !== "Level" ? now.better : now.toMove];
  if (!page && !view.live) return view.headline;
  if (match.bestOf > 1 && view.discipline.id !== "chess")
    return seriesScore(match).map(formatPoints);
  return view.headline;
}

/** The score, the time of the start, or a word, with what kind it is for the size it is set in. */
function figure(
  view: MatchView,
  board: Board,
  page = false,
): { kind?: "time" | "words"; node: ReactNode } {
  const { match } = view;
  if (match.status === "scheduled" && !view.resumes)
    return { kind: "time", node: board.times.clock(match.scheduledAt) };
  // The chess board under this card has the way to show it in its place.
  if (view.veiled && page && view.discipline.id === "chess" && !view.solo)
    return { kind: "words", node: "Hidden" };
  if (view.veiled) return { kind: "words", node: <Later size="l" id={match.id} /> };
  const head = headOf(view, page);
  if (head.length === 2) {
    // While it is played, a number that changes rises into place.
    const part = (text: string | undefined) => (view.live ? <Tick>{text ?? ""}</Tick> : text);
    return {
      node: (
        <>
          {part(head[0])}
          <i>:</i>
          {part(head[1])}
        </>
      ),
    };
  }
  if (page && head !== view.headline) return { kind: "words", node: <Tick>{head[0] ?? ""}</Tick> };
  return { kind: "words", node: <Score view={view} times={board.times} /> };
}

/**
 * A cup round of a field being raced, on its own page: who leads and what they need, then the
 * round and how many go through ("Top 2 go to the Semifinals").
 */
function cupNow(view: MatchView, board: Board): { head: string; line: FactIn[] } | undefined {
  const { match } = view;
  const cup = view.game?.cup;
  const lead = view.standings[0];
  if (!view.live || view.veiled || !cup || !lead) return undefined;
  const through = view.tournament.stages.find((s) => s.id === match.stageId)?.rules
    ?.advancePerMatch;
  const next = match.next?.winner ? board.atlas.match(match.next.winner) : undefined;
  const to = next ? roundNamed(board.atlas, next)?.name : undefined;
  return {
    head: `${lead.side.name} ${lead.finalist ? "on match point" : "leads"}`,
    // What match point means stands with the table under it.
    line: [
      fact.lead(`${lead.points} points`),
      `Round ${cup.round}`,
      through ? `Top ${through} go${through === 1 ? "es" : ""} to the ${to ?? "next round"}` : "",
    ],
  };
}

/**
 * On a match's own page, under the series: the game being played with its own score in words
 * ("Anubis 9–7", "Game 4 goals 3–2", "Game 2 kills 12–8"), then where it stands ("round 17").
 */
function pageUnder(view: MatchView, board: Board): FactIn[] {
  const { match, game } = view;
  const length =
    match.bestOf > 1
      ? view.discipline.id === "chess"
        ? `${match.bestOf} games`
        : `Best of ${match.bestOf}`
      : "";
  if (view.veiled) {
    // Of a field only who races, in the order of their names: the table under it is the result.
    const names = view.solo ? view.sides.flatMap((s) => (s.id ? [s.name] : [])) : [];
    const day = board.times.day(match.scheduledAt, board.now);
    return [
      names.length > 1 && names.length <= 8
        ? names.sort((x, y) => x.localeCompare(y)).join(", ")
        : "",
      view.live
        ? ""
        : match.status === "scheduled"
          ? day
          : `${day}, ${board.times.clock(match.scheduledAt)}`,
      length,
    ].filter(Boolean);
  }
  if (view.live) {
    const now = chessNow(view);
    if (now)
      return [now.better && now.better !== "Level" ? now.toMove : "", now.move].filter(Boolean);
    const where = view.status.replace(/^Live( · )?/, "");
    const parts = where.split(" · ");
    // The status names the game again ("game 4 · 27:12"): it is said once, by its label.
    if (/^(game|map) \d+$/i.test(parts[0] ?? "")) parts.shift();
    const scores = game?.scores?.join("–");
    // "Game 4 3–2" would run two figures together: what they count stands between.
    const counts = { lol: "kills", "rocket-league": "goals" }[view.discipline.id as string];
    const inner = game
      ? [game.label, scores && counts ? `${counts} ${scores}` : scores].filter(Boolean).join(" ")
      : "";
    return [fact.lead(inner), parts.join(" · ")];
  }
  if (match.status === "finished") {
    const w = winnerOf(match);
    // The score itself stands right over it.
    const result =
      view.solo || view.sides.length !== 2
        ? ""
        : w === "draw"
          ? "Drawn"
          : typeof w === "number"
            ? `${view.sides[w]?.name ?? ""} won`
            : "";
    return [
      fact.lead(result),
      `${board.times.day(match.scheduledAt, board.now)}, ${board.times.clock(match.scheduledAt)}`,
    ];
  }
  return [board.times.day(match.scheduledAt, board.now), length];
}

/**
 * Tells the card where the pointer is, for the light that follows it over the whole card, its
 * buttons included (`.bx-stretch` in the styles).
 */
function glow(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== "mouse") return;
  const box = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty("--px", `${Math.round(event.clientX - box.left)}px`);
  event.currentTarget.style.setProperty("--py", `${Math.round(event.clientY - box.top)}px`);
}

/**
 * What stands under the figure: where the game is, when it was, or when it will be, with how long
 * unless the line over the names says that (`length`).
 */
function under(view: MatchView, board: Board, length = true): FactIn[] {
  const { match } = view;
  if (view.live) {
    const where = view.status.replace(/^Live( · )?/, "");
    // A single game of chess leads with its move count: the line under it says the round instead.
    if (view.headline.length === 1 && view.headline[0]?.toLowerCase() === where.toLowerCase())
      // (Not where the line over the names already says it.)
      return [view.subs[1] && view.subs[1] !== view.where ? view.subs[1] : ""];
    const label = view.discipline.id === "cs2" ? view.game?.label : undefined;
    // Where nothing more is known of a map than which it is, it is said once.
    return [fact.lead(label), label?.toLowerCase() === where.toLowerCase() ? undefined : where];
  }
  if (match.status === "finished")
    return [
      `${board.times.day(match.scheduledAt, board.now)}, ${board.times.clock(match.scheduledAt)}`,
    ];
  return [
    board.times.day(match.scheduledAt, board.now),
    length ? fact.bo(match.bestOf, view.discipline.id) : null,
  ];
}

/**
 * The match in front: the one card on a page that wears the sky. Large when there is room (a
 * stage), one row when there is not. `why` says why this match leads the page; on the match's
 * own page there is no way in to show, since the viewer is there.
 */
export function Front({
  view,
  board,
  size,
  why,
  mine = false,
  page = false,
  chips = true,
  onWatch = play,
}: {
  view: MatchView;
  board: Board;
  size: "stage" | "row";
  /** Why this match is in front: "You follow Vitality". */
  why?: string;
  /** The reason is the viewer's own (something they follow), not the match's standing. */
  mine?: boolean;
  /** This is the match's own page. */
  page?: boolean;
  /** Off where the maps stand right under the card, each with its score. */
  chips?: boolean;
  /** Where its broadcast plays: in the dock, unless the card is in a page that plays it itself. */
  onWatch?: (watching: Watching) => void;
}) {
  const { match, sides } = view;
  const [a, b] = sides;
  const previous = usePrevious();
  // The words of a chess game change with the engine's switch (`chessNow`).
  usePrefs();
  const live = view.live;
  const over = match.status === "finished";
  const [la, lb] = lights(view);
  // One row on a phone is small: its lights reach as far as a stage's, or the sky stays plain.
  const reach = size === "stage" ? 560 : 520;
  const tone = (side: SideView) => toneOf(board, side);
  const fig = figure(view, board, page);
  // Live, the figure is the series wherever it stands, and the game being played is said under it.
  const series = page || (live && match.bestOf > 1 && view.discipline.id !== "chess");
  const line = series ? pageUnder(view, board) : under(view, board, size === "row");
  // Under the names: White and Black in chess; a team's tally is the figure itself.
  const subs: string[] = series && view.discipline.id !== "chess" ? ["", "", ""] : view.subs;
  const won = over ? winnerOf(match) : undefined;
  const followed = sides.filter((s) => s.id && board.atlas.followsCompetitor(s.id));
  // Before a start the viewer is waiting for, first light: a pale indigo glow from below.
  const first = !live && !over && followed.length ? 0.9 : 0;
  const stream = match.stream && match.stream.url !== "#" ? match.stream : undefined;
  // On its own page, before it begins: the match once in the viewer's calendar.
  // And to hear about it, as it begins and once it is over, whatever the viewer follows.
  const calendar =
    page && match.status !== "finished" && !match.withdrawn ? (
      <>
        <MatchNotify matchId={match.id} />
        {match.status === "scheduled" ? (
          <MatchCalendar atlas={board.atlas} match={match} sides={sides} />
        ) : null}
      </>
    ) : null;
  // The whole card is the way to the match (`bx-stretch`): this only says so, and is no second one.
  const open = (children: ReactNode, k: "main" | "quiet") => (
    <span className="bx-btn" data-k={k} data-way="" aria-hidden>
      {children}
    </span>
  );
  // The main broadcast (or a finished match's recording), played in the app where the platform
  // allows it; on the match's own page it is there whatever the state.
  const watch =
    (live && stream) || (page && offersWatch(match, board.now)) ? (
      <MainWatch match={match} onWatch={onWatch} kind={live ? "main" : "quiet"} />
    ) : page ? null : (
      open(
        <>
          <Rows3 size={15} aria-hidden />
          {over ? "How it went" : "Open match"}
        </>,
        "main",
      )
    );
  // On its own page, while other games of its event are played too: all of them at once.
  const multi =
    page &&
    live &&
    board.atlas.matchesOf(view.tournament.id).filter((m) => m.status === "live").length > 1 ? (
      <Link
        to="/watch"
        search={{ e: view.tournament.id, f: match.id }}
        className="bx-btn"
        data-k="quiet"
      >
        <LayoutGrid size={15} aria-hidden />
        {/* Says what it opens: every board of the round, or every live match of the event. */}
        {view.discipline.id === "chess"
          ? `All boards of ${(board.atlas.roundOf(match)?.name ?? "the round").replace(/^Round/, "round")}`
          : "All live matches"}
      </Link>
    ) : null;
  // Who came through a result kept hidden: shown without the score of this match.
  const teams = view.masked ? <ShowTeams id={match.id} /> : null;
  const way =
    page || !(live && stream)
      ? null
      : open(
          <>
            Open match
            <ArrowRight size={15} aria-hidden />
          </>,
          "quiet",
        );
  const reason = why ? (
    <span className="bx-why">
      {mine ? <Star size={14} aria-hidden /> : <Zap size={14} aria-hidden />}
      {why}
    </span>
  ) : null;
  const sky = <CardSky first={first} />;
  // On its own page a part its source calls only "Matches" or "Rounds" is said by its round,
  // where that says more, and otherwise not at all.
  const bare = (s: string | undefined) => !s || /^(rounds?|matches)$/i.test(s);
  const round = board.atlas.roundOf(match)?.name;
  const where = !page || !bare(view.where) ? view.where : bare(round) ? "" : round!;
  // On a chess match's own page, the clock the players have stands with the game.
  const clock = page ? timeControlOf(view.tournament) : undefined;
  // An event that carries its game's name has said it.
  const kind = (
    <Meta
      facts={[
        view.tournament.name.includes(view.discipline.name) ? undefined : view.discipline.name,
        clock,
      ]}
    />
  );
  // On the match's own page the event's name, with the part the match is in, is the one way to
  // it, opened at that part. Whoever came from there has the way back over the card instead.
  const event = (children: ReactNode, className: string) =>
    page && previous !== `/tournament/${view.tournament.id}` ? (
      <Link
        to="/tournament/$tournamentId"
        params={{ tournamentId: view.tournament.id }}
        hash={match.stageId}
        className={`bx-hlink ${className}`}
      >
        {children}
        <ChevronRight size={16} aria-hidden />
      </Link>
    ) : (
      <span className={className}>{children}</span>
    );
  const headed = event(
    <>
      {page && view.tournament.image ? (
        <EventMark image={view.tournament.image} size={20} game={view.tournament.discipline} />
      ) : null}
      <Meta
        wrap={view.solo}
        facts={[
          { k: "lead", v: <b>{view.tournament.name}</b> },
          where || null,
          // On its own page the length is said once, in words, under the figure.
          page || view.solo ? null : fact.bo(match.bestOf, view.discipline.id),
        ]}
      />
    </>,
    "bx-hname",
  );
  // `named`: the link holds only a logo, so it carries the name for whoever cannot see it.
  const team = (side: SideView | undefined, mark: ReactNode, named = false) =>
    side?.id ? (
      <Go to={{ kind: view.discipline.competitor === "team" ? "team" : "player", id: side.id }}>
        {mark}
        {named ? <span className="bx-only">{side.name}</span> : null}
      </Go>
    ) : (
      mark
    );

  if (view.solo || !a || !b) {
    // A field of more than two: the event leads, and who is ahead in it.
    const cup = page ? cupNow(view, board) : undefined;
    return (
      <TopCard
        className="bx-stage"
        data-size="stage"
        data-live={live ? "" : undefined}
        onPointerMove={page ? undefined : glow}
      >
        {sky}
        {page ? null : (
          <Link
            to="/match/$matchId"
            params={{ matchId: match.id }}
            className="bx-stretch"
            aria-label={`${view.tournament.name}, ${view.where}`}
          />
        )}
        <div className="bx-stage-in" key={match.id}>
          <div className="bx-hrow">
            <StateTag view={view} now={board.now} />
            {headed}
            {reason ?? <span className="bx-why">{kind}</span>}
          </div>
          <div className="bx-duel" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
            <div className="bx-fig" style={{ textAlign: "left" }}>
              <b data-k="words">
                {cup ? <Tick>{cup.head}</Tick> : <Score view={view} times={board.times} />}
              </b>
              <small>
                {/* Before it begins who races stands in the list under the card. */}
                <Meta
                  wrap
                  facts={
                    cup
                      ? cup.line
                      : view.subs.some(Boolean) && !(page && match.status === "scheduled")
                        ? view.subs
                        : line
                  }
                />
              </small>
            </div>
          </div>
          <div className="bx-hfoot">
            {watch}
            {way}
            {calendar}
            {multi}
            {teams}
          </div>
        </div>
      </TopCard>
    );
  }

  if (size === "row") {
    return (
      <TopCard
        className="bx-stage"
        data-size="row"
        data-live={live ? "" : undefined}
        onPointerMove={page ? undefined : glow}
      >
        {sky}
        {/* On a phone the whole card is the way into the match, as any card is; the buttons
            and the teams' marks on it keep their own ways. */}
        {page ? null : (
          <Link
            to="/match/$matchId"
            params={{ matchId: match.id }}
            className="bx-stretch"
            aria-label={`${a.name} vs ${b.name}`}
          />
        )}
        <div className="bx-stage-in" key={match.id}>
          <div className="bx-cl">
            <StateTag view={view} now={board.now} />
            {page ? (
              event(
                <span>
                  <b>{view.tournament.name}</b>
                  <small>
                    <Meta wrap facts={[where, clock]} />
                  </small>
                </span>,
                "bx-hev",
              )
            ) : (
              <span>
                <b>{view.tournament.name}</b>
                <small>
                  <Meta
                    wrap
                    facts={[
                      view.where,
                      why ? (
                        <>
                          {mine ? <Star size={12} aria-hidden /> : <Zap size={12} aria-hidden />}
                          {why}
                        </>
                      ) : null,
                    ]}
                  />
                </small>
              </span>
            )}
          </div>
          <div className="bx-cmid">
            <div className="bx-cduel">
              <span data-long={a.label.length > 12 ? "" : undefined}>{a.label}</span>
              {team(
                a,
                <span {...light(tone(a), reach * la[0], la[1])}>
                  <Disc side={a} size={44} />
                </span>,
                true,
              )}
              <b data-k={fig.kind} {...revealed(match.id)}>
                {fig.node}
              </b>
              {team(
                b,
                <span {...light(tone(b), reach * lb[0], lb[1])}>
                  <Disc side={b} size={44} />
                </span>,
                true,
              )}
              <span data-long={b.label.length > 12 ? "" : undefined}>{b.label}</span>
            </div>
            <small>
              <Meta facts={line} />
            </small>
          </div>
          {/* A star for one of two sides could not say whose it was: following a side is
              done on its line-up, its page or in search. */}
          <div className="bx-cr">
            {watch}
            {way}
            {calendar}
            {multi}
            {teams}
          </div>
        </div>
      </TopCard>
    );
  }

  return (
    <TopCard
      className="bx-stage"
      data-size="stage"
      data-live={live ? "" : undefined}
      onPointerMove={page ? undefined : glow}
    >
      {sky}
      {page ? null : (
        <Link
          to="/match/$matchId"
          params={{ matchId: match.id }}
          className="bx-stretch"
          aria-label={`${a.name} vs ${b.name}`}
        />
      )}
      {/* Keyed by the match: where another takes the card's place (Live), the card and its sky
          stay, and only what is on it comes in anew. */}
      <div className="bx-stage-in" key={match.id}>
        <div className="bx-hrow">
          <StateTag view={view} now={board.now} />
          {headed}
          {reason ?? <span className="bx-why">{kind}</span>}
        </div>
        <div className="bx-duel">
          {team(
            a,
            <span
              className="bx-tm"
              data-long={a.name.length > 14 ? "" : undefined}
              data-lost={over && won === 1 ? "" : undefined}
            >
              <span {...light(tone(a), reach * la[0], la[1])}>
                <Disc side={a} size={68} />
              </span>
              <span>
                <b>{a.name}</b>
                <small>{subs[0] || " "}</small>
              </span>
            </span>,
          )}
          <div className="bx-fig">
            <b data-k={fig.kind} {...revealed(match.id)}>
              {fig.node}
            </b>
            <small>
              <Meta facts={line} />
            </small>
          </div>
          {team(
            b,
            <span
              className="bx-tm"
              data-b=""
              data-long={b.name.length > 14 ? "" : undefined}
              data-lost={over && won === 0 ? "" : undefined}
            >
              <span {...light(tone(b), reach * lb[0], lb[1])}>
                <Disc side={b} size={68} />
              </span>
              <span>
                <b>{b.name}</b>
                <small>{subs[2] || " "}</small>
              </span>
            </span>,
          )}
        </div>
        <div className="bx-hfoot">
          {watch}
          {way}
          {calendar}
          {multi}
          {teams}
          {/* On its own page the games are told under the card, as tabs. */}
          {page || !chips ? null : <Chips view={view} />}
        </div>
      </div>
    </TopCard>
  );
}

/** Where the viewer hides who came through: says who plays, and leaves the score hidden. */
export function ShowTeams({ id }: { id: string }) {
  return (
    <button type="button" className="bx-btn" data-k="quiet" onClick={() => nameSides(id)}>
      <Eye size={15} aria-hidden />
      Show who plays
    </button>
  );
}
