import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import {
  type Match,
  broadcastOf,
  channelOf,
  clockOf,
  embedOf,
  isReplay,
  mainStream,
  orderBroadcasts,
  platformOf,
  recordingOf,
  replayOf,
  streamsOf,
  veil,
  videoStartOf,
  vodsOf,
} from "../src/index.ts";
import { type LichessBroadcast, mapBroadcast } from "../src/sources/lichess.ts";
import { type LolDetails, recordingsOf } from "../src/sources/lolesports.ts";
import { type PandaMatch, mapLiveMatch } from "../src/sources/pandascore.ts";
import { type SggSet, recordingOfSet, scoresOf, streamOfSet } from "../src/sources/startgg.ts";

const match = (over: Partial<Match> = {}): Match => ({
  id: "m",
  tournamentId: "t",
  stageId: "s",
  roundId: "r",
  scheduledAt: "2026-11-14T19:00:00.000Z",
  bestOf: 3,
  status: "finished",
  sides: [{ competitorId: "a" }, { competitorId: "b" }],
  games: [
    { label: "Game 1", status: "finished", winner: 0 },
    { label: "Game 2", status: "finished", winner: 0 },
  ],
  ...over,
});

describe("addresses", () => {
  test("the platform and the channel are read from the address", () => {
    expect(platformOf("https://www.twitch.tv/ESLCS")).toBe("twitch");
    expect(channelOf("https://www.twitch.tv/ESLCS")).toBe("ESLCS");
    expect(channelOf("https://www.twitch.tv/psp1g?tt_content=channel_name")).toBe("psp1g");
    expect(platformOf("https://kick.com/starladder")).toBe("kick");
    expect(channelOf("https://www.youtube.com/@ESLCS/live")).toBe("ESLCS");
    expect(channelOf("https://www.youtube.com/watch?v=ECJoJ7ez7-4")).toBeUndefined();
    expect(platformOf("https://w.tv/1win_cs")).toBe("other");
    expect(platformOf("not an address")).toBe("other");
  });

  test("a video or a game's page is a recording, a channel never is", () => {
    expect(isReplay("https://www.youtube.com/watch?v=ECJoJ7ez7-4")).toBe(true);
    expect(isReplay("https://youtu.be/ECJoJ7ez7-4")).toBe(true);
    expect(isReplay("https://www.youtube.com/@ESLCS")).toBe(false);
    expect(isReplay("https://www.twitch.tv/videos/2928754940")).toBe(true);
    expect(isReplay("https://www.twitch.tv/eslcs")).toBe(false);
    expect(isReplay("https://kick.com/starladder")).toBe(false);
    expect(isReplay("https://lichess.org/broadcast/wcc-2026/game-6/b0ACq4LF/q6Dz7E8d")).toBe(true);
    expect(isReplay("https://lichess.org/broadcast/wcc-2026/game-6/b0ACq4LF")).toBe(false);
  });

  test("a moment in an address is read in every way the platforms write it", () => {
    expect(videoStartOf("https://www.youtube.com/watch?v=x&t=754")).toBe(754);
    expect(videoStartOf("https://www.youtube.com/watch?v=x&t=754s")).toBe(754);
    expect(videoStartOf("https://www.twitch.tv/videos/1?t=1h2m3s")).toBe(3723);
    expect(videoStartOf("https://www.youtube.com/watch?v=x")).toBeUndefined();
    expect(clockOf(5025)).toBe("1:23:45");
    expect(clockOf(245)).toBe("4:05");
  });

  test("a recording's address starts where the game starts", () => {
    expect(recordingOf("youtube", "c5ZgeZ0QdDI", 2855)?.url).toBe(
      "https://www.youtube.com/watch?v=c5ZgeZ0QdDI&t=2855s",
    );
    expect(recordingOf("twitch", "2928754940", 7992)?.url).toBe(
      "https://www.twitch.tv/videos/2928754940?t=2h13m12s",
    );
    expect(recordingOf("youtube", "abc", 0)?.startSeconds).toBeUndefined();
    expect(recordingOf("other", "abc")).toBeUndefined();
  });
});

