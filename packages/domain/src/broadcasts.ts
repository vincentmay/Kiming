import type { Broadcast, GameResult, Match, Platform, Recording } from "./model.ts";

/**
 * Where a match is shown and where it can be watched again, read from the addresses sources
 * give. Nothing here fetches anything.
 *
 * Two rules hold throughout. A recording is a video or a page that keeps showing this match;
 * a channel never is, because by the time someone looks it shows something else. And a
 * player is only ever put in the page for a platform that allows it and an address it can
 * play (`embedOf`); everything else is opened on its own site.
 */

/** The platform's own name, as a viewer knows it. */
export const PLATFORM_NAME: Record<Platform, string> = {
  twitch: "Twitch",
  youtube: "YouTube",
  kick: "Kick",
  soop: "SOOP",
  huya: "Huya",
  douyu: "Douyu",
  bilibili: "Bilibili",
  lichess: "Lichess",
  other: "Stream",
};

/** The platform an address belongs to. */
export function platformOf(url: string): Platform {
  const host = hostOf(url);
  if (/(^|\.)twitch\.tv$/.test(host)) return "twitch";
  if (/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host)) return "youtube";
  if (/(^|\.)kick\.com$/.test(host)) return "kick";
  if (/(^|\.)(sooplive\.co\.kr|sooplive\.com|afreecatv\.com)$/.test(host)) return "soop";
  if (/(^|\.)huya\.com$/.test(host)) return "huya";
  if (/(^|\.)douyu\.com$/.test(host)) return "douyu";
  if (/(^|\.)bilibili\.com$/.test(host)) return "bilibili";
  if (/(^|\.)lichess\.org$/.test(host)) return "lichess";
  return "other";
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function pathOf(url: string): string[] {
  try {
    return new URL(url).pathname.split("/").filter(Boolean);
  } catch {
    return [];
  }
}

/** A YouTube video's id, where the address is one video (live or not) and not a channel. */
export function youtubeVideo(url: string): string | undefined {
  if (platformOf(url) !== "youtube") return undefined;
  try {
    const u = new URL(url);
    const path = pathOf(url);
    const id =
      u.searchParams.get("v") ??
      (hostOf(url).endsWith("youtu.be") ? path[0] : undefined) ??
      (path[0] === "live" || path[0] === "embed" || path[0] === "shorts" ? path[1] : undefined);
    return id && /^[\w-]{6,}$/.test(id) && id !== "live_stream" ? id : undefined;
  } catch {
    return undefined;
  }
}

/** The channel an address shows, where the address names it: "eslcs" of twitch.tv/eslcs. */
export function channelOf(url: string): string | undefined {
  const platform = platformOf(url);
  const path = pathOf(url);
  const first = path[0];
  if (!first) return undefined;
  if (platform === "twitch" || platform === "kick")
    return first === "videos" || first === "popout" ? undefined : first;
  if (platform === "youtube") {
    if (first.startsWith("@")) return first.slice(1);
    if ((first === "c" || first === "user") && path[1]) return path[1];
    return undefined;
  }
  if (platform === "soop") return hostOf(url).startsWith("play.") ? first : undefined;
  if (platform === "huya" || platform === "douyu") return first;
  return undefined;
}

/**
 * Whether the address keeps showing this match once it is over: one YouTube video (a live
 * broadcast is kept under the same address afterwards), a recorded video on Twitch or SOOP,
 * or a game's own page on Lichess. A channel never does.
 */
export function isReplay(url: string): boolean {
  const platform = platformOf(url);
  const path = pathOf(url);
  if (platform === "youtube") return !!youtubeVideo(url);
  if (platform === "twitch") return path[0] === "videos" && !!path[1];
  if (platform === "soop") return hostOf(url).startsWith("vod.") && path[0] === "player";
  // A Lichess broadcast game: broadcast / tour / round / round id / game id.
  if (platform === "lichess") return path[0] === "broadcast" && path.length >= 5;
  return false;
}

