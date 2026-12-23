import {
  type Broadcast,
  embedOf,
  languageName,
  languageOf,
  mainStream,
  type Match,
  PLATFORM_NAME,
  type Recording,
  replayOf,
} from "@bearing/domain";
import { playing, tell } from "./playing";
import { HOUR } from "@bearing/domain/days";

/** How many pages of each match are on screen; those draw their match's player. */
const present = new Map<string, number>();

export function onPage(matchId: string, step: 1 | -1) {
  present.set(matchId, Math.max(0, (present.get(matchId) ?? 0) + step));
  tell();
}

/** Whether what plays is drawn by its match's page rather than by the dock. */
export function drawnByPage(): boolean {
  return !!playing?.matchId && (present.get(playing.matchId) ?? 0) > 0;
}

/** The viewer's own language, for which broadcast and which recording come first. */
export function viewerLanguage(): string {
  return typeof navigator === "undefined" ? "en" : (navigator.language ?? "en");
}

/** The site the page is on, which some platforms ask of whoever shows their player. */
export function host(): string {
  return typeof location === "undefined" ? "localhost" : location.hostname;
}

/** The width a player has on a page: the window less the gutters, 16 pixels each side. */
export const pageWidth = () => (typeof innerWidth === "number" ? innerWidth - 32 : 0);

/** The language something is spoken in, where it is known and not the viewer's own. */
export function foreign(language: string | undefined, prefer: string): string | undefined {
  const lang = languageOf(language);
  return lang && lang !== languageOf(prefer) ? languageName(lang) : undefined;
}

/** Whether this can play in the page at a width, and if so its player's address. */
export function playable(item: Broadcast | Recording, width: number): string | undefined {
  const embed = embedOf(item, host());
  if (!embed) return undefined;
  return embed.minWidth && width < embed.minWidth ? undefined : embed.src;
}

// ---- The main button ----

/** The broadcast a match is watched on: its main one, in the viewer's language where it has one. */
export const broadcastOf = (match: Match) => mainStream(match, viewerLanguage());

/** Where a broadcast is watched: "Twitch", or its own name where it is no platform's. */
export const platformOf = (stream: Pick<Broadcast, "platform" | "label">) =>
  stream.platform === "other" ? stream.label : PLATFORM_NAME[stream.platform];

/** Languages in the order they are offered: the viewer's, English, then the most broadcast. */
export function languagesIn(tags: (string | undefined)[], prefer: string): string[] {
  const count = new Map<string, number>();
  for (const tag of tags) {
    const lang = languageOf(tag) ?? "";
    count.set(lang, (count.get(lang) ?? 0) + 1);
  }
  const want = languageOf(prefer);
  const rank = (l: string) => (l === want ? 0 : l === "en" ? 1 : l === "" ? 3 : 2);
  return [...count.keys()].sort((a, b) => rank(a) - rank(b) || count.get(b)! - count.get(a)!);
}

// ---- The dock ----

/** The address of what `MainWatch` offers of a match, if it offers anything. */
export function mainOf(match: Match, prefer: string): string | undefined {
  if (match.status !== "finished") return mainStream(match, prefer)?.url;
  const replay = replayOf(match, prefer);
  return replay?.kind === "recording" ? replay.recording.url : replay?.broadcast.url;
}

/**
 * Whether a match's own page offers its main broadcast at the top: while it is played, once it
 * is over (the recording), and from a couple of hours before the start, not days ahead of it.
 * Where every game has a recording of its own, the list of them is the way to watch.
 */
export function offersWatch(match: Match, now: number): boolean {
  if (match.status === "finished" && !match.veiled)
    return match.games.filter((g) => g.vods?.length).length < 2;
  return match.status !== "scheduled" || Date.parse(match.scheduledAt) - now < 2 * HOUR;
}