describe("broadcasts of a match", () => {
  test("the main one first, then the organiser's, each address once", () => {
    const list = orderBroadcasts([
      broadcastOf("https://www.twitch.tv/costream", { language: "en" }),
      broadcastOf("https://www.twitch.tv/eslcs", { language: "en", official: true }),
      broadcastOf("https://www.twitch.tv/ESLCS", { language: "en", official: true }),
      broadcastOf("https://www.youtube.com/watch?v=abcdefgh", { language: "ru", main: true }),
    ]);
    expect(list.map((b) => b.label)).toEqual(["YouTube", "eslcs", "costream"]);
    expect(list[0]).toMatchObject({ main: true, official: true, replay: true });
  });

  test("a stored match with only its one stream still has it", () => {
    const old = match({ stream: { label: "Twitch", url: "https://www.twitch.tv/pgl" } });
    expect(streamsOf(old)).toEqual([
      {
        url: "https://www.twitch.tv/pgl",
        label: "Twitch",
        platform: "twitch",
        official: true,
        main: true,
      },
    ]);
    expect(streamsOf(match({ stream: { label: "Main stream", url: "#" } }))).toEqual([]);
  });

  test("the organiser's own broadcast in the viewer's language is offered first", () => {
    const m = match({
      streams: [
        broadcastOf("https://www.twitch.tv/pgl_ru", { language: "ru", main: true }),
        broadcastOf("https://www.twitch.tv/pgl", { language: "en", official: true }),
      ],
    });
    expect(mainStream(m)?.label).toBe("pgl");
    expect(mainStream(m, "de")?.label).toBe("pgl_ru");
  });
});

describe("watching a finished match again", () => {
  const vods = [
    {
      url: "https://www.youtube.com/watch?v=es&t=10s",
      platform: "youtube" as const,
      language: "es-ES",
      startSeconds: 10,
    },
    {
      url: "https://www.youtube.com/watch?v=en&t=1s",
      platform: "youtube" as const,
      language: "en-US",
      startSeconds: 1,
    },
  ];

  test("the first game's recording, in English where the viewer's language has none", () => {
    const m = match({
      games: [
        { label: "Game 1", status: "finished", winner: 0, vods },
        { label: "Game 2", status: "finished" },
      ],
    });
    expect(replayOf(m)).toEqual({ kind: "recording", recording: vods[1], game: 0 });
    expect(replayOf(m, "es")?.kind === "recording" && replayOf(m, "es")).toMatchObject({
      recording: vods[0],
    });
    expect(vodsOf({ vods }, "fr")[0]).toBe(vods[1]);
  });

  test("a channel is never offered as a recording", () => {
    const m = match({ stream: { label: "Twitch", url: "https://www.twitch.tv/pgl" } });
    expect(replayOf(m)).toBeUndefined();
  });

  test("a broadcast that was one video, or a chess game's page, is", () => {
    const m = match({ stream: { label: "Lichess", url: "https://lichess.org/broadcast/a/b/c/d" } });
    expect(replayOf(m)).toMatchObject({ kind: "page", broadcast: { platform: "lichess" } });
  });

  test("a match kept back keeps its first game's recordings and nothing else of its games", () => {
    const m = match({
      games: [
        { label: "Game 1", status: "finished", winner: 0, vods },
        { label: "Game 2", status: "finished", winner: 0, vods },
      ],
    });
    const world = {
      now: "2026-11-15T00:00:00.000Z",
      disciplines: [],
      organizations: [],
      competitors: [],
      stints: [],
      tournaments: [],
      matches: [m],
      follows: [],
      rankings: [],
    };
    const kept = veil(world, [{ kind: "match", id: "m", since: "2026-11-14T00:00:00.000Z" }]).world
      .matches[0]!;
    expect(kept.veiled).toBe(true);
    expect(kept.games).toEqual([]);
    expect(kept.replay).toEqual(vods);
    expect(replayOf(kept)).toMatchObject({ kind: "recording", game: 0 });
  });
});

describe("players in the page", () => {
  test("YouTube privacy-enhanced, inline, from the game's start", () => {
    const yt = recordingOf("youtube", "c5ZgeZ0QdDI", 2855)!;
    expect(embedOf(yt, "kiming.vincentmay.com")?.src).toBe(
      "https://www.youtube-nocookie.com/embed/c5ZgeZ0QdDI?playsinline=1&autoplay=1&rel=0&start=2855",
    );
  });

  test("Twitch names the page's host and asks for 400 pixels", () => {
    const live = embedOf(broadcastOf("https://www.twitch.tv/eslcs"), "localhost");
    expect(live).toEqual({
      src: "https://player.twitch.tv/?parent=localhost&autoplay=true&channel=eslcs",
      minWidth: 400,
    });
    const vod = embedOf(recordingOf("twitch", "2928754940", 7992)!, "kiming.vincentmay.com");
    expect(vod?.src).toContain("video=v2928754940");
    expect(vod?.src).toContain("time=2h13m12s");
  });

  test("Kick's channels play in the page; a YouTube channel and other platforms do not", () => {
    expect(embedOf(broadcastOf("https://kick.com/starladder"), "x")?.src).toBe(
      "https://player.kick.com/starladder?autoplay=true",
    );
    expect(embedOf(broadcastOf("https://www.youtube.com/@ESLCS"), "x")).toBeUndefined();
    expect(embedOf(broadcastOf("https://www.huya.com/123"), "x")).toBeUndefined();
  });
});

