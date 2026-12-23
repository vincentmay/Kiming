import { Link } from "@tanstack/react-router";
import { TrendingDown, TrendingUp } from "lucide-react";
import { useMemo } from "react";
import type { Match } from "@bearing/domain";
import { speedOfWords } from "@bearing/domain/lichess";
import {
  CHESS_LIVE_MODEL,
  chessChance,
  liveRating,
  RECENT,
  speedOf,
  teamChance,
} from "@bearing/domain/predict";
import { isPredicted, type Rated } from "@bearing/domain/rating";
import { reader } from "~/data/backend";
import { useChessLive } from "~/data/live-rating";
import { useRatingGroups, useRatingsOf } from "~/data/ratings";
import { Disc } from "~/parts/marks/disc";
import { AboutRatings } from "~/parts/ratings/about";
import { Block } from "~/ui/block";
import type { Board } from "~/view/board";
import type { MatchView } from "~/view/match";
import type { SideView } from "~/view/side";
import { withheldOf } from "~/viewer/hidden-scores";

/**
 * Before the start: each side's chance to win, from Kiming's own ratings (RATINGS.md §5), for
 * every match of two rated teams of a game whose chances have passed their backtest
 * (`isPredicted`). Where Kiming knows a team only from a few matches the chance is marked rough; where it knows too little, it says so rather than guess. A team Kiming has
 * never rated stands where the teams of the event's tier stand, as unsure as a newcomer is.
 */
export function Chance({ view, board }: { view: MatchView; board: Board }) {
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
export function ChessChance({ view, board }: { view: MatchView; board: Board }) {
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

/** What became of one side, or becomes of whoever it will be: a sign, the words, the side. */
export function Outcome({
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
