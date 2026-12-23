import { Link } from "@tanstack/react-router";
import { ChevronRight, Play } from "lucide-react";
import { leadOf } from "~/parts/front/lead";
import { Disc } from "~/parts/marks/disc";
import { Later, revealed } from "~/parts/score/score";
import { broadcastOf, platformOf } from "~/parts/streams/stream";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import { light } from "~/ui/sky/sky";
import { scoreLine } from "~/view/live";
import type { MatchView } from "~/view/match";
import { capital } from "~/view/words";

/**
 * The match of the event being played now, as a strip of glass in the top card. The event has no
 * colour of its own: the card's sky takes the colours of whoever is playing.
 */
export function NowStrip({ view, others }: { view: MatchView; others: number }) {
  const { match } = view;
  const [a, b] = view.sides;
  const stream = broadcastOf(match);
  const detail = view.status.replace(/^Live(?: · )?/, "");
  // The score in the card is the series'. What the game being played stands at is said beside
  // it with its name ("Map 2", "9–7"): a bare "round 17" tells nobody which count it is.
  const at = view.game ? match.games.indexOf(view.game) : -1;
  const scores = view.veiled ? undefined : view.game?.scores;
  const unit = view.discipline.unit.one;
  const inGame =
    match.bestOf > 1 && at >= 0 && scores?.length === 2 && /^round \d+$/.test(detail)
      ? [fact.live(`${capital(unit)} ${at + 1}`), scores.join("–")]
      : [fact.live(detail)];
  const line = [fact.lead(view.where), ...inGame, others ? `${others} more live` : ""];
  const lead = leadOf(view);
  const duo =
    view.solo || !a || !b ? (
      <span className="bx-e-duo">
        <span>{view.where}</span>
      </span>
    ) : !a.id && !b.id ? (
      // Who plays is hidden too: said in one line that breaks where it has to.
      <span className="bx-e-duo" data-open="">
        <span>{`${a.name} vs ${b.name}`}</span>
        {view.veiled ? <Later id={match.id} /> : null}
      </span>
    ) : (
      <>
        <span {...light(a.color, 340, lead >= 0 ? 0.8 : 0.65)}>
          <Disc side={a} size={30} />
        </span>
        <span
          className="bx-e-duo"
          // One long word ("Praggnanandhaa") has no place to break in half a phone's width.
          data-long={
            [a, b].some((s) => s.label.split(/\s+/).some((w) => w.length > 11)) ? "" : undefined
          }
        >
          <span>
            <i>{a.name}</i>
            <i>{a.label}</i>
          </span>
          {view.veiled ? (
            <Later id={match.id} />
          ) : (
            // A single game of chess has no score while it is played; its move stands beside.
            <b
              data-words={match.bestOf > 1 || view.headline.length > 1 ? undefined : ""}
              {...revealed(match.id)}
            >
              {match.bestOf > 1
                ? scoreLine(match)
                : view.headline.length > 1
                  ? view.headline.join("–")
                  : "vs"}
            </b>
          )}
          <span>
            <i>{b.name}</i>
            <i>{b.label}</i>
          </span>
        </span>
        <span {...light(b.color, 340, lead >= 0 ? 0.65 : 0.8)}>
          <Disc side={b} size={30} />
        </span>
      </>
    );
  return (
    <div className="bx-enow bx-e-now" data-solo={view.solo ? "" : undefined}>
      <span className="bx-tag">
        <Ping />
        Live
      </span>
      <Link
        to="/match/$matchId"
        params={{ matchId: match.id }}
        className="bx-e-duos"
        aria-label={view.solo ? view.where : `${a?.name ?? ""} against ${b?.name ?? ""}`}
      >
        {duo}
      </Link>
      <div className="bx-enow-t">
        {/* A heat is named by its round already; with its result hidden there is no more to say. */}
        <Meta
          facts={view.solo ? (view.subs.some(Boolean) && !view.veiled ? view.subs : []) : line}
        />
      </div>
      {stream ? (
        <div className="bx-enow-acts">
          <a href={stream.url} target="_blank" rel="noreferrer" className="bx-btn" data-k="main">
            <Play size={15} data-fill="" aria-hidden />
            Watch on {platformOf(stream)}
          </a>
        </div>
      ) : null}
      <ChevronRight size={20} className="bx-enow-go" aria-hidden />
    </div>
  );
}