describe("sources", () => {
  test("PandaScore: every broadcast, with its language, the main one first", () => {
    const m: PandaMatch = {
      id: 1,
      name: "A vs B",
      status: "running",
      scheduled_at: "2026-11-29T12:00:00Z",
      number_of_games: 3,
      tournament_id: 9,
      opponents: [],
      streams_list: [
        {
          main: false,
          official: false,
          language: "uk",
          raw_url: "https://www.youtube.com/watch?v=rrX7LhYzf2w",
        },
        {
          main: false,
          official: true,
          language: "en",
          raw_url: "https://www.twitch.tv/blastpremier",
        },
        {
          main: true,
          official: true,
          language: "ru",
          raw_url: "https://www.twitch.tv/blastpremier_ru",
        },
        { main: false, official: false, language: "en" },
      ],
    };
    const mapped = mapLiveMatch(m, "cs2")!;
    expect(mapped.stream).toEqual({ label: "Twitch", url: "https://www.twitch.tv/blastpremier" });
    expect(mapped.streams?.map((b) => [b.label, b.language, !!b.official])).toEqual([
      ["blastpremier_ru", "ru", true],
      ["blastpremier", "en", true],
      ["YouTube", "uk", false],
    ]);
  });

  test("lolesports: each game's recordings, from where the game begins", () => {
    const details = JSON.parse(
      readFileSync(new URL("./fixtures/lolesports-event.json", import.meta.url), "utf8"),
    ) as LolDetails;
    const first = recordingsOf(details, 1);
    expect(first.map((r) => [r.platform, r.language, r.startSeconds])).toEqual([
      ["youtube", "de-DE", 2077],
      ["youtube", "en-US", 1],
      ["youtube", "es-MX", undefined],
      ["twitch", "hu-HU", 7992],
      ["soop", "ko-KR", undefined],
    ]);
    expect(recordingsOf(details, 2).find((r) => r.language === "en-US")?.url).toBe(
      "https://www.youtube.com/watch?v=c5ZgeZ0QdDI&t=2855s",
    );
    // A game that was not needed has none.
    expect(recordingsOf(details, 5)).toEqual([]);
  });

  test("start.gg: the set's stream on Twitch, and its recording where it is one", () => {
    const set: SggSet = {
      id: 1,
      stream: { streamName: "rocketleague", streamSource: "TWITCH" },
      vodUrl: "https://youtu.be/abcdefgh?t=95",
    };
    expect(streamOfSet(set)).toMatchObject({
      url: "https://www.twitch.tv/rocketleague",
      main: true,
    });
    expect(recordingOfSet(set)).toEqual({
      url: "https://youtu.be/abcdefgh?t=95",
      platform: "youtube",
      startSeconds: 95,
    });
    expect(recordingOfSet({ id: 2, vodUrl: "https://www.twitch.tv/rocketleague" })).toBeUndefined();
    expect(
      streamOfSet({ id: 3, stream: { streamName: "x y", streamSource: "YOUTUBE" } }),
    ).toBeUndefined();
  });

  test("start.gg: a set's recording is carried to the match Kiming has, even without goals", () => {
    const set: SggSet = {
      id: 1,
      slots: [{ entrant: { id: 1, name: "A" } }, { entrant: { id: 2, name: "B" } }],
      vodUrl: "https://www.youtube.com/watch?v=abcdefgh",
    };
    const known = {
      key: "ps-1",
      tournamentId: "t",
      scheduledAt: "2026-11-29T12:00:00Z",
      sides: [],
      games: [],
    };
    expect(scoresOf(set, known, false)).toEqual({
      key: "ps-1",
      games: [],
      vod: { url: "https://www.youtube.com/watch?v=abcdefgh", platform: "youtube" },
    });
  });

  test("Lichess: a game's broadcast is its own page, which is also its record", () => {
    const source = JSON.parse(
      readFileSync(new URL("./fixtures/lichess-broadcast.json", import.meta.url), "utf8"),
    ) as LichessBroadcast;
    const mapped = mapBroadcast(source, Date.UTC(2026, 10, 16, 9, 0));
    const one = mapped.matches[0]!;
    const gameId = one.id.replace(/^lichess-/, "");
    expect(one.stream?.url.endsWith(`/${gameId}`)).toBe(true);
    expect(replayOf({ ...one, status: "finished" })?.kind).toBe("page");
  });
});