/** One broadcast from its address and what the source says of it. */
export function broadcastOf(
  url: string,
  said: { language?: string; official?: boolean; main?: boolean } = {},
): Broadcast {
  const platform = platformOf(url);
  return {
    url,
    label: channelOf(url) ?? PLATFORM_NAME[platform],
    platform,
    ...(said.language && { language: said.language }),
    ...(said.official || said.main ? { official: true } : {}),
    ...(said.main && { main: true }),
    ...(isReplay(url) && { replay: true }),
  };
}

/**
 * The broadcasts in the order they are offered: the main one, then the organiser's own, then
 * the rest, each address once (sources list a channel again with other letters in capitals).
 */
export function orderBroadcasts(list: Broadcast[]): Broadcast[] {
  const seen = new Set<string>();
  const unique = list.filter((b) => {
    const key = b.url
      .toLowerCase()
      .replace(/^http:/, "https:")
      .replace(/[?#].*$/, "");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const rank = (b: Broadcast) => (b.main ? 0 : b.official ? 1 : 2);
  return unique
    .map((b, i) => ({ b, i }))
    .sort((x, y) => rank(x.b) - rank(y.b) || x.i - y.i)
    .map(({ b }) => b);
}

/**
 * Every broadcast of a match. Matches stored before the list existed have their one `stream`;
 * an address that is only "#" (sample data) is none.
 */
export function streamsOf(match: Pick<Match, "stream" | "streams">): Broadcast[] {
  if (match.streams?.length) return match.streams.filter((b) => b.url && b.url !== "#");
  const one = match.stream;
  if (!one?.url || one.url === "#") return [];
  return [{ ...broadcastOf(one.url, { main: true }), label: one.label }];
}

/**
 * The broadcast to offer first: the organiser's own in the viewer's language, else the main
 * one, else the organiser's, else any. English where the viewer's language is not known, as
 * the stored `stream` was chosen.
 */
export function mainStream(
  match: Pick<Match, "stream" | "streams">,
  prefer = "en",
): Broadcast | undefined {
  const all = streamsOf(match);
  const want = languageOf(prefer);
  return (
    all.find((b) => b.official && want && languageOf(b.language) === want) ??
    all.find((b) => b.main) ??
    all.find((b) => b.official) ??
    all[0]
  );
}

/** The language a tag names, in English words: "Portuguese (Brazil)" for "pt-BR". */
export function languageName(tag: string | undefined, locale = "en"): string | undefined {
  if (!tag) return undefined;
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

/** The main language of a tag: "pt" of "pt-BR". */
export const languageOf = (tag: string | undefined) => tag?.split(/[-_]/)[0]?.toLowerCase();

/**
 * The recordings of a game, the viewer's language first where it has one, then English, then
 * those that start where the game starts, then the rest in the source's order.
 */
export function vodsOf(game: Pick<GameResult, "vods">, prefer?: string): Recording[] {
  const want = languageOf(prefer);
  const score = (r: Recording) => {
    const lang = languageOf(r.language);
    return (
      (want && lang === want ? 0 : lang === "en" ? 1 : 2) * 2 +
      (r.startSeconds !== undefined ? 0 : 1)
    );
  };
  return (game.vods ?? [])
    .map((r, i) => ({ r, i }))
    .sort((a, b) => score(a.r) - score(b.r) || a.i - b.i)
    .map(({ r }) => r);
}

/** What "watch it again" opens: a recording, never a channel. */
export type Replay =
  | { kind: "recording"; recording: Recording; game: number }
  | { kind: "page"; broadcast: Broadcast };

/**
 * How a finished match is watched again: the recording of its first game where there is one,
 * otherwise a broadcast whose address still shows the match (a Lichess game, a YouTube
 * video). Nothing where there is neither; a channel is never offered for this.
 */
export function replayOf(match: Match, prefer?: string): Replay | undefined {
  const first = match.veiled
    ? match.replay?.length
      ? { vods: match.replay }
      : undefined
    : match.games.find((g) => g.vods?.length);
  const recording = first ? vodsOf(first, prefer)[0] : undefined;
  if (recording) {
    const game = match.veiled ? 0 : match.games.indexOf(first as GameResult);
    return { kind: "recording", recording, game: Math.max(0, game) };
  }
  const want = languageOf(prefer);
  const pages = streamsOf(match).filter((b) => b.replay);
  const page =
    pages.find((b) => want && languageOf(b.language) === want) ??
    pages.find((b) => languageOf(b.language) === "en") ??
    pages[0];
  return page ? { kind: "page", broadcast: page } : undefined;
}

/** "1:23:45" or "4:05" for a number of seconds. */
export function clockOf(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

/**
 * The moment an address starts its video at, in seconds, where it says one: YouTube's and
 * Twitch's `t` ("754", "754s", "1h2m3s") or YouTube's `start`.
 */
export function videoStartOf(url: string): number | undefined {
  let said: string | null = null;
  try {
    const q = new URL(url).searchParams;
    said = q.get("t") ?? q.get("start");
  } catch {
    return undefined;
  }
  if (!said) return undefined;
  if (/^\d+s?$/.test(said)) return Number.parseInt(said, 10) || undefined;
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(said);
  if (!parts || !parts[0]) return undefined;
  const seconds = Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0);
  return seconds || undefined;
}

/** Twitch's way of saying a moment in a video: "1h23m45s". */
function twitchTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 3600)}h${Math.floor((s % 3600) / 60)}m${s % 60}s`;
}

/** A recording on a platform, by the video's id there and where in it the game begins. */
export function recordingOf(
  platform: Platform,
  id: string,
  startSeconds?: number,
  language?: string,
): Recording | undefined {
  const at = startSeconds !== undefined && startSeconds > 0 ? Math.floor(startSeconds) : undefined;
  let url: string;
  if (platform === "youtube")
    url = `https://www.youtube.com/watch?v=${encodeURIComponent(id)}${at ? `&t=${at}s` : ""}`;
  else if (platform === "twitch")
    url = `https://www.twitch.tv/videos/${encodeURIComponent(id)}${at ? `?t=${twitchTime(at)}` : ""}`;
  // SOOP's recordings have no address that starts at a moment; the game's start is still said.
  else if (platform === "soop") url = `https://vod.sooplive.com/player/${encodeURIComponent(id)}`;
  else return undefined;
  return {
    url,
    platform,
    id,
    ...(at !== undefined && { startSeconds: at }),
    ...(language && { language }),
  };
}

/** A player to put in the page: its address, and the narrowest it may be drawn. */
export interface Embed {
  src: string;
  /** Twitch asks that its player be at least 400 by 300; narrower, it is opened on Twitch. */
  minWidth?: number;
}

/**
 * A player for a broadcast or a recording, where its platform offers one that needs no
 * account and the address says what to play: YouTube (privacy-enhanced, from the moment the
 * game begins), Twitch (a channel or a recorded video; `host` is the page's own host name,
 * which Twitch requires) and Kick (a channel). Undefined for everything else, which is opened
 * on its own site.
 */
export function embedOf(item: Broadcast | Recording, host: string): Embed | undefined {
  const start = "startSeconds" in item ? item.startSeconds : undefined;
  if (item.platform === "youtube") {
    const id = ("id" in item && item.id) || youtubeVideo(item.url);
    if (!id) return undefined;
    const q = new URLSearchParams({ playsinline: "1", autoplay: "1", rel: "0" });
    if (start) q.set("start", String(Math.floor(start)));
    return {
      src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?${q.toString()}`,
    };
  }
  if (item.platform === "twitch") {
    const path = pathOf(item.url);
    const video = ("id" in item && item.id) || (path[0] === "videos" ? path[1] : undefined);
    const q = new URLSearchParams({ parent: host, autoplay: "true" });
    if (video) {
      q.set("video", `v${video}`);
      if (start) q.set("time", twitchTime(start));
    } else {
      const channel = channelOf(item.url);
      if (!channel) return undefined;
      q.set("channel", channel);
    }
    return { src: `https://player.twitch.tv/?${q.toString()}`, minWidth: 400 };
  }
  if (item.platform === "kick") {
    const channel = channelOf(item.url);
    return channel
      ? { src: `https://player.kick.com/${encodeURIComponent(channel)}?autoplay=true` }
      : undefined;
  }
  return undefined;
}
