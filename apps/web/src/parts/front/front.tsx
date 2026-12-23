import { Link } from "@tanstack/react-router";
import { ChevronRight, Star, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { winnerOf } from "@bearing/domain";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { EventMark } from "~/parts/marks/event";
import { revealed, Score } from "~/parts/score/score";
import { watch as play, type Watching } from "~/parts/streams/playing";
import { fact, Meta } from "~/ui/facts";
import { CardSky, light } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { Tick } from "~/ui/tick";
import type { Board } from "~/view/board";
import type { MatchView } from "~/view/match";
import type { SideView } from "~/view/side";
import { timeControlOf } from "~/view/time-control";
import { usePrevious } from "~/view/trail";
import { usePrefs } from "~/viewer/prefs";
import { FrontActions } from "./actions";
import { Chips } from "./chips";
import { cupNow, figure } from "./figure";
import { glow, lights, toneOf } from "./lights";
import { StateTag } from "./state-tag";
import { pageUnder, under } from "./words";

interface FrontProps {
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
}

/** What each form of the card is given: `FrontProps` with nothing left open. */
type Form = Required<Omit<FrontProps, "why">> & { why: string | undefined };
/** The two sides of a match that has two. */
type Two = { a: SideView; b: SideView };

/**
 * The match in front: the one card on a page that wears the sky. Large when there is room (a
 * stage), one row when there is not. `why` says why this match leads the page; on the match's
 * own page there is no way in to show, since the viewer is there.
 */
export function Front({
  why,
  mine = false,
  page = false,
  chips = true,
  onWatch = play,
  ...rest
}: FrontProps) {
  // The words of a chess game change with the engine's switch (`chessNow`).
  usePrefs();
  const form = { ...rest, why, mine, page, chips, onWatch };
  const { view, size } = rest;
  const [a, b] = view.sides;
  // The card is one and the same whatever is on it, so that its sky stays where one match takes
  // the place of another.
  if (view.solo || !a || !b)
    return (
      <Card form={form} size="stage" label={`${view.tournament.name}, ${view.where}`}>
        <Field {...form} />
      </Card>
    );
  const Sides = size === "row" ? Row : Stage;
  return (
    <Card form={form} size={size} label={`${a.name} vs ${b.name}`}>
      <Sides {...form} a={a} b={b} />
    </Card>
  );
}

/** The card itself: its sky, and off the match's own page the whole of it the way into the match. */
function Card({
  form: { view, board, page },
  size,
  label,
  children,
}: {
  form: Form;
  size: "stage" | "row";
  /** What the way in is called. */
  label: string;
  children: ReactNode;
}) {
  const { match, live } = view;
  const followed = view.sides.some((s) => s.id && board.atlas.followsCompetitor(s.id));
  return (
    <TopCard
      className="bx-stage"
      data-size={size}
      data-live={live ? "" : undefined}
      onPointerMove={page ? undefined : glow}
    >
      {/* Before a start the viewer is waiting for, first light: a pale indigo glow from below. */}
      <CardSky first={!live && match.status !== "finished" && followed ? 0.9 : 0} />
      {/* The buttons and the teams' marks on the card keep their own ways. */}
      {page ? null : (
        <Link
          to="/match/$matchId"
          params={{ matchId: match.id }}
          className="bx-stretch"
          aria-label={label}
        />
      )}
      {/* Keyed by the match: where another takes the card's place (Live), the card and its sky
          stay, and only what is on it comes in anew. */}
      <div className="bx-stage-in" key={match.id}>
        {children}
      </div>
    </TopCard>
  );
}

/** A name that says nothing of the part it names. */
const bare = (s: string | undefined) => !s || /^(rounds?|matches)$/i.test(s);

/** The part of the event the match is in. On its own page a part its source calls only "Matches"
    or "Rounds" is said by its round, where that says more, and otherwise not at all. */
function partOf({ view, board, page }: Form): string {
  if (!page || !bare(view.where)) return view.where;
  const round = board.atlas.roundOf(view.match)?.name;
  return bare(round) ? "" : round!;
}

/** On a match's own page, the clock the players have stands with the game. */
const clockOf = ({ view, page }: Form) => (page ? timeControlOf(view.tournament) : undefined);

/**
 * The event's name with the part the match is in. On the match's own page it is the one way to
 * it, opened at that part. Whoever came from there has the way back over the card instead.
 */
function EventWay({
  form: { view, page },
  className,
  children,
}: {
  form: Form;
  className: string;
  children: ReactNode;
}) {
  const previous = usePrevious();
  const { id } = view.tournament;
  return page && previous !== `/tournament/${id}` ? (
    <Link
      to="/tournament/$tournamentId"
      params={{ tournamentId: id }}
      hash={view.match.stageId}
      className={`bx-hlink ${className}`}
    >
      {children}
      <ChevronRight size={16} aria-hidden />
    </Link>
  ) : (
    <span className={className}>{children}</span>
  );
}

/** The line over the names: the state, the event, and why this match is in front. */
function Head({ form }: { form: Form }) {
  const { view, board, page, why, mine } = form;
  const { match, tournament, discipline } = view;
  return (
    <div className="bx-hrow">
      <StateTag view={view} now={board.now} />
      <EventWay form={form} className="bx-hname">
        {page && tournament.image ? (
          <EventMark image={tournament.image} size={20} game={tournament.discipline} />
        ) : null}
        <Meta
          wrap={view.solo}
          facts={[
            { k: "lead", v: <b>{tournament.name}</b> },
            partOf(form) || null,
            // On its own page the length is said once, in words, under the figure.
            page || view.solo ? null : fact.bo(match.bestOf, discipline.id),
          ]}
        />
      </EventWay>
      <span className="bx-why">
        {why ? (
          <>
            {mine ? <Star size={14} aria-hidden /> : <Zap size={14} aria-hidden />}
            {why}
          </>
        ) : (
          <Meta
            facts={[
              // An event that carries its game's name has said it.
              tournament.name.includes(discipline.name) ? undefined : discipline.name,
              clockOf(form),
            ]}
          />
        )}
      </span>
    </div>
  );
}

/** The figure between two sides, and what stands under it. */
function wordsOf({ view, board, page, size }: Form) {
  const chess = view.discipline.id === "chess";
  // Live, the figure is the series wherever it stands, and the game being played is said under it.
  const series = page || (view.live && view.match.bestOf > 1 && !chess);
  return {
    fig: figure(view, board, page),
    line: series ? pageUnder(view, board) : under(view, board, size === "row"),
    // Under the names: White and Black in chess; a team's tally is the figure itself.
    subs: series && !chess ? [] : (view.subs as string[]),
  };
}

/** A side's mark as the way to it. `named`: the link holds only a logo, so it carries the name
    for whoever cannot see it. */
function SideWay({
  view,
  side,
  named = false,
  children,
}: {
  view: MatchView;
  side: SideView;
  named?: boolean;
  children: ReactNode;
}) {
  if (!side.id) return children;
  const kind = view.discipline.competitor === "team" ? "team" : "player";
  return (
    <Go to={{ kind, id: side.id }}>
      {children}
      {named ? <span className="bx-only">{side.name}</span> : null}
    </Go>
  );
}

/** A side's mark, lighting the sky in its colour. `reach` is how far a full light goes. */
function LitDisc({
  form: { view, board },
  at,
  side,
  size,
  reach,
}: {
  form: Form;
  at: 0 | 1;
  side: SideView;
  size: number;
  reach: number;
}) {
  const [far, strong] = lights(view)[at];
  return (
    <span {...light(toneOf(board, side), reach * far, strong)}>
      <Disc side={side} size={size} />
    </span>
  );
}

/** A field of more than two: the event leads, and who is ahead in it. */
function Field(form: Form) {
  const { view, board, page } = form;
  const cup = page ? cupNow(view, board) : undefined;
  // Before it begins who races stands in the list under the card.
  const told = view.subs.some(Boolean) && !(page && view.match.status === "scheduled");
  return (
    <>
      <Head form={form} />
      <div className="bx-duel" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
        <div className="bx-fig" style={{ textAlign: "left" }}>
          <b data-k="words">
            {cup ? <Tick>{cup.head}</Tick> : <Score view={view} times={board.times} />}
          </b>
          <small>
            <Meta wrap facts={cup ? cup.line : told ? view.subs : wordsOf(form).line} />
          </small>
        </div>
      </div>
      <div className="bx-hfoot">
        <FrontActions {...form} />
      </div>
    </>
  );
}

/** One row, on a phone or where other things need the room. */
function Row({ a, b, ...form }: Form & Two) {
  const { view, board, page, why, mine } = form;
  const { fig, line } = wordsOf(form);
  const { name } = view.tournament;
  // One row on a phone is small: its lights reach nearly as far as a stage's, or the sky stays
  // plain.
  const mark = (at: 0 | 1, side: SideView) => (
    <SideWay view={view} side={side} named>
      <LitDisc form={form} at={at} side={side} size={44} reach={520} />
    </SideWay>
  );
  const label = (side: SideView) => (
    <span data-long={side.label.length > 12 ? "" : undefined}>{side.label}</span>
  );
  return (
    <>
      <div className="bx-cl">
        <StateTag view={view} now={board.now} />
        {page ? (
          <EventWay form={form} className="bx-hev">
            <span>
              <b>{name}</b>
              <small>
                <Meta wrap facts={[partOf(form), clockOf(form)]} />
              </small>
            </span>
          </EventWay>
        ) : (
          <span>
            <b>{name}</b>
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
          {label(a)}
          {mark(0, a)}
          <b data-k={fig.kind} {...revealed(view.match.id)}>
            {fig.node}
          </b>
          {mark(1, b)}
          {label(b)}
        </div>
        <small>
          <Meta facts={line} />
        </small>
      </div>
      {/* A star for one of two sides could not say whose it was: following a side is done on its
          line-up, its page or in search. */}
      <div className="bx-cr">
        <FrontActions {...form} />
      </div>
    </>
  );
}

/** The stage: both sides large, the figure between them. */
function Stage({ a, b, ...form }: Form & Two) {
  const { view, page, chips } = form;
  const { fig, line, subs } = wordsOf(form);
  const won = view.match.status === "finished" ? winnerOf(view.match) : undefined;
  const team = (at: 0 | 1, side: SideView) => (
    <SideWay view={view} side={side}>
      <span
        className="bx-tm"
        data-b={at ? "" : undefined}
        data-long={side.name.length > 14 ? "" : undefined}
        data-lost={won === 1 - at ? "" : undefined}
      >
        <LitDisc form={form} at={at} side={side} size={68} reach={560} />
        <span>
          <b>{side.name}</b>
          <small>{subs[at * 2] || "\u00a0"}</small>
        </span>
      </span>
    </SideWay>
  );
  return (
    <>
      <Head form={form} />
      <div className="bx-duel">
        {team(0, a)}
        <div className="bx-fig">
          <b data-k={fig.kind} {...revealed(view.match.id)}>
            {fig.node}
          </b>
          <small>
            <Meta facts={line} />
          </small>
        </div>
        {team(1, b)}
      </div>
      <div className="bx-hfoot">
        <FrontActions {...form} />
        {/* On its own page the games are told under the card, as tabs. */}
        {page || !chips ? null : <Chips view={view} />}
      </div>
    </>
  );
}
