import { seriesScore, winnerOf } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronRight, LayoutGrid, Rows3, Star, Zap } from "lucide-react";
import { type PointerEvent, type ReactNode, useSyncExternalStore } from "react";
import type { Board } from "./board";
import { MainWatch, type Watching, watch as play } from "./streams";
import { Go } from "./links";
import type { MatchView, SideView } from "./model";
import { CardSky, light } from "./sky";
import { until } from "./time";
import { timeControlOf } from "./match";
import { MatchCalendar } from "./calendar";
import { MatchNotify } from "./alerts";
import {
  Disc,
  EventMark,
  type FactIn,
  Later,
  Meta,
  Ping,
  Score,
  Tick,
  TopCard,
  fact,
  revealed,
} from "./ui";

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
  if (match.status === "finished")
    return (
      <span className="bx-tag" data-k="done">
        Final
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
            {g.status === "live" ? <Ping /> : won ? <i style={{ background: won.color }} /> : null}
            {g.label}
            {score ? <b>{score}</b> : null}
          </span>
        );
      })}
    </div>
  );
}

/** The score, the time of the start, or a word, with what kind it is for the size it is set in. */
function figure(view: MatchView, board: Board): { kind?: "time" | "words"; node: ReactNode } {
  const { match } = view;
  if (match.status === "scheduled" && !view.resumes)
    return { kind: "time", node: board.times.clock(match.scheduledAt) };
  if (view.veiled) return { kind: "words", node: <Later size="l" id={match.id} /> };
  if (view.headline.length === 2) {
    // While it is played, a number that changes rises into place.
    const part = (text: string | undefined) => (view.live ? <Tick>{text ?? ""}</Tick> : text);
    return {
      node: (
        <>
          {part(view.headline[0])}
          <i>:</i>
          {part(view.headline[1])}
        </>
      ),
    };
  }
  return { kind: "words", node: <Score view={view} times={board.times} /> };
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

/** What stands under the figure: where the game is, when it was, or how long it will be. */
function under(view: MatchView, board: Board, page = false): FactIn[] {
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
    fact.bo(match.bestOf, view.discipline.id),
    // On its own page the stream is a button of the card.
    match.stream && match.stream.url !== "#" && !page ? match.stream.label : "",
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
  /** Where its broadcast plays: in the dock, unless the card is in a page that plays it itself. */
  onWatch?: (watching: Watching) => void;
}) {
  const { match, sides } = view;
  const [a, b] = sides;
  const live = view.live;
  const over = match.status === "finished";
  const [la, lb] = lights(view);
  // One row on a phone is small: its lights reach as far as a stage's, or the sky stays plain.
  const reach = size === "stage" ? 560 : 520;
  const tone = (side: SideView) => toneOf(board, side);
  const fig = figure(view, board);
  const line = under(view, board, page);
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
        {match.status === "scheduled" ? <MatchCalendar atlas={board.atlas} match={match} /> : null}
      </>
    ) : null;
  const open = (children: ReactNode, k: "main" | "quiet") => (
    <Link to="/match/$matchId" params={{ matchId: match.id }} className="bx-btn" data-k={k}>
      {children}
    </Link>
  );
  // The main broadcast (or a finished match's recording), played in the app where the platform
  // allows it; on the match's own page it is there whatever the state.
  const watch =
    (live && stream) || page ? (
      <MainWatch match={match} onWatch={onWatch} kind={live ? "main" : "quiet"} />
    ) : (
      open(
        <>
          <Rows3 size={15} aria-hidden />
          {over ? "How it went" : live ? "Follow it live" : "Line-ups and form"}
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
        Multi-view
      </Link>
    ) : null;
  const way =
    page || !(live && stream)
      ? null
      : open(
          <>
            Line-ups and rounds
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
  /**
   * On the match's own page the event and its part are the ways to them: the event's name opens
   * the event, the part (a stage, a round) opens the event at the drawing the match is in.
   */
  const toEvent = (children: ReactNode, part = false, className = "bx-hlink") => (
    <Link
      to="/tournament/$tournamentId"
      params={{ tournamentId: view.tournament.id }}
      hash={part ? match.stageId : undefined}
      className={className}
    >
      {children}
    </Link>
  );
  const named = page ? (
    toEvent(
      <>
        {view.tournament.image ? (
          <EventMark image={view.tournament.image} size={20} game={view.tournament.discipline} />
        ) : null}
        <b>{view.tournament.name}</b>
      </>,
    )
  ) : (
    <b>{view.tournament.name}</b>
  );
  // On its own page a part its source calls only "Matches" or "Rounds" is said by its round,
  // where that says more, and otherwise not at all.
  const bare = (s: string | undefined) => !s || /^(rounds?|matches)$/i.test(s);
  const round = board.atlas.roundOf(match)?.name;
  const where = !page || !bare(view.where) ? view.where : bare(round) ? "" : round!;
  const part = page ? toEvent(where, true) : where;
  // On a chess match's own page, the clock the players have stands where the game is named.
  const clock = page ? timeControlOf(view.tournament) : undefined;
  const kind = <Meta facts={[view.discipline.name, clock]} />;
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
            <Meta facts={[{ k: "lead", v: named }, where ? part : null]} />
            {reason ?? <span className="bx-why">{kind}</span>}
          </div>
          <div className="bx-duel" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
            <div className="bx-fig" style={{ textAlign: "left" }}>
              <b data-k="words">
                <Score view={view} times={board.times} />
              </b>
              <small>
                <Meta wrap facts={view.subs.some(Boolean) ? view.subs : line} />
              </small>
            </div>
          </div>
          <div className="bx-hfoot">
            {watch}
            {calendar}
            {multi}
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
            aria-label={`${a.name} v ${b.name}`}
          />
        )}
        <div className="bx-stage-in" key={match.id}>
          <div className="bx-cl">
            <StateTag view={view} now={board.now} />
            {page ? (
              // One press on a phone: the event, opened at the part the match is in.
              toEvent(
                <>
                  <span>
                    <b>{view.tournament.name}</b>
                    <small>{where}</small>
                  </span>
                  <ChevronRight size={16} aria-hidden />
                </>,
                true,
                "bx-hlink bx-hev",
              )
            ) : (
              <span>
                <b>{view.tournament.name}</b>
                <small>
                  <Meta
                    // The part first: it is short, and what gives way is the reason after it.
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
            {calendar}
            {multi}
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
          aria-label={`${a.name} v ${b.name}`}
        />
      )}
      {/* Keyed by the match: where another takes the card's place (Live), the card and its sky
          stay, and only what is on it comes in anew. */}
      <div className="bx-stage-in" key={match.id}>
        <div className="bx-hrow">
          <StateTag view={view} now={board.now} />
          <Meta
            facts={[
              { k: "lead", v: named },
              where ? part : null,
              fact.bo(match.bestOf, view.discipline.id),
            ]}
          />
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
                <small>{view.subs[0] || " "}</small>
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
                <small>{view.subs[2] || " "}</small>
              </span>
            </span>,
          )}
        </div>
        <div className="bx-hfoot">
          {watch}
          {way}
          {calendar}
          {multi}
          {/* On its own page the games are told under the card, as tabs. */}
          {page ? null : <Chips view={view} />}
        </div>
      </div>
    </TopCard>
  );
}
