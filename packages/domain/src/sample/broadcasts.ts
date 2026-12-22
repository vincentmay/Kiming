import { PLATFORM_NAME, broadcastOf, orderBroadcasts, recordingOf } from "../broadcasts.ts";
import type { Broadcast, Match, Recording } from "../model.ts";

/**
 * Where the sample's matches are shown, in the shapes the sources give (`docs/DATA-SOURCES.md`,
 * "Broadcasts and recordings"): PandaScore's list of channels in several languages for what is
 * live or to come, lolesports' recordings per game with where each game begins, a YouTube video
 * that stays as the recording of a whole match. The channels and videos are real ones of other
 * events, so that a player opened on the sample has something to play; what they show is not
 * the sample's match. A finished match left out here has no recording, as most real ones.
 */

type Said = [url: string, language: string, kind?: "main" | "official"];

const list = (said: Said[]): Broadcast[] =>
  orderBroadcasts(
    said.map(([url, language, kind]) =>
      broadcastOf(url, { language, official: kind === "official", main: kind === "main" }),
    ),
  );

const CS2: Said[] = [
  ["https://www.twitch.tv/eslcs", "en", "main"],
  ["https://www.youtube.com/watch?v=_tVn4-b4UoU", "en", "official"],
  ["https://www.twitch.tv/gaules", "pt-BR"],
  ["https://www.twitch.tv/1pvcs", "fr"],
  ["https://kick.com/eslcs", "en", "official"],
];

const LOL: Said[] = [
  ["https://www.twitch.tv/riotgames", "en", "main"],
  ["https://www.youtube.com/@lolesports/live", "en", "official"],
  ["https://www.twitch.tv/lck", "ko-KR", "official"],
  ["https://www.twitch.tv/otplol_", "fr"],
  ["https://www.twitch.tv/caedrel", "en"],
];

const LIVE: Record<string, Said[]> = {
  "cs2-copenhagen-masters-2026-po-sf2": CS2,
  "cs2-copenhagen-masters-2026-po-final": CS2.slice(0, 2),
  "lol-rift-invitational-2026-sf1": LOL,
  "lol-rift-invitational-2026-sf2": LOL.slice(0, 3),
  "rl-winter-open-2026-final": [
    ["https://www.twitch.tv/rocketleague", "en", "main"],
    ["https://www.twitch.tv/rocketbaguette", "fr"],
  ],
  "tm-cup-finals-2026-qf-A": [["https://www.twitch.tv/trackmania", "en", "main"]],
};

/** A video per language, and where in it each game of the match begins, in seconds. */
const RECORDED: Record<string, { videos: [id: string, language: string][]; starts: number[] }> = {
  "cs2-copenhagen-masters-2026-po-sf1": {
    videos: [
      ["_NKWvOjIWBI", "en"],
      ["ABBpqv9N1G4", "pt-BR"],
      ["FyQbbx1dhTc", "fr"],
    ],
    starts: [1260, 5040, 8460, 11_700, 15_000],
  },
  "lol-rift-invitational-2026-qf1": {
    videos: [["JOEjG2QjgSI", "en"]],
    starts: [4978, 8520, 11_940, 15_300, 18_600],
  },
};

/** Finished, with one YouTube video of the whole match and no recording per game. */
const WHOLE: Record<string, Said[]> = {
  "cs2-copenhagen-masters-2026-po-qf1": [
    ["https://www.youtube.com/watch?v=5qmLPi-BjBc", "en", "main"],
  ],
};

/** Gives the sample's matches their broadcasts and recordings, in place. */
export function addBroadcasts(matches: Match[]): void {
  for (const m of matches) {
    const said = LIVE[m.id] ?? WHOLE[m.id];
    if (said && (m.status !== "finished" || WHOLE[m.id])) {
      m.streams = list(said);
      const main = m.streams[0]!;
      m.stream = { label: PLATFORM_NAME[main.platform], url: main.url };
    }
    const kept = RECORDED[m.id];
    if (kept && m.status === "finished")
      m.games.forEach((g, i) => {
        if (g.status !== "finished") return;
        g.vods = kept.videos.flatMap(([id, language]): Recording[] => {
          const r = recordingOf("youtube", id, kept.starts[i], language);
          return r ? [r] : [];
        });
      });
  }
}
