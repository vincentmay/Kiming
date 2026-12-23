import { ArrowUpRight, Maximize2, Play, Volume2, VolumeX } from "lucide-react";
import { type Match, winnerOf } from "@bearing/domain";
import { Front } from "~/parts/front/front";
import { sideLights } from "~/parts/front/lights";
import { useRoom } from "~/parts/front/room";
import { Disc } from "~/parts/marks/disc";
import { GameIcon } from "~/parts/marks/game";
import { Dots } from "~/parts/score/dots";
import { Later } from "~/parts/score/score";
import { HowItGoes } from "~/parts/series/series";
import { broadcastOf, platformOf } from "~/parts/streams/stream";
import { Ping } from "~/ui/ping";
import { CardSky } from "~/ui/sky/sky";
import { OnSky } from "~/ui/sky/top-card";
import { Tick } from "~/ui/tick";
import type { Board } from "~/view/board";
import type { MatchView } from "~/view/match";
import type { SideView } from "~/view/side";
import { hasStream, leadOf, streamOf } from "./games";
import { nameOfView, type TileProps, TileTools } from "./tile-tools";

/**
 * The game being played, under the series: which it is with its own score ("Anubis 9–7",
 * "Game 4 3–2"), then where it stands ("round 17", "1:12").
 */
function innerOf(view: MatchView): [string, string] {
  const { match, game } = view;
  const where = view.status.replace(/^Live( · )?/, "");
  if (!view.live || !game || match.bestOf < 2) return ["", where];
  const parts = where.split(" · ");
  // The status names the game again ("game 4 · 27:12"): it is said once, by its label.
  if (/^(game|map) \d+$/i.test(parts[0] ?? "")) parts.shift();
  return [[game.label, game.scores?.join("–")].filter(Boolean).join(" "), parts.join(" ")];
}

/** The score of a match, as large as it is drawn: the series, or the field's leaders. */
function Scoreboard({ view, board, big }: { view: MatchView; board: Board; big?: boolean }) {
  const { match, sides } = view;
  const [a, b] = sides;
  const hidden = view.veiled && match.status !== "scheduled";
  if (view.solo || !a || !b) {
    const leaders = view.standings.slice(0, big ? 6 : 4);
    const where = view.status.replace(/^Live( · )?/, "");
    // Before the first round is over everyone has nought, which says nothing about anyone.
    const counted = view.standings.some((s) => s.points);
    return (
      <div className="wv-field">
        {leaders.map((s, i) => (
          <div key={s.side.id ?? i}>
            <span>{view.veiled || !counted ? "" : i + 1}</span>
            <Disc side={s.side} size={big ? 26 : 20} />
            <b>{s.side.name}</b>
            {view.veiled || !counted ? null : <em>{s.points}</em>}
          </div>
        ))}
        {hidden ? (
          <small className="wv-field-later">
            <Later size="m" id={match.id} />
          </small>
        ) : where ? (
          <small>{where}</small>
        ) : null}
      </div>
    );
  }
  // Each side lights the sky of the screen it stands on, as on the Live page's card.
  const lit = sideLights(view, board);
  const won = match.status === "finished" && !view.veiled ? winnerOf(match) : undefined;
  const lead = leadOf(view);
  const [inner, at] = hidden ? ["", ""] : innerOf(view);
  const figure = hidden ? (
    <Later size={big ? "l" : "m"} id={match.id} />
  ) : match.status === "scheduled" && !view.resumes ? (
    <span className="wv-time">{board.times.clock(match.scheduledAt)}</span>
  ) : lead.length === 2 ? (
    <span className="wv-num">
      {view.live ? <Tick>{lead[0] ?? ""}</Tick> : lead[0]}
      <i>:</i>
      {view.live ? <Tick>{lead[1] ?? ""}</Tick> : lead[1]}
    </span>
  ) : (
    <span className="wv-words">{lead.join(" ")}</span>
  );
  const side = (s: SideView, index: number) => (
    <span className="wv-side" data-lost={typeof won === "number" && won !== index ? "" : undefined}>
      <span className="wv-light" {...lit[index]}>
        <Disc side={s} size={big ? 64 : 40} />
      </span>
      <b data-open={s.id ? undefined : ""}>{s.name}</b>
    </span>
  );
  return (
    <div className="wv-duel">
      {side(a, 0)}
      <span className="wv-mid">
        {figure}
        {inner || at ? (
          <small>
            {inner ? <b>{inner}</b> : null}
            {at ? <span>{at}</span> : null}
          </small>
        ) : null}
      </span>
      {side(b, 1)}
    </div>
  );
}

/**
 * The maps or games of a series, small: what is done, what is on, what may come. Games known
 * only by their number are a dot each, in the colour of whoever won; maps are named. `full`
 * (a game in focus, where there is room) writes every one out with its score.
 */
function Maps({ view, full }: { view: MatchView; full?: boolean }) {
  const { match, sides } = view;
  if (view.solo || view.veiled || match.games.length < 2 || match.games.length > 7) return null;
  const numbered = match.games.every((g) => /^(Map|Game) \d+$/.test(g.label));
  if (!full && numbered)
    return (
      <div className="wv-dots">
        <Dots dots={view.series} sides={sides} size={11} gap={6} fix center />
      </div>
    );
  // Three maps have room for their scores on a tile; five do not.
  const scores = full || match.games.length <= 3;
  return (
    <div className="wv-maps" data-full={full ? "" : undefined}>
      {match.games.map((g, i) => {
        const won = typeof g.winner === "number" ? sides[g.winner] : undefined;
        return (
          <span
            key={i}
            data-k={g.status === "live" ? "now" : g.status === "scheduled" ? "open" : undefined}
            title={g.label}
          >
            {won ? <i style={{ background: won.color }} /> : null}
            {g.label}
            {scores && g.scores && g.status !== "scheduled" ? <b>{g.scores.join("–")}</b> : null}
          </span>
        );
      })}
    </div>
  );
}

