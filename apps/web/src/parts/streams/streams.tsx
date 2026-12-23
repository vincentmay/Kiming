import {
  type Broadcast,
  type Match,
  PLATFORM_NAME,
  type Platform,
  type Recording,
  embedOf,
  languageName,
  languageOf,
  mainStream,
  replayOf,
  streamsOf,
  vodsOf,
} from "@bearing/domain";
import { ArrowUpRight, Play, X } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Link } from "@tanstack/react-router";
import { setPrefs, usePrefs } from "~/viewer/prefs";
import { useAtlas } from "~/data/world/atlas";
import { ShowAll } from "~/parts/stages/grids";
import { nameOf as pageName } from "~/view/trail";
import { Meta, fact } from "~/ui/facts";

/**
 * Where a match can be watched: its broadcasts while it is to come or under way, the
 * recordings of its games once it is over. Nothing here offers a channel as a way to watch a
 * match again; a finished match without a recording has no button at all.
 *
 * A player is put in the page only when the viewer asks for it, never on its own: until then
 * no other site is loaded and nothing of the viewer's is sent anywhere. YouTube plays in its
 * privacy-enhanced form; Twitch only where the player can be the 400 pixels wide Twitch asks
 * for, and is opened on Twitch otherwise; Kick plays its channels. Everything else opens on its
 * own site.
 */

/** Something to watch, and what to call it while it plays. */
export interface Watching {
  item: Broadcast | Recording;
  /** "Game 2 · English", for the player's own label (shown as two facts, not with the dot). */
  title: string;
  /** The match it belongs to, so that the match's page draws it. */
  matchId?: string;
}

// ---- What is playing, wherever it is drawn ----

/*
 * One thing plays at a time. It is drawn on its match's page (`MatchPlayer`) where that is
 * open, and by the dock (`WatchDock`) everywhere else, so that it keeps going while the viewer
 * browses on. Moving between the two loads it again: an embedded player cannot be carried
 * from one place in the page to another, and none of them says how far it had got.
 */
