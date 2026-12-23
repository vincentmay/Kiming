import { Play, X } from "lucide-react";
import { type Broadcast, mainStream, type Match, type Recording, replayOf } from "@bearing/domain";
import { usePlaying, watch, type Watching } from "./playing";
import { foreign, pageWidth, platformOf, playable, viewerLanguage } from "./stream";

/**
 * The one way to watch a match, for a hero or the top of its page: its main broadcast while it
 * is to come or under way (the organiser's own in the viewer's language where there is one),
 * the recording of its first game once it is over, or a chess game's own page on Lichess.
 * Nothing at all where there is none of these.
 *
 * With `onWatch` (`watch` from this file, as a rule), a broadcast or recording that can play
 * in the page is handed to it instead of being opened elsewhere: on the match's page it plays
 * in its `Broadcasts`, anywhere else in the dock.
 */
export function MainWatch({
  match,
  onWatch,
  kind = "main",
}: {
  match: Match;
  onWatch?: (watching: Watching) => void;
  /** "main" for the strong button, "quiet" for one among others. */
  kind?: "main" | "quiet";
}) {
  const prefer = viewerLanguage();
  const playing = usePlaying();
  let item: Broadcast | Recording;
  let words: string;
  let title: string;
  if (match.status === "finished") {
    const replay = replayOf(match, prefer);
    if (!replay) return null;
    if (replay.kind === "recording") {
      item = replay.recording;
      // The same words whatever the game calls its parts (maps, games), and for a match kept
      // back, which is not told how many of them it went to.
      words = "Watch the recording";
      title = (!match.veiled && match.games[replay.game]?.label) || "From the start";
    } else {
      item = replay.broadcast;
      // Its address starts with the broadcast, not with this match.
      words = item.platform === "lichess" ? "Replay on Lichess" : "Watch the full broadcast";
      title = replay.broadcast.label;
    }
  } else {
    const stream = mainStream(match, prefer);
    if (!stream) return null;
    item = stream;
    words = `Watch on ${platformOf(stream)}`;
    title = stream.label;
  }
  const inPage = onWatch && playable(item, pageWidth());
  const spoken = foreign(item.language, prefer);
  // While it plays, the same button ends it.
  const on = !!inPage && playing?.matchId === match.id && playing.item.url === item.url;
  const body = (
    <>
      {on ? <X size={15} aria-hidden /> : <Play size={15} data-fill="" aria-hidden />}
      {on ? "Stop watching" : spoken ? `${words} in ${spoken}` : words}
    </>
  );
  if (inPage)
    return (
      <button
        type="button"
        className="bx-btn"
        data-k={kind}
        onClick={() => (on ? watch(null) : onWatch({ item, title, matchId: match.id }))}
      >
        {body}
      </button>
    );
  return (
    <a href={item.url} target="_blank" rel="noreferrer" className="bx-btn" data-k={kind}>
      {body}
    </a>
  );
}
