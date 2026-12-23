import { Link } from "@tanstack/react-router";
import { Users } from "lucide-react";
import type { ReactNode } from "react";
import { type Atlas, dateRange, type Follow, form, type Match, ordinal } from "@bearing/domain";
import { FollowAlerts } from "~/parts/alerts/follow-alerts";
import { FollowStar } from "~/parts/follow/star";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { EventFace } from "~/parts/marks/event";
import { Dots } from "~/parts/score/dots";
import { Later } from "~/parts/score/score";
import { fact, type FactIn, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import { Tick } from "~/ui/tick";
import type { Board } from "~/view/board";
import type { Dot } from "~/view/dots";
import { didWin, scoreLine } from "~/view/live";
import { fieldPlace } from "~/view/match";
import { plainName, sideOf, type SideView } from "~/view/side";
import { until } from "~/view/time";
import { capital } from "~/view/words";
import { against, ownSide, standing, type Watch, when } from "~/parts/follow/standing";

/** Last five, the latest on the right as everywhere: a filled dot is a win, an open one a loss, a shared one a draw. */
function LastFive({ atlas, side }: { atlas: Atlas; side: SideView & { id: string } }) {
  const dots: Dot[] = form(atlas, side.id)
    .map((r): Dot =>
      r === "W"
        ? { k: "won", side: 0, label: "Won" }
        : r === "D"
          ? { k: "shared", label: "Draw" }
          : { k: "open" },
    )
    .reverse();
  if (!dots.length) return null;
  const won = dots.filter((d) => d.k === "won").length;
  const drawn = dots.filter((d) => d.k === "shared").length;
  // The dots, said in words beside them: a row of marks alone is a legend to learn.
  return (
    <span className="bx-l5">
      <Dots dots={dots} sides={[side, { ...side, color: "var(--surface)" }]} size={9} fix />
      <small>
        {drawn
          ? `${won} won, ${drawn} drawn of the last ${dots.length}`
          : `Won ${won} of the last ${dots.length}`}
      </small>
    </span>
  );
}

/** The score of a match that has begun, the followed side's first. */
function scoreOf(board: Board, m: Match, own: number): string | undefined {
  const view = board.view(m);
  if (view.solo || view.veiled || (m.status === "scheduled" && !view.resumes)) return undefined;
  const marks =
    m.bestOf > 1 || m.status === "finished"
      ? scoreLine(m).split("–")
      : view.headline.length === 2
        ? view.headline
        : undefined;
  if (!marks) return undefined;
  return (own === 1 ? [...marks].reverse() : marks).join("–");
}

/** "Won 2–1 v Aurora": the last result, from the followed side, or the match as it ended. */
function lastSaid(board: Board, follow: Follow, m: Match): string {
  const { atlas } = board;
  const view = board.view(m);
  if (view.veiled) {
    // Its score hidden: who it was against, and nothing of how it went.
    const own = ownSide(atlas, follow, m);
    const other = own >= 0 && m.sides.length === 2 ? m.sides[1 - own]?.competitorId : undefined;
    return other ? `vs ${plainName(atlas, other)}, score hidden` : `${view.where}, score hidden`;
  }
  if (view.solo || m.sides.length !== 2) {
    const own = ownSide(atlas, follow, m);
    const id = own >= 0 ? m.sides[own]?.competitorId : undefined;
    const place = id ? fieldPlace(view, id) : undefined;
    return place
      ? `${ordinal(place)} in ${view.where}`
      : id && view.live
        ? `Racing in ${view.where}`
        : view.where;
  }
  const own = ownSide(atlas, follow, m);
  const score = scoreLine(m);
  if (own < 0 || follow.kind === "organization")
    return `${plainName(atlas, m.sides[0]?.competitorId)} ${score} ${plainName(atlas, m.sides[1]?.competitorId)}`;
  const other = plainName(atlas, m.sides[1 - own]?.competitorId);
  const ownScore = scoreOf(board, m, own) ?? score;
  const won = didWin(m, m.sides[own]?.competitorId ?? "");
  return won === "draw"
    ? `Drew ${ownScore} vs ${other}`
    : won
      ? `Won ${ownScore} vs ${other}`
      : `Lost ${ownScore} vs ${other}`;
}

/** A small sign in a disc, where there is no team to show. */
function Sign({ children, size = 24 }: { children: ReactNode; size?: number }) {
  return (
    <span className="bx-disc bx-disc-plain" style={{ "--s": `${size}px` } as never} aria-hidden>
      {children}
    </span>
  );
}

/** A team's or player's disc with its short name in it, for discs large enough to hold one. */
function face(atlas: Atlas, side: SideView): SideView {
  return side.id ? sideOf(atlas, side.id) : side;
}

/** The match a followed thing plays now or next, on one line that leads to it. */
function FocusLine({ board, w }: { board: Board; w: Watch & { focus: Match } }) {
  const { atlas } = board;
  const { focus, item } = w;
  const view = board.view(focus);
  const own = ownSide(atlas, item.follow, focus);
  const single = item.follow.kind === "team" || item.follow.kind === "player";
  const live = focus.status === "live";
  const more = w.live.length > 1 ? fact.live(`${w.live.length - 1} more live`) : "";
  const said = live ? view.status.replace(/^Live(?: · )?/, "") : "";
  const now = capital(said);
  const detail: FactIn[] = [
    ...(now
      ? [fact.live(now)]
      : item.follow.kind === "tournament"
        ? [view.where]
        : [fact.lead(view.event), view.where]),
    more,
  ];
  const score = scoreOf(board, focus, single ? own : 0);
  const [a, b] = view.sides;
  return (
    <Link
      to="/match/$matchId"
      params={{ matchId: focus.id }}
      className="bx-fc-now"
      data-live={live ? "" : undefined}
      data-pair={!view.solo && a && b && !(single && own >= 0) ? "" : undefined}
    >
      {view.solo || !a || !b ? (
        <>
          <Sign>
            <Users size={13} strokeWidth={2.4} />
          </Sign>
          <b>{view.where}</b>
          <em>
            {view.standings[0] && live && !view.veiled
              ? `${view.standings[0].side.name} leads`
              : item.follow.kind === "tournament"
                ? ""
                : view.event}
          </em>
        </>
      ) : single && own >= 0 ? (
        <>
          <small>vs</small>
          <Disc side={view.sides[1 - own]!} size={24} />
          <b>{view.sides[1 - own]!.name}</b>
          <em>
            <Meta wrap facts={detail} />
          </em>
        </>
      ) : (
        <>
          <Disc side={a} size={24} />
          <b>{a.name}</b>
          <small>vs</small>
          <b>{b.name}</b>
          <em>
            <Meta wrap facts={detail} />
          </em>
        </>
      )}
      {view.veiled && focus.status !== "scheduled" ? (
        <Later id={focus.id} />
      ) : score ? (
        <span className="bx-fc-sc">{live ? <Tick>{score}</Tick> : score}</span>
      ) : null}
    </Link>
  );
}

/** The state of a followed thing in a few words: live, starting soon, or when it plays next. */
function Badge({ board, w }: { board: Board; w: Watch }) {
  const { now, times } = board;
  const at = w.focus?.scheduledAt;
  // Hidden teams: who came through the round before is not told, so neither is that they play.
  if (
    w.focus &&
    (w.state === "live" || w.state === "soon") &&
    w.item.follow.kind !== "tournament" &&
    ownSide(board.atlas, w.item.follow, w.focus) < 0
  )
    return (
      <span className="bx-badge" data-s="next">
        May be playing
      </span>
    );
  if (w.state === "live")
    return (
      <span className="bx-badge" data-s="live">
        <Ping />
        {w.live.length > 1 ? `${w.live.length} live` : "Live"}
      </span>
    );
  if (w.state === "soon" && at)
    return (
      <span className="bx-badge" data-s="soon">
        Starts {until(at, now)}
      </span>
    );
  if (w.state === "next" && at)
    return (
      <span className="bx-badge" data-s="next">
        {times.day(at, now)}, {times.clock(at)}
      </span>
    );
  if (w.state === "done")
    return (
      <span className="bx-badge" data-s="next">
        Finished
      </span>
    );
  return null;
}

/** The last match of a followed team or player, on one line that leads to it: how it ended. */
function LastLine({ board, w }: { board: Board; w: Watch & { last: Match } }) {
  const { atlas, now, times } = board;
  const { last, item } = w;
  return (
    <Link to="/match/$matchId" params={{ matchId: last.id }} className="bx-fc-now">
      <small>Last</small>
      <b>{lastSaid(board, item.follow, last)}</b>
      <em>
        <Meta wrap facts={[atlas.tournamentOf(last).short, times.day(last.scheduledAt, now)]} />
      </em>
    </Link>
  );
}

/**
 * One followed team, player or event as a card: who, how it stands, and one line on it: what it
 * plays now or next, or else how its last match ended, or else that nothing is on.
 */
export function FollowCard({ board, w }: { board: Board; w: Watch }) {
  const { atlas, now, times } = board;
  const { item } = w;
  // Let go of a moment ago: the card stays until the page is left, so that one press on its star
  // brings it back.
  const off = !atlas.world.follows.some(
    (f) => f.kind === item.follow.kind && f.id === item.follow.id,
  );
  const t = item.follow.kind === "tournament" ? atlas.tournament(item.follow.id) : undefined;
  const side = item.side;
  const then =
    w.focus && w.after
      ? `${against(atlas, item.follow, w.after)}, ${when(times, w.after.scheduledAt, now)}`
      : undefined;
  return (
    <div className="bx-fc" data-s={w.state} data-off={off ? "" : undefined}>
      <Go to={item.follow} className="bx-fc-go">
        <span className="bx-only">{item.name}</span>
      </Go>
      <div className="bx-fc-who">
        {t ? (
          <EventFace image={t.image} game={t.discipline} size={44} />
        ) : side ? (
          <Disc side={face(atlas, side)} size={44} />
        ) : (
          item.disc
        )}
        <div>
          <b>{item.name}</b>
          {off ? (
            <span>No longer followed</span>
          ) : (
            <Meta
              facts={
                t
                  ? [fact.tag(atlas.discipline(t.discipline).short), dateRange(t.start, t.end)]
                  : item.kind
              }
            />
          )}
        </div>
        <Badge board={board} w={w} />
      </div>
      {w.focus ? (
        <FocusLine board={board} w={{ ...w, focus: w.focus }} />
      ) : w.last && !t ? (
        <LastLine board={board} w={{ ...w, last: w.last }} />
      ) : (
        <p className="bx-fc-quiet">{standing(board, item.follow)}</p>
      )}
      <div className="bx-fc-foot">
        <span>
          {side?.id ? <LastFive atlas={atlas} side={{ ...side, id: side.id }} /> : null}
          {then ? (
            <span>
              Then: <b>{then}</b>
            </span>
          ) : null}
        </span>
        <span className="bx-fc-end">
          <FollowAlerts follow={item.follow} name={item.name} />
          <FollowStar follow={item.follow} name={item.name} said />
        </span>
      </div>
    </div>
  );
}