let playing: Watching | null = null;
/** How many pages of each match are on screen; those draw their match's player. */
const present = new Map<string, number>();
const listeners = new Set<() => void>();
function tell() {
  for (const l of listeners) l();
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Play something, or stop with null: on its match's page where that is open, docked if not. */
/** How far into a video a game starts, in words: "21 min", "1 h 05 min", never a clock time. */
function intoVideo(seconds: number): string {
  const m = Math.max(0, Math.floor(seconds / 60));
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`;
}

export function watch(next: Watching | null) {
  playing = next;
  tell();
}

export function usePlaying(): Watching | null {
  return useSyncExternalStore(
    subscribe,
    () => playing,
    () => null,
  );
}

function onPage(matchId: string, step: 1 | -1) {
  present.set(matchId, Math.max(0, (present.get(matchId) ?? 0) + step));
  tell();
}

/** Whether what plays is drawn by its match's page rather than by the dock. */
function drawnByPage(): boolean {
  return !!playing?.matchId && (present.get(playing.matchId) ?? 0) > 0;
}

/** The viewer's own language, for which broadcast and which recording come first. */
function viewerLanguage(): string {
  return typeof navigator === "undefined" ? "en" : (navigator.language ?? "en");
}

function host(): string {
  return typeof location === "undefined" ? "localhost" : location.hostname;
}

/** The width a player has on a page: the window less the gutters, 16 pixels each side. */
const pageWidth = () => (typeof innerWidth === "number" ? innerWidth - 32 : 0);

/** The language something is spoken in, where it is known and not the viewer's own. */
function foreign(language: string | undefined, prefer: string): string | undefined {
  const lang = languageOf(language);
  return lang && lang !== languageOf(prefer) ? languageName(lang) : undefined;
}

/** Whether this can play in the page at a width, and if so its player's address. */
function playable(item: Broadcast | Recording, width: number): string | undefined {
  const embed = embedOf(item, host());
  if (!embed) return undefined;
  return embed.minWidth && width < embed.minWidth ? undefined : embed.src;
}

/** The width of an element, kept up to date. */
function useWidth<T extends HTMLElement>(): [(el: T | null) => void, number] {
  // The element is state, not a ref: it is measured whenever it appears, which may be long after
  // the component around it does.
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setEl, width];
}

// ---- Platform marks ----

/**
 * The platform as a small mark in the ink of the text around it: its own mark (Kick's as svgl
 * draws it, Lichess's as Simple Icons does), in no colour of the platform's own, so that a list
 * of them reads as one list.
 */
export function PlatformMark({ platform, size = 16 }: { platform: Platform; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": true } as const;
  if (platform === "twitch")
    return (
      <svg {...common} fill="currentColor">
        <path d="M4.3 2 3 5.4v13.8h4.7V22h2.6l2.8-2.8h3.8L22 14.1V2H4.3Zm15.4 11-2.9 2.9h-4.7l-2.5 2.5v-2.5H5.6V3.8h14.1V13Zm-2.9-5.9v5.2h-1.8V7.1h1.8Zm-4.7 0v5.2h-1.8V7.1h1.8Z" />
      </svg>
    );
  if (platform === "youtube")
    return (
      <svg {...common} fill="currentColor">
        <path d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4a2.5 2.5 0 0 0-1.8 1.8C2 8.8 2 12 2 12s0 3.2.4 4.8a2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8c.4-1.6.4-4.8.4-4.8s0-3.2-.4-4.8ZM10 15V9l5.2 3L10 15Z" />
      </svg>
    );
  if (platform === "kick")
    return (
      <svg {...common} viewBox="-16.7 0 300 300" fill="currentColor">
        <path d="M0 0h100v66.7h33.3V33.3h33.4V0h100v100h-33.4v33.3H200v33.4h33.3V200h33.4v100h-100v-33.3h-33.4v-33.4H100V300H0V0Z" />
      </svg>
    );
  if (platform === "lichess")
    return (
      <svg {...common} fill="currentColor">
        <path d="M10.457 6.161a.237.237 0 0 0-.296.165c-.8 2.785 2.819 5.579 5.214 7.428.653.504 1.216.939 1.591 1.292 1.745 1.642 2.564 2.851 2.733 3.178a.24.24 0 0 0 .275.122c.047-.013 4.726-1.3 3.934-4.574a.257.257 0 0 0-.023-.06L18.204 3.407 18.93.295a.24.24 0 0 0-.262-.293c-1.7.201-3.115.435-4.5 1.425-4.844-.323-8.718.9-11.213 3.539C.334 7.737-.246 11.515.085 14.128c.763 5.655 5.191 8.631 9.081 9.532.993.229 1.974.34 2.923.34 3.344 0 6.297-1.381 7.946-3.85a.24.24 0 0 0-.372-.3c-3.411 3.527-9.002 4.134-13.296 1.444-4.485-2.81-6.202-8.41-3.91-12.749C4.741 4.221 8.801 2.362 13.888 3.31c.056.01.115 0 .165-.029l.335-.197c.926-.546 1.961-1.157 2.873-1.279l-.694 1.993a.243.243 0 0 0 .02.202l6.082 10.192c-.193 2.028-1.706 2.506-2.226 2.611-.287-.645-.814-1.364-2.306-2.803-.422-.407-1.21-.941-2.124-1.56-2.364-1.601-5.937-4.02-5.391-5.984a.239.239 0 0 0-.165-.295z" />
      </svg>
    );
  // The others by their first letter, which is how their viewers know them at a glance.
  return (
    <svg {...common}>
      <rect
        x="2.5"
        y="2.5"
        width="19"
        height="19"
        rx="6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
      <text
        x="12"
        y="16.4"
        textAnchor="middle"
        fontSize="12"
        fontWeight="800"
        fill="currentColor"
        fontFamily="inherit"
      >
        {PLATFORM_NAME[platform].slice(0, 1)}
      </text>
    </svg>
  );
}

// ---- The main button ----

/** The broadcast a match is watched on: its main one, in the viewer's language where it has one. */
export const broadcastOf = (match: Match) => mainStream(match, viewerLanguage());

/** Where a broadcast is watched: "Twitch", or its own name where it is no platform's. */
export const platformOf = (stream: Pick<Broadcast, "platform" | "label">) =>
  stream.platform === "other" ? stream.label : PLATFORM_NAME[stream.platform];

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

// ---- The player ----

/**
 * A player in the page, 16 by 9, loaded the moment it is shown. Nothing is laid over it: the
 * platforms ask that their controls stay uncovered, so what closes it sits below.
 */
export function Player({
  watching,
  onClose,
  width,
  docked = false,
  stops = false,
}: {
  watching: Watching;
  onClose: () => void;
  /** In the dock, away from the match's page: the way back to it leads the bar. */
  docked?: boolean;
  /** The match's own button at the top of the page stops it: the bar has no second one. */
  stops?: boolean;
  /** The width it is drawn at, for the platforms that ask for at least one. */
  width: number;
}) {
  const src = playable(watching.item, width);
  if (!src) return null;
  return (
    <figure className="bx-w-player">
      <div className="bx-w-frame">
        <iframe
          src={src}
          title={watching.title}
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
          allowFullScreen
          // YouTube's player needs to be told which site it is on.
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      <figcaption className="bx-w-bar">
        <span className="bx-w-on">
          <PlatformMark platform={watching.item.platform} size={15} />
          {docked && watching.matchId ? <MatchLink id={watching.matchId} /> : null}
          <Meta facts={[fact.lead(watching.title)]} />
        </span>
        <span className="bx-w-acts">
          <a href={watching.item.url} target="_blank" rel="noreferrer" className="bx-w-act">
            {PLATFORM_NAME[watching.item.platform]}
            <ArrowUpRight size={15} aria-hidden />
          </a>
          {stops ? null : (
            <button type="button" className="bx-w-act" onClick={onClose}>
              <X size={15} aria-hidden />
              Close
            </button>
          )}
        </span>
      </figcaption>
    </figure>
  );
}

/** The match a docked player belongs to, by its two names: the way back to its page. */
function MatchLink({ id }: { id: string }) {
  const atlas = useAtlas();
  const name = pageName(atlas, `/match/${id}`);
  if (name === "Back") return null;
  return (
    <Link to="/match/$matchId" params={{ matchId: id }} className="bx-w-match">
      {name}
    </Link>
  );
}

// ---- Every broadcast, every recording ----

/** A row: the platform's mark, two lines, and what tapping does on the right. */
function Row({
  item,
  name,
  line,
  width,
  onWatch,
  current,
}: {
  item: Broadcast | Recording;
  name: ReactNode;
  line?: string;
  width: number;
  onWatch: () => void;
  current: boolean;
}) {
  // No width: nothing is on yet, and the channel's own page is where it will be.
  const inPage = !!width && !!playable(item, width);
  const inside = (
    <>
      <span className="bx-w-mark">
        <PlatformMark platform={item.platform} size={17} />
      </span>
      <span className="bx-w-t">
        <b>{name}</b>
        {line ? (
          <small>
            <Meta facts={[line]} />
          </small>
        ) : null}
      </span>
      {/* What a tap does, in a word: play it here, or open the platform's own site. */}
      <span className="bx-w-go" data-on={current ? "" : undefined}>
        {inPage ? (
          <>
            <Play size={12} data-fill="" aria-hidden />
            {current ? "Playing" : "Play"}
          </>
        ) : (
          <>
            Open
            <ArrowUpRight size={15} aria-hidden />
          </>
        )}
      </span>
    </>
  );
  return inPage ? (
    <button type="button" className="bx-w-row" aria-pressed={current} onClick={onWatch}>
      {inside}
    </button>
  ) : (
    <a className="bx-w-row" href={item.url} target="_blank" rel="noreferrer">
      {inside}
    </a>
  );
}

/** Languages in the order they are offered: the viewer's, English, then the most broadcast. */
function languagesIn(tags: (string | undefined)[], prefer: string): string[] {
  const count = new Map<string, number>();
  for (const tag of tags) {
    const lang = languageOf(tag) ?? "";
    count.set(lang, (count.get(lang) ?? 0) + 1);
  }
  const want = languageOf(prefer);
  const rank = (l: string) => (l === want ? 0 : l === "en" ? 1 : l === "" ? 3 : 2);
  return [...count.keys()].sort((a, b) => rank(a) - rank(b) || count.get(b)! - count.get(a)!);
}

const nameOf = (lang: string | undefined) => (lang ? (languageName(lang) ?? lang) : "Other");
const joined = (...parts: (string | undefined | false)[]) => parts.filter(Boolean).join(" · ");

/** Rows shown before "Show all": the list leads with what matters and does not become a wall. */
const FIRST = 4;

/**
 * Every broadcast of a match while it is to come or under way, grouped by language, the
 * organiser's own first; once it is over, the recordings of its games, in the language the
 * viewer picks, each from where its game begins. A broadcast whose address still shows the
 * match (one YouTube video, a chess game's page) is offered as well. Nothing for a match with
 * none of these.
 *
 * A match kept back from the viewer (`veiled`) shows only its first game's recordings, so that
 * how many games it went to stays unsaid. Recordings are never named by their titles or shown
 * by their pictures, which may give the result away; none are fetched.
 *
 * `wrap` puts it in the page's own block (its small line, its panel), only where there is
 * something to show. What is played appears under the top of the page (`MatchPlayer`).
 */
export function Broadcasts({
  match,
  led = false,
  early = false,
  wrap = (children) => children,
}: {
  match: Match;
  /** The page offers the main one already (`MainWatch`): only the others are listed. */
  led?: boolean;
  /** Nothing is on yet: the channels are where it will be, not something to play. */
  early?: boolean;
  /** `others`: the main broadcast is not among them. */
  wrap?: (children: ReactNode, others: boolean) => ReactNode;
}) {
  const prefer = viewerLanguage();
  const width = early ? 0 : pageWidth();
  const [open, setOpen] = useState(false);
  // Chosen once, the language holds for the recordings of every match.
  const { spoken: picked } = usePrefs();
  const now = usePlaying();
  const watching = now?.matchId === match.id ? now : null;
  const over = match.status === "finished";
  const main = led ? mainOf(match, prefer) : undefined;
  const streams = streamsOf(match).filter((b) => b.url !== main);
  // Over: the recordings of each game, or of the first only where the match is kept back.
  const games: { label: string; vods: Recording[] }[] = match.veiled
    ? match.replay?.length
      ? [{ label: "From the start", vods: match.replay }]
      : []
    : match.games.map((g, i) => ({ label: g.label || `Game ${i + 1}`, vods: g.vods ?? [] }));
  const kept = games.filter((g) => g.vods.length);
  // One recording, the one the page plays already, is not a list.
  const recorded = led && kept.length === 1 ? [] : kept;
  const whole = over
    ? streams.filter((b) => b.replay && !recorded.some((g) => g.vods.some((v) => v.url === b.url)))
    : [];
  const live = over ? [] : streams;
  if (!recorded.length && !whole.length && !live.length) return null;

  // The one playing, tapped again, stops.
  const play = (next: Watching) => watch(watching?.item.url === next.item.url ? null : next);
  let body: ReactNode;
  if (over) {
    const langs = languagesIn(
      recorded.flatMap((g) => g.vods.map((v) => v.language)),
      prefer,
    );
    const lang = picked && langs.includes(picked) ? picked : langs[0];
    body = (
      <>
        {langs.length > 1 ? (
          <div className="bx-w-langs" role="radiogroup" aria-label="Language">
            {langs.map((l) => (
              <button
                key={l}
                type="button"
                role="radio"
                aria-checked={l === lang}
                className="bx-w-lang"
                onClick={() => setPrefs({ spoken: l })}
              >
                {nameOf(l)}
              </button>
            ))}
          </div>
        ) : null}
        {recorded.map((g) => {
          const ordered = vodsOf(g, prefer);
          const vod = ordered.find((v) => (languageOf(v.language) ?? "") === lang) ?? ordered[0]!;
          return (
            <Row
              key={g.label}
              item={vod}
              name={g.label}
              line={joined(
                PLATFORM_NAME[vod.platform],
                vod.startSeconds !== undefined && `starts ${intoVideo(vod.startSeconds)} in`,
              )}
              width={width}
              current={watching?.item.url === vod.url}
              onWatch={() =>
                play({
                  item: vod,
                  title: joined(g.label, vod.language && nameOf(languageOf(vod.language))),
                  matchId: match.id,
                })
              }
            />
          );
        })}
        {whole.map((b) => (
          <Row
            key={b.url}
            item={b}
            name={b.platform === "lichess" ? "The game on Lichess" : "Full broadcast"}
            line={
              b.platform === "lichess"
                ? "Every move, replayed"
                : joined(PLATFORM_NAME[b.platform], b.language && nameOf(languageOf(b.language)))
            }
            width={width}
            current={watching?.item.url === b.url}
            onWatch={() => play({ item: b, title: b.label, matchId: match.id })}
          />
        ))}
      </>
    );
  } else {
    const langs = languagesIn(
      live.map((b) => b.language),
      prefer,
    );
    const rows = langs.flatMap((l) =>
      live
        .filter((b) => (languageOf(b.language) ?? "") === l)
        .map((b, i) => ({ b, l, head: i === 0 && langs.length > 1 })),
    );
    const list = open ? rows : rows.slice(0, FIRST);
    body = (
      <>
        {list.map(({ b, l, head }) => (
          <div key={b.url} className="bx-w-item">
            {head ? <div className="bx-w-group">{nameOf(l || undefined)}</div> : null}
            <Row
              item={b}
              name={b.label}
              line={joined(
                PLATFORM_NAME[b.platform] !== b.label && PLATFORM_NAME[b.platform],
                // One language needs no heading over it: it is said with the channel.
                langs.length === 1 && l && nameOf(l),
                b.main ? "Main broadcast" : b.official && "Official",
              )}
              width={width}
              current={watching?.item.url === b.url}
              onWatch={() => play({ item: b, title: b.label, matchId: match.id })}
            />
          </div>
        ))}
        {rows.length > FIRST ? (
          <ShowAll open={open} onChange={setOpen} count={rows.length} what="broadcasts" />
        ) : null}
      </>
    );
  }

  return wrap(<div className="bx-w">{body}</div>, !over && !!main);
}

/**
 * What plays of a match, on its page: under the page's top card, as wide as the page, wherever
 * it was started from. While the page is open it plays here and not in the dock.
 */
export function MatchPlayer({ match, now: clock }: { match: Match; now: number }) {
  const matchId = match.id;
  const now = usePlaying();
  const prefer = viewerLanguage();
  const watching = now?.matchId === matchId ? now : null;
  const [ref, width] = useWidth<HTMLDivElement>();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    onPage(matchId, 1);
    return () => onPage(matchId, -1);
  }, [matchId]);
  const shown = width ? watching?.item.url : undefined;
  useEffect(() => {
    if (shown) box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [shown]);
  const open = !!watching;
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector('[role="dialog"]'))
        watch(null);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  if (!watching) return null;
  return (
    <div ref={box} className="bx-w-stage">
      <div ref={ref}>
        {width ? (
          <Player
            watching={watching}
            width={width}
            onClose={() => watch(null)}
            stops={offersWatch(match, clock) && watching.item.url === mainOf(match, prefer)}
          />
        ) : null}
      </div>
    </div>
  );
}

// ---- The dock ----

/** The address of what `MainWatch` offers of a match, if it offers anything. */
function mainOf(match: Match, prefer: string): string | undefined {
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
  return match.status !== "scheduled" || Date.parse(match.scheduledAt) - now < 2 * 60 * 60 * 1000;
}

/**
 * A player that keeps going while the viewer browses on, at the foot of the screen, above the
 * tab bar. Mounted once by the frame, outside the pages, so that moving between pages does not
 * reload it. It is as wide as the screen allows: YouTube asks for at least 200 pixels each way,
 * Twitch for 400 by 300, which a phone held upright does not have; what the dock cannot draw
 * stops rather than play on unseen.
 */
export function WatchDock() {
  const now = usePlaying();
  // Whether the match's own page draws it, read again with every change of what is open.
  const elsewhere = useSyncExternalStore(subscribe, drawnByPage, () => false);
  const watching = now && !elsewhere ? now : null;
  const [ref, width] = useWidth<HTMLDivElement>();
  const fits = !!watching && width > 0 && !!playable(watching.item, width);
  return (
    <div ref={ref} className="bx-w-dock" data-on={fits ? "" : undefined}>
      {watching && width > 0 ? (
        fits ? (
          <Player watching={watching} width={width} onClose={() => watch(null)} docked />
        ) : (
          <StopUnplayable />
        )
      ) : null}
    </div>
  );
}

/** Ends what the dock cannot draw (Twitch on a phone held upright). */
function StopUnplayable() {
  useEffect(() => watch(null), []);
  return null;
}