/**
 * A match of a team game or a race as a tile: a screen that shows the score large, or the
 * broadcast once the viewer asks for it, and a line under it with the event and the maps.
 */
export function MatchTile({
  match,
  board,
  onFocus,
  onHide,
  mini,
  width,
  playing,
  sound,
  onPlay,
  onSound,
}: TileProps & {
  /** The width the tile is drawn at, for whether its broadcast can play in it. */
  width: number;
  playing: boolean;
  sound: boolean;
  onPlay: (on: boolean) => void;
  onSound: () => void;
}) {
  const view = board.view(match);
  const name = nameOfView(view);
  const src = playing ? streamOf(match, width, !sound) : undefined;
  const can = !mini && !!streamOf(match, width, true);
  const elsewhere = !mini && !can && hasStream(match);
  return (
    <article
      className="wv-tile wv-match"
      data-mini={mini ? "" : undefined}
      data-done={match.status === "finished" ? "" : undefined}
      data-on={board.atlas.isFollowed(match) ? "" : undefined}
    >
      <div className="wv-screen">
        {src ? (
          <iframe
            key={src}
            src={src}
            title={`${name}: broadcast`}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <>
            <CardSky />
            <button
              type="button"
              className="wv-hit"
              data-match={match.id}
              onClick={onFocus}
              aria-label={`Focus ${name}`}
            />
            <OnSky value>
              <Scoreboard view={view} board={board} />
            </OnSky>
            {mini ? null : <Maps view={view} />}
          </>
        )}
      </div>
      <div className="wv-bar">
        {view.live ? <Ping /> : null}
        <GameIcon game={view.discipline.id} size={mini ? 13 : 15} />
        {/* The game and the part of the event; the event itself is the heading over the tile. */}
        <span className="wv-where">
          <b>{mini ? view.discipline.short : view.discipline.name}</b>
          <small>{view.where}</small>
        </span>
        {src ? (
          <span className="wv-mini-score">
            {view.veiled ? <Later size="s" id={match.id} /> : leadOf(view).join(":")}
          </span>
        ) : null}
        {mini ? null : (
          <TileTools match={match} name={name} onHide={onHide}>
            {src ? (
              <button
                type="button"
                className="wv-tool"
                onClick={onSound}
                aria-label={sound ? "Mute" : "Sound on"}
                title={sound ? "Mute" : "Sound on"}
              >
                {sound ? <Volume2 size={15} aria-hidden /> : <VolumeX size={15} aria-hidden />}
              </button>
            ) : null}
            {src ? (
              <button
                type="button"
                className="wv-tool"
                onClick={onFocus}
                aria-label={`Focus ${name}`}
                title="Focus"
              >
                <Maximize2 size={14} aria-hidden />
              </button>
            ) : null}
            {can ? (
              <button
                type="button"
                className="wv-tool"
                data-k={src ? "on" : undefined}
                onClick={() => onPlay(!src)}
                aria-label={src ? "Stop the broadcast" : "Play the broadcast"}
                title={src ? "Stop the broadcast" : "Play the broadcast"}
              >
                <Play size={14} aria-hidden data-fill="" />
              </button>
            ) : elsewhere ? (
              <a
                className="wv-tool"
                data-word=""
                href={broadcastOf(match)!.url}
                target="_blank"
                rel="noreferrer"
                aria-label={`Watch on ${platformOf(broadcastOf(match)!)}`}
              >
                {platformOf(broadcastOf(match)!)}
                <ArrowUpRight size={14} aria-hidden />
              </a>
            ) : null}
          </TileTools>
        )}
      </div>
    </article>
  );
}

/**
 * A match of a team game in focus: its broadcast, large, where the viewer asks for it, the
 * score, the maps, and the way to everything else on the match's own page.
 */
export function MatchFocus({
  match,
  board,
  width,
  playing,
  onPlay,
}: {
  match: Match;
  board: Board;
  width: number;
  playing: boolean;
  onPlay: (on: boolean) => void;
}) {
  const view = board.view(match);
  const room = useRoom();
  const src = playing ? streamOf(match, width, false) : undefined;
  // Until its broadcast plays here, a match in focus is the card the Live page leads with. Its
  // broadcast plays in the focus where it fits there, and otherwise in the dock, as on Live.
  if (!src)
    return (
      <div className="wv-mfocus">
        <Front
          view={view}
          board={board}
          size={room ? "stage" : "row"}
          chips={view.veiled}
          onWatch={streamOf(match, width, false) ? () => onPlay(true) : undefined}
        />
        <HowItGoes view={view} />
      </div>
    );
  return (
    <div className="wv-mfocus">
      <div className="wv-screen wv-screen-big">
        <iframe
          key={src}
          src={src}
          title={`${nameOfView(view)}: broadcast`}
          allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
          allowFullScreen
        />
      </div>
      <Scoreboard view={view} board={board} />
      <HowItGoes view={view} />
    </div>
  );
}
