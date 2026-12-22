import "./pages-you.css";
import "./later.css";
import {
  type Champion,
  type Follow,
  type GameEvent,
  initialsOf,
  monogramOf,
} from "@bearing/domain";
import { flagCode } from "@bearing/domain/lichess";
import { commonsThumb } from "@bearing/domain/wikidata";
import { GAME_MARKS } from "./game-marks";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  ClipboardList,
  Contrast,
  Crosshair,
  Eye,
  Gamepad2,
  LogIn,
  LogOut,
  Megaphone,
  RotateCw,
  Search,
  Settings,
  Star,
  Target,
  Trophy,
  UserRound,
  Zap,
} from "lucide-react";
import {
  type CSSProperties,
  type ComponentProps,
  type ReactNode,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { usePrevious } from "./trail";
import { useAccount } from "../lib/account";
import { revealing } from "../lib/later";
import { usePrefs } from "../lib/prefs";
import { useAtlas, useFollow, useReveal } from "../lib/world";
import { type Dot, type MatchView, type SideView, rocketClock } from "./model";
import { type Times, gameClock } from "./time";

import { CardSky, Moment } from "./sky";
/** The mark: three exposures of one sunrise on one horizon (brand book §4). */
export { Logo, Mark } from "./logo";

/**
 * True once the component has been on screen. Things that arrive after that (a dot, a new
 * score, the next match) animate in; what is there from the start does not.
 */
export function useReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready;
}

/** Decides once, when it first appears, whether to play its entrance. */
function Arrival({
  play,
  enter,
  className,
  children,
  ...rest
}: {
  play: boolean;
  enter: string;
  className?: string;
  children?: ReactNode;
  style?: CSSProperties;
  title?: string;
}) {
  const [on] = useState(play);
  const cls = [className, on ? enter : ""].filter(Boolean).join(" ");
  return (
    <i className={cls || undefined} {...rest}>
      {children}
    </i>
  );
}

/** A number that rises into place when it changes. */
export function Tick({ children }: { children: string }) {
  const ready = useReady();
  return <TickEl key={children} play={ready} text={children} />;
}

function TickEl({ play, text }: { play: boolean; text: string }) {
  const [on] = useState(play);
  return <span className={on ? "bx-tick" : undefined}>{text}</span>;
}

/**
 * What is found out about a mark by looking at it: `dim`, it would be lost on a dark ground;
 * `pale`, on a light one; `flat`, it is one dark shape and nothing else, so that it can be
 * shown in white on the sky. A dark mark that is not flat (a black plate with yellow letters)
 * drawn in white would be a white slab: it keeps its colours and stands on a plate instead.
 */
interface Verdict {
  dim: boolean;
  pale: boolean;
  flat: boolean;
  /**
   * Whether it fills its whole frame, as a photograph or a banner does, where a mark has
   * clear ground around it. Not known where the picture may not be read.
   */
  solid?: boolean;
}

/** The pictures that have arrived during this visit, by address, with what was found out about each mark. */
const arrivedBefore = new Map<string, Verdict | undefined>();

/** Whether a mark would be lost on a dark ground, or on a light one; worked out once each. */
const verdicts = new Map<string, Verdict>();

function judge(img: HTMLImageElement): Verdict {
  const known = verdicts.get(img.src);
  if (known) return known;
  let verdict: Verdict = { dim: false, pale: false, flat: false };
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 24;
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    if (pen) {
      pen.drawImage(img, 0, 0, 24, 24);
      const { data } = pen.getImageData(0, 0, 24, 24);
      let seen = 0;
      let dark = 0;
      let light = 0;
      let opaque = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]! >= 250) opaque++;
        if (data[i + 3]! < 96) continue;
        seen++;
        const lum = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
        if (lum < 64) dark++;
        else if (lum > 204) light++;
      }
      // A mark that is half dark is already lost on a dark ground: what is left of it is a
      // fragment. A pale one has to be nearly all pale to be lost on a light ground.
      verdict = {
        dim: seen > 0 && dark / seen > 0.48,
        pale: seen > 0 && light / seen > 0.62,
        // Nearly nothing but the dark: a shape in one ink, with at most a soft edge.
        flat: seen > 0 && dark / seen > 0.88,
        solid: opaque / (data.length / 4) > 0.97,
      };
    }
  } catch {
    // A picture that may not be read is taken to be fine as it is.
  }
  verdicts.set(img.src, verdict);
  return verdict;
}

/** Whether something is drawn on the sky, which is dark in both themes: its marks follow. */
export const OnSky = createContext(false);

/**
 * A page's top card, with the sky in it (`CardSky` goes inside). What stands on it knows that
 * it stands on a dark ground, whatever the theme.
 */
export function TopCard(props: ComponentProps<"section">) {
  return (
    <OnSky value={true}>
      <section {...props} />
    </OnSky>
  );
}

const darkScheme =
  typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : undefined;

/** Whether what is drawn here stands on a dark ground: on the sky, or anywhere in the dark theme. */
function useDarkGround(): boolean {
  const onSky = useContext(OnSky);
  const { theme } = usePrefs();
  const device = useSyncExternalStore(
    (told) => {
      darkScheme?.addEventListener("change", told);
      return () => darkScheme?.removeEventListener("change", told);
    },
    () => darkScheme?.matches ?? false,
    () => false,
  );
  return onSky || theme === "dark" || (theme === "system" && device);
}

/**
 * A team or player. A team's mark stands on its own, with nothing behind it; only a mark that
 * would be lost on the ground it is shown on (a black one on black) keeps a plain plate. A
 * player's picture fills a disc. Where there is no picture, or it does not arrive, the disc is
 * their colour with a short name.
 */
export function Disc({
  side,
  size = 44,
  plain,
}: {
  side: SideView;
  size?: number;
  /** What a disc without a picture shows instead, on a plain plate (an event's cup). */
  plain?: ReactNode;
}) {
  // Many teams have a second mark made for dark grounds. The sky is one in both themes, and so
  // is every page in the dark theme. If that mark does not arrive, the usual one is shown.
  const dark = useDarkGround();
  const [missing, setMissing] = useState(false);
  const image = dark && side.imageDark && !missing ? side.imageDark : side.image;
  return (
    <DiscOf
      key={image}
      side={side}
      size={size}
      // A Commons thumbnail kept at a width Wikimedia no longer serves is asked for at one it does.
      image={image && commonsThumb(image)}
      plain={plain}
      onFailed={image !== side.image ? () => setMissing(true) : undefined}
    />
  );
}

function DiscOf({
  side,
  size,
  image,
  plain,
  onFailed,
}: {
  side: SideView;
  size: number;
  image: string | undefined;
  plain?: ReactNode;
  /** There is another picture to try if this one does not arrive. */
  onFailed?: () => void;
}) {
  // A picture that has been shown before in this visit is simply there: only one that is new
  // fades in.
  const first = image && size <= 64 ? small(image) : image;
  const known = !!first && arrivedBefore.has(first);
  const [state, setState] = useState<"wait" | "shown" | "failed">(known ? "shown" : "wait");
  const [verdict, setVerdict] = useState(() => (first ? arrivedBefore.get(first) : undefined));
  // A small disc asks for the small picture; if there is none, for the picture itself.
  const [whole, setWhole] = useState(false);
  // A mark is asked for in a way that lets it be looked at (`judge`); a host that does not allow
  // that (Lichess's) is asked again plainly, and the mark shown as it is.
  const [open, setOpen] = useState(false);
  const wanted = image && !whole && size <= 64 ? small(image) : image;
  const picture = image && state !== "failed" ? wanted : undefined;
  const arrived = (img: HTMLImageElement) => {
    const found = side.person ? undefined : judge(img);
    // A banner (Lichess gives events one) is no mark: at this size it is a sliver. Where the
    // disc has something plain to show instead, it shows that. A wide mark on clear ground
    // (PGL's, the LEC's, most event wordmarks) is a mark all the same, and is shown whole.
    if (plain && img.naturalWidth > img.naturalHeight * 1.6 && found?.solid !== false) {
      setState("failed");
      return;
    }
    setVerdict(found);
    if (wanted) arrivedBefore.set(wanted, found);
    setState("shown");
  };
  // A player's own colour rings their face. Without a face, their monogram is drawn instead:
  // their initials, in white, on a soft gradient of their colour.
  const ring = side.person && side.own && picture ? side.own : undefined;
  const mono = side.person && side.mono && !(plain && !picture) ? monogramOf(side.mono) : undefined;
  const initials = mono && !picture && size >= 18 ? initialsOf(side.full ?? side.name) : "";
  // One letter is that of the name shown: "F" for Firouzja, whose first name is Alireza.
  const letters = initials && size < 24 ? initialsOf(side.name).slice(0, 1) : initials;
  // A person without a colour of their own (a side of a match, drawn in its piece's colour) is
  // lettered by the same rule, so that one player is not "WE" here and "WY" there.
  const own = side.person && !picture ? initialsOf(side.full ?? side.name) : "";
  return (
    <span
      className={plain && !picture ? "bx-disc bx-disc-plain" : "bx-disc"}
      data-long={side.short.length > 3 ? "" : undefined}
      data-pic={picture ? (side.person ? "person" : "mark") : undefined}
      data-shown={picture && state === "shown" ? "" : undefined}
      data-dim={verdict?.dim ? "" : undefined}
      data-pale={verdict?.pale ? "" : undefined}
      data-flat={verdict?.flat ? "" : undefined}
      data-own={ring ? "" : undefined}
      data-none={!side.id && !image && !plain && !mono ? "" : undefined}
      data-mono={mono && !picture ? "" : undefined}
      style={
        {
          "--s": `${size}px`,
          "--own": ring,
          // The plain plate brings its own ground.
          background:
            plain && !picture
              ? undefined
              : mono
                ? `linear-gradient(180deg, ${mono.top}, ${mono.bottom})`
                : side.color,
          color: plain && !picture ? undefined : mono ? "#fff" : side.ink,
        } as CSSProperties
      }
      aria-hidden
    >
      {plain && !picture ? plain : null}
      {letters ? (
        <span data-initials={letters.length}>{letters}</span>
      ) : mono ? null : (
        <>
          {size >= 30 && !picture && side.short ? <span>{own || side.short}</span> : null}
          {/* A small disc of a person without a picture is not left blank: their first letter.
              Of no one yet (a side still to be decided) a question mark: an empty ring looked
              like a mark that had not arrived. */}
          {size < 30 && size >= 18 && !picture && side.name && side.id ? (
            <span data-letter="">{(own ? initialsOf(side.name) : side.name).slice(0, 1)}</span>
          ) : null}
          {size >= 18 && !image && !side.id && !side.short ? <span data-letter="">?</span> : null}
        </>
      )}
      {picture ? (
        <img
          key={open ? "open" : "read"}
          src={picture}
          alt=""
          decoding="async"
          // Marks are looked at, to see whether they read on the ground; that needs the
          // picture's host to allow it, which it does.
          crossOrigin={side.person || open ? undefined : "anonymous"}
          // A picture already in the cache is there before React listens for it.
          ref={(img) => {
            if (img?.complete && img.naturalWidth > 0 && state === "wait") arrived(img);
          }}
          onLoad={(event) => arrived(event.currentTarget)}
          onError={() => {
            if (wanted !== image) setWhole(true);
            else if (!side.person && !open) setOpen(true);
            else if (onFailed) onFailed();
            else setState("failed");
          }}
        />
      ) : null}
    </span>
  );
}

/**
 * The address of a picture's small version, where its host keeps one. PandaScore files a
 * `thumb_` copy beside every picture, a quarter of the weight or less; a disc of thirty
 * pixels has no use for a photograph of two hundred kilobytes.
 */
function small(image: string): string {
  if (!image.startsWith("https://cdn-api.pandascore.co/")) return image;
  const cut = image.lastIndexOf("/") + 1;
  return image.slice(cut).startsWith("thumb_")
    ? image
    : `${image.slice(0, cut)}thumb_${image.slice(cut)}`;
}

/**
 * The five positions of League of Legends, as the game itself draws them: the part of the map
 * a position plays on in full, the rest of it faint.
 */
const POSITIONS: Record<string, { full: string; faint?: string }> = {
  top: {
    full: "M4 4L4.003 28.045L9 23L9 9L23 9L28.045 4.003z",
    faint: "M21,14H14v7h7V14Zm5-3V26L11.014,26l-4,4H30V7.016Z",
  },
  jungle: {
    full: "M25,3c-2.128,3.3-5.147,6.851-6.966,11.469A42.373,42.373,0,0,1,20,20a27.7,27.7,0,0,1,1-3C21,12.023,22.856,8.277,25,3ZM13,20c-1.488-4.487-4.76-6.966-9-9,3.868,3.136,4.422,7.52,5,12l3.743,3.312C14.215,27.917,16.527,30.451,17,31c4.555-9.445-3.366-20.8-8-28C11.67,9.573,13.717,13.342,13,20Zm8,5a15.271,15.271,0,0,1,0,2l4-4c0.578-4.48,1.132-8.864,5-12C24.712,13.537,22.134,18.854,21,25Z",
  },
  mid: {
    full: "M25 4L4 25L4 30L9 30L30 9L30 4z",
    faint: "M30,12.968l-4.008,4L26,26H17l-4,4H30ZM16.979,8L21,4H4V20.977L8,17,8,8h8.981Z",
  },
  bot: {
    full: "M29.997 5.955L25 11L25 25L11 25L5.955 29.997L30 30z",
    faint: "M13,20h7V13H13v7ZM4,4V26.984l3.955-4L8,8,22.986,8l4-4H4Z",
  },
  support: {
    full: "M26,13c3.535,0,8-4,8-4H23l-3,3,2,7,5-2-3-4h2ZM22,5L20.827,3H13.062L12,5l5,6Zm-5,9-1-1L13,28l4,3,4-3L18,13ZM11,9H0s4.465,4,8,4h2L7,17l5,2,2-7Z",
  },
};

let byName: Map<string, string> | undefined;

/**
 * The code a country's flag is filed under, from its two letters, a chess federation's three
 * ("ENG" has England's flag, "FID", FIDE's own, none) or its English name.
 */
function countryCode(country: string): string | undefined {
  if (/^[A-Za-z]{2,3}$/.test(country.trim())) return flagCode(country);
  if (!byName) {
    byName = new Map();
    try {
      const names = new Intl.DisplayNames(["en"], { type: "region" });
      const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
      for (const x of letters)
        for (const y of letters) {
          const name = names.of(x + y);
          if (name && name !== x + y) byName.set(name.toLowerCase(), (x + y).toLowerCase());
        }
    } catch {
      // Without the list of names, only codes are known.
    }
  }
  return byName.get(country.toLowerCase());
}

/**
 * A country's flag, small, before its name. Nothing where it is not a country; with `keep`, an
 * empty place of the same size, so that names in a column still line up.
 */
export function Flag({ country, keep }: { country: string | undefined; keep?: boolean }) {
  const code = country ? countryCode(country) : undefined;
  if (!code) return keep ? <span className="bx-flag" data-none="" /> : null;
  return (
    <img
      className="bx-flag"
      src={`https://flagcdn.com/${code}.svg`}
      alt=""
      loading="lazy"
      decoding="async"
      // A code the flags do not have is no flag: never the browser's empty frame in its place.
      onError={(e) => {
        e.currentTarget.style.visibility = "hidden";
      }}
    />
  );
}

/**
 * An event's own mark, where there is one. It is drawn the way a team's is: whole, on nothing,
 * and on a plain plate only where it would be lost on the ground.
 */
export function EventMark({
  image,
  size = 22,
  game,
}: {
  image: string | undefined;
  size?: number;
  /** The event's game: its sign stands in where the picture turns out to be no mark. */
  game?: string;
}) {
  if (!image) return null;
  return (
    <Disc
      size={size}
      plain={
        game ? (
          <GameIcon game={game} size={Math.round(size * 0.5)} />
        ) : (
          <Trophy size={Math.round(size * 0.45)} strokeWidth={2.2} />
        )
      }
      side={{
        id: null,
        name: "",
        label: "",
        short: "",
        color: "transparent",
        ink: "var(--ink)",
        plural: true,
        image,
        person: false,
      }}
    />
  );
}

/**
 * A game's mark (`game-marks.ts`), in the ink of where it stands. A mark much wider than it is
 * tall (Trackmania's) takes more width than the others and less height, as a wide team mark
 * does. A game with no mark here has a controller.
 */
export function GameIcon({ game, size = 16 }: { game: string; size?: number }) {
  const mark = GAME_MARKS[game];
  if (!mark) return <Gamepad2 className="bx-game" size={size} strokeWidth={2.2} aria-hidden />;
  const [, , w = 1, h = 1] = mark.box.split(" ").map(Number);
  const wide = w / h > 2;
  const width = wide ? Math.round(size * 1.7) : size;
  return (
    <svg
      className="bx-game"
      viewBox={mark.box}
      width={width}
      height={wide ? Math.round((width * h) / w) : size}
      fill="currentColor"
      fillRule={mark.evenodd ? "evenodd" : undefined}
      aria-hidden
    >
      {mark.paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
      {mark.dot ? <circle cx={mark.dot[0]} cy={mark.dot[1]} r={mark.dot[2]} /> : null}
    </svg>
  );
}

/**
 * An event's face in a list: its own mark where it has one, else its game's sign on a plain
 * disc, so that rows line up and a list of events tells its games apart at a glance.
 */
export function EventFace({
  image,
  game,
  size = 30,
}: {
  image: string | undefined;
  game: string;
  size?: number;
}) {
  return image ? (
    <EventMark image={image} size={size} game={game} />
  ) : (
    <span
      className="bx-disc bx-disc-plain"
      style={{ "--s": `${size}px` } as CSSProperties}
      aria-hidden
    >
      <GameIcon game={game} size={Math.round(size * 0.52)} />
    </span>
  );
}

/** The position a role names, if it is one of League's five. */
export function positionOf(role: string | undefined): string | undefined {
  const key = (role ?? "").toLowerCase();
  if (key === "top") return "top";
  if (key.startsWith("jun")) return "jungle";
  if (key === "mid" || key === "middle") return "mid";
  if (key === "bot" || key === "adc" || key === "bottom") return "bot";
  if (key.startsWith("sup")) return "support";
  return undefined;
}

/** What a player does in the team: the word, then its sign. */
export function Role({ role, bare }: { role: string | undefined; bare?: boolean }) {
  if (!role) return <span />;
  const key = role.toLowerCase();
  const position = positionOf(role);
  const Icon = position
    ? undefined
    : key.includes("awp")
      ? Crosshair
      : key.includes("leader") || key === "igl"
        ? Megaphone
        : key.includes("entry")
          ? Zap
          : key.includes("lurk")
            ? Eye
            : key.includes("coach")
              ? ClipboardList
              : key.includes("rifl")
                ? Target
                : undefined;
  const sign = position ? POSITIONS[position] : undefined;
  return (
    <span className="bx-role" title={bare ? role : undefined}>
      {bare ? null : role}
      {sign ? (
        <svg width="15" height="15" viewBox="0 0 34 34" aria-hidden>
          {sign.faint ? <path d={sign.faint} fill="currentColor" opacity="0.3" /> : null}
          <path d={sign.full} fill="currentColor" fillRule="evenodd" />
        </svg>
      ) : Icon ? (
        <Icon size={13} strokeWidth={2.2} aria-hidden />
      ) : null}
    </span>
  );
}

/**
 * Where a champion's or a hero's picture is: League's on Riot's Data Dragon, by the game's
 * version; Dota 2's on Valve's own servers, where the game's client takes them from. Kiming
 * keeps only the name each is filed under, never the picture.
 */
export function championArt(
  champion: Champion,
  patch: string | undefined,
  game?: string,
): string | undefined {
  if (!champion.key) return undefined;
  if (game === "dota2")
    return `https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/${champion.key}.png`;
  return patch
    ? `https://ddragon.leagueoflegends.com/cdn/${patch}/img/champion/${champion.key}.png`
    : undefined;
}

/**
 * A champion (or a Dota 2 hero) as its own picture, from the game's public files; its first
 * letters where there is no picture or it does not arrive.
 */
export function Champ({
  champion,
  patch,
  game,
  size = 28,
  out,
}: {
  champion: Champion;
  patch: string | undefined;
  /** The game, where it is not League: its pictures are filed elsewhere. */
  game?: string;
  size?: number;
  /** Denied to the other side rather than played. */
  out?: boolean;
}) {
  const [state, setState] = useState<"wait" | "shown" | "failed">("wait");
  const art = championArt(champion, patch, game);
  const picture = art && state !== "failed";
  return (
    <span
      className="bx-champ"
      data-out={out ? "" : undefined}
      data-shown={state === "shown" ? "" : undefined}
      style={{ "--s": `${size}px` } as CSSProperties}
      title={champion.name}
    >
      {picture ? (
        <img
          src={art}
          alt={champion.name}
          loading="lazy"
          decoding="async"
          ref={(img) => {
            if (img?.complete && img.naturalWidth > 0 && state === "wait") setState("shown");
          }}
          onLoad={() => setState("shown")}
          onError={() => setState("failed")}
        />
      ) : (
        <span>{champion.name.slice(0, 2)}</span>
      )}
    </span>
  );
}

/**
 * A menu that closes when the viewer points anywhere outside `inside`, or presses Escape.
 * `inside` holds what belongs to the menu: the button that opens it and the menu itself.
 */
export function useDismiss(
  open: boolean,
  close: () => void,
  inside: { current: HTMLElement | null }[],
) {
  // The latest of both, without starting over on every render.
  const latest = useRef({ close, inside });
  latest.current = { close, inside };
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      const within = latest.current.inside.some((r) => r.current?.contains(event.target as Node));
      if (!within) latest.current.close();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // A menu that closes takes the focus in it along: it goes back to what opened the menu.
        for (const r of latest.current.inside)
          if (r.current?.contains(document.activeElement))
            r.current.querySelector<HTMLElement>("[aria-expanded='true']")?.focus();
        latest.current.close();
      }
      // A menu is moved through with the arrow keys.
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      for (const r of latest.current.inside) {
        const at = r.current;
        const menu = at?.matches('[role="menu"]') ? at : at?.querySelector('[role="menu"]');
        const items = [...(menu?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
        if (!items.length) continue;
        event.preventDefault();
        const on = items.indexOf(document.activeElement as HTMLElement);
        const step = event.key === "ArrowDown" ? 1 : -1;
        const next = on < 0 && step < 0 ? items.length - 1 : on + step;
        items[(next + items.length) % items.length]?.focus();
      }
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
}

/**
 * The way to the viewer's own corner: their picture or initial when signed in, a figure when
 * not, and a plain gear where there are no accounts at all.
 */
/** The choice of hidden scores, in a word. */
const HIDE_SAYS = { off: "Off", followed: "Following", all: "All" } as const;

export function AccountLink({ className }: { className?: string }) {
  const account = useAccount();
  const { scores } = usePrefs();
  // Where to come back to after signing in.
  const here = useRouterState({ select: (s) => s.location.href });
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useDismiss(open, () => setOpen(false), [box]);
  const button = className ? `bx-iconbtn ${className}` : "bx-iconbtn";
  // Without accounts there is nobody to be: the way leads straight to the settings.
  if (account.state === "none") {
    return (
      <Link
        to="/settings"
        className={className ? `bx-find ${className}` : "bx-find"}
        aria-label="Settings"
        activeProps={{ "aria-current": "page" }}
      >
        <Settings size={18} aria-hidden />
        <span>Settings</span>
      </Link>
    );
  }
  const signedIn = account.state === "in";
  const face = signedIn ? (
    account.image ? (
      <img src={account.image} alt="" />
    ) : (
      <span aria-hidden>{(account.name ?? account.email ?? "?").slice(0, 1).toUpperCase()}</span>
    )
  ) : null;
  const then = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  return (
    <span className="bx-account" ref={box}>
      <button
        type="button"
        className={button}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={signedIn ? "Your account" : "Account"}
        data-account={signedIn ? "" : undefined}
        onClick={() => setOpen(!open)}
      >
        {face ?? <UserRound size={18} />}
      </button>
      {open ? (
        <div className="bx-menu" role="menu">
          <div className="bx-menu-who">
            <span className="bx-menu-face" data-out={signedIn ? undefined : ""}>
              {face ?? <UserRound size={18} aria-hidden />}
            </span>
            <span style={{ minWidth: 0 }}>
              <b>{signedIn ? (account.name ?? "Signed in") : "Not signed in"}</b>
              <span className="bx-sub">
                {signedIn ? account.email : "What you follow is kept on this device."}
              </span>
            </span>
          </div>
          {signedIn ? (
            <button type="button" role="menuitem" onClick={then(account.manage)}>
              <UserRound size={16} aria-hidden />
              Manage account
            </button>
          ) : (
            <Link
              to="/sign-in"
              search={{ from: here }}
              role="menuitem"
              onClick={() => setOpen(false)}
            >
              <LogIn size={16} aria-hidden />
              Sign in or create an account
            </Link>
          )}
          <Link to="/settings" hash="scores" role="menuitem" onClick={() => setOpen(false)}>
            <Contrast size={16} aria-hidden />
            Hide scores
            <span className="bx-menu-val">{HIDE_SAYS[scores]}</span>
          </Link>
          <Link to="/settings" role="menuitem" onClick={() => setOpen(false)}>
            <Settings size={16} aria-hidden />
            Settings
          </Link>
          {signedIn ? (
            <button type="button" role="menuitem" onClick={then(account.signOut)}>
              <LogOut size={16} aria-hidden />
              Sign out
            </button>
          ) : null}
        </div>
      ) : null}
    </span>
  );
}

/** Live, without a colour: a dot that sends out a ring. */
export function Ping() {
  return <i className="bx-ping" aria-hidden />;
}

/**
 * One fact in a `Meta` line, and how it stands: `tag` is a short mark in a small chip (a
 * game's "LoL", "Bo3"), `lead` the fact that names the thing (an event), `live` what is
 * happening now, `num` a figure that lines up with the ones above and below it.
 */
export type Fact = { k?: "tag" | "lead" | "live" | "num"; v: ReactNode; title?: string };
export type FactIn = Fact | ReactNode;

/** Builders for the facts that stand out: `fact.tag("LoL")`, `fact.lead(event)`, `fact.bo(3)`. */
export const fact = {
  tag: (v: ReactNode): Fact | undefined => (v ? { k: "tag", v } : undefined),
  lead: (v: ReactNode): Fact | undefined => (v ? { k: "lead", v } : undefined),
  live: (v: ReactNode): Fact | undefined => (v ? { k: "live", v } : undefined),
  num: (v: ReactNode): Fact | undefined => (v || v === 0 ? { k: "num", v } : undefined),
  /**
   * A series' length as a small chip: "Bo3", with the words for it on hover. A chess match is
   * not won by a majority of games but by points over all of them: "14 games".
   */
  bo: (n: number, game?: string): Fact | undefined =>
    n < 2
      ? undefined
      : game === "chess"
        ? { v: `${n} games` }
        : { k: "tag", v: `Bo${n}`, title: `Best of ${WORD[n] ?? n}` },
};
const WORD: Record<number, string> = { 3: "three", 5: "five", 7: "seven" };

const isFact = (x: FactIn): x is Fact =>
  typeof x === "object" && x !== null && !isValidElement(x) && "v" in x;

/**
 * Words that arrive already joined ("Live · game 2 · 12:34", "Round 5 | Board 3", made by the
 * model or written so by a source) come apart into their facts, so that no line is ever a row
 * of words with dots between them.
 */
export function factsOf(said: string | undefined): string[] {
  return (said ?? "")
    .split(/\s+[·|]\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * A line of facts about one thing: each its own word group, set apart by space and weight, the
 * game as a small chip, the name a step brighter than what follows. It is the one way the app
 * says several small things side by side. On one line (the default) the longest facts give way
 * first; `wrap` lets it break between facts, never inside one, for a hero or a card.
 */
export function Meta({
  facts,
  wrap,
  className,
}: {
  facts: FactIn[];
  wrap?: boolean;
  className?: string;
}) {
  const shown: Fact[] = [];
  for (const f of facts) {
    if (f === undefined || f === null || f === false || f === "") continue;
    if (isFact(f)) {
      if (f.v === undefined || f.v === null || f.v === false || f.v === "") continue;
      // Joined words come apart; the first part keeps the standing ("Round 5" leads,
      // "Board 3" follows). A tag stays whole.
      if (typeof f.v === "string" && f.k !== "tag")
        factsOf(f.v).forEach((v, i) => shown.push(i ? { v } : { ...f, v }));
      else shown.push(f);
    } else if (typeof f === "string") for (const v of factsOf(f)) shown.push({ v });
    else shown.push({ v: f });
  }
  if (!shown.length) return null;
  return (
    <span
      className={className ? `bx-meta ${className}` : "bx-meta"}
      data-wrap={wrap ? "" : undefined}
    >
      {shown.map((f, i) => (
        <span
          key={i}
          data-k={f.k}
          // A few words ("Tue 24 Nov", "Stage 2") stay whole; a long name beside them gives way.
          data-short={typeof f.v === "string" && f.v.length <= 18 ? "" : undefined}
          title={f.title}
        >
          {f.v}
        </span>
      ))}
    </span>
  );
}

/** Two flat halves: a game that both sides share. */
function split(sides: SideView[]): string {
  const [a, b] = sides;
  if (!a || !b) return a?.color ?? "var(--sunk)";
  return `linear-gradient(90deg, ${a.color} 50%, ${b.color} 50%)`;
}

function dotStyle(dot: Dot, sides: SideView[]): CSSProperties | undefined {
  if (dot.k === "won") return { background: sides[dot.side]?.color };
  if (dot.k === "shared") return { background: split(sides.slice(0, 2)) };
  return undefined;
}

/** One thing won, in the colour of whoever won it, in the order it happened. Flat, on a line. */
export function Dots({
  dots,
  sides,
  size = 13,
  gap,
  center = false,
  fix = false,
  wrap = false,
  children,
}: {
  dots: Dot[];
  sides: SideView[];
  size?: number;
  gap?: number;
  center?: boolean;
  fix?: boolean;
  wrap?: boolean;
  children?: ReactNode;
}) {
  const ready = useReady();
  const cls = ["bx-dots", center && "bx-center", fix && "bx-fix", wrap && "bx-wrap"]
    .filter(Boolean)
    .join(" ");
  return (
    <span
      className={cls}
      style={
        {
          "--ds": `${size}px`,
          ...(gap === undefined ? {} : { "--dg": `${gap}px` }),
        } as CSSProperties
      }
    >
      {dots.map((dot, i) => (
        <Arrival
          key={`${i}${dot.k}`}
          play={ready && (dot.k === "won" || dot.k === "shared")}
          enter="bx-land"
          className={`bx-dot-${dot.k}`}
          style={dotStyle(dot, sides)}
          title={"label" in dot ? dot.label : undefined}
        />
      ))}
      {children}
    </span>
  );
}

/**
 * A hidden score, where the score would be: the shape of one, blurred. Given the match (`id`),
 * at the sizes that have room, a tap reveals that match's score and those of the matches that led
 * to it (`useReveal`); the small one
 * in a bracket or a table opens the match like the rest of its cell, and its page reveals it.
 * Nothing of the real score is drawn: the match the screens read has none (`lib/later.ts`).
 */
export function Later({ size = "m", id }: { size?: "s" | "m" | "l"; id?: string }) {
  if (id && size !== "s") return <Reveal id={id} size={size} />;
  return (
    <span className="bx-later" data-size={size} role="img" aria-label="Score hidden">
      <span className="bx-later-blur" aria-hidden>
        0–0
      </span>
    </span>
  );
}

function Reveal({ id, size }: { id: string; size: "m" | "l" }) {
  const reveal = useReveal();
  const show = (event: { preventDefault: () => void; stopPropagation: () => void }) => {
    // Often inside a row that opens the match: the tap is this score's, and goes no further.
    event.preventDefault();
    event.stopPropagation();
    reveal(id);
  };
  return (
    // Not a <button>: it may stand inside a link, where a button may not.
    <span
      className="bx-later"
      data-size={size}
      data-tap=""
      role="button"
      tabIndex={0}
      aria-label="Score hidden: show it"
      onClick={show}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") show(event);
      }}
    >
      <span className="bx-later-blur" aria-hidden>
        0–0
      </span>
      <small aria-hidden>Show</small>
    </span>
  );
}

/** For a score just shown again: it arrives, instead of being there. */
export function revealed(id: string): { "data-reveal"?: "" } {
  return revealing(id) ? { "data-reveal": "" } : {};
}

/** The score to lead with: two numbers and a dash, or the start time, or a few words. */
export function Score({ view, times }: { view: MatchView; times: Times }) {
  // A match still to begin leads with its time; one that has begun, with how it stands.
  if (view.match.status === "scheduled" && !view.resumes)
    return <>{times.clock(view.match.scheduledAt)}</>;
  if (view.veiled) return <Later size="l" id={view.match.id} />;
  const [a, b] = view.headline;
  if (b === undefined) return <Tick>{a ?? ""}</Tick>;
  return (
    <>
      <Tick>{a ?? ""}</Tick>
      <i className="bx-dash" />
      <Tick>{b}</Tick>
    </>
  );
}

const SIZE: Record<GameEvent["kind"], number> = { goal: 12, tower: 8, dragon: 12, baron: 13 };

/**
 * Things that happened, on the game's clock. With `two`, one side sits above the line and the
 * other below, and what it was is told by its shape: a tower is square, a baron stands on edge.
 */
export function Clockline({
  events,
  sides,
  span,
  at,
  live,
  two = false,
  down = false,
  labels,
}: {
  events: GameEvent[];
  sides: SideView[];
  /** Seconds the whole line stands for. */
  span: number;
  /** Seconds played. */
  at: number;
  live: boolean;
  two?: boolean;
  /** Its clock counts down, as Rocket League's does. */
  down?: boolean;
  labels?: { at: number; text: string; end?: boolean }[];
}) {
  const ready = useReady();
  const pct = (seconds: number) =>
    `${(Math.max(0, Math.min(1, seconds / span)) * 100).toFixed(1)}%`;
  const cls = ["bx-tl", two && "bx-tl-two", labels && "bx-tl-labelled"].filter(Boolean).join(" ");
  return (
    <div className={cls}>
      <i className="bx-tl-el" style={{ width: pct(at) }} />
      {events.map((e, i) => (
        <Arrival
          key={i}
          play={ready}
          enter="bx-land"
          data-k={e.kind}
          className={`bx-tl-d${two ? (e.side === 0 ? " bx-tl-up" : " bx-tl-dn") : ""}`}
          style={
            {
              left: pct(e.at),
              "--z": `${SIZE[e.kind]}px`,
              background: sides[e.side]?.color,
            } as CSSProperties
          }
          title={`${sides[e.side]?.name ?? ""}, ${e.kind}, ${down ? rocketClock({ clock: e.at }) : gameClock(e.at)}`}
        />
      ))}
      {live ? <i className="bx-tl-d bx-tl-now" style={{ left: pct(at) }} /> : null}
      {labels?.map((l) => (
        <span key={l.text} style={{ left: pct(l.at) }} data-end={l.end ? "" : undefined}>
          {l.text}
        </span>
      ))}
    </div>
  );
}

/** Follow or stop following, in one tap. */
export function FollowStar({
  follow,
  name,
  said = false,
}: {
  follow: Follow;
  name: string;
  /** With its word beside it: where letting go is what the viewer comes for. */
  said?: boolean;
}) {
  const atlas = useAtlas();
  const [direct, toggle] = useFollow(follow);
  const [taps, setTaps] = useState(0);
  // Followed through something wider, such as the organisation: shown as followed, changed there.
  const inherited = !direct && follow.kind === "team" && atlas.followsOrgOf(follow.id);
  const on = direct || inherited;
  return (
    <button
      type="button"
      className="bx-star"
      data-said={said ? "" : undefined}
      aria-pressed={on}
      aria-label={
        inherited
          ? `${name} is followed through its organisation`
          : on
            ? `Stop following ${name}`
            : `Follow ${name}`
      }
      title={inherited ? "Followed through its organisation" : on ? "Following" : "Follow"}
      disabled={inherited}
      data-pop={taps ? "" : undefined}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle();
        setTaps((n) => n + 1);
      }}
    >
      <Star key={taps} size={17} />
      {said ? <span aria-hidden>{on ? "Following" : "Follow"}</span> : null}
    </button>
  );
}

/** A choice between a few things: a capsule with a marker that slides, like the navigation. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  return (
    <div
      className="bx-seg"
      role="group"
      aria-label={label}
      style={{ "--n": options.length } as CSSProperties}
    >
      <i style={{ transform: `translateX(${index * 100}%)` }} />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A few rows of a list that is on its way. */
function WaitingRows({ count }: { count: number }) {
  return Array.from({ length: count }, (_, i) => [58, 44, 66, 50][i % 4]!).map((w, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to go by
    <div key={i} className="bx-wt-row">
      <i />
      <span>
        <i style={{ width: `${w}%` }} />
        <i style={{ width: `${w - 22}%` }} />
      </span>
    </div>
  ));
}

/**
 * While a page loads: its own shape, so that nothing jumps when it arrives. The top card
 * already holds the sky; the rest breathes slowly. `live` is the Live page (a card, the other
 * matches, two lists); every other page is a card over a wide and a narrow column. `inner` is a
 * page further in, which has a way back above its card.
 */
/** How high each page's top card is, with room and on a phone, so that nothing under it moves. */
const CARD: Record<string, [wide: number, phone: number]> = {
  live: [232, 221],
  schedule: [204, 245],
  rankings: [146, 194],
  ranking: [146, 194],
  following: [126, 122],
  match: [232, 218],
  team: [274, 558],
  player: [315, 517],
  tournament: [338, 500],
  org: [210, 334],
  season: [258, 221],
  organizer: [156, 238],
  compare: [185, 160],
  settings: [169, 228],
  privacy: [187, 215],
  imprint: [165, 170],
  eras: [126, 154],
};

export function Waiting({
  title,
  shape = "page",
  inner = false,
  greets = false,
  at,
}: {
  /** The first visit's welcome stands over the card, in place of the row of games. */
  greets?: boolean;
  title?: string;
  shape?: "live" | "page";
  inner?: boolean;
  /** Which page it is ("schedule", "team"…): its top card has that page's height. */
  at?: string;
}) {
  // The way back stands over a page come to from another one; opened first, only the eras of a
  // game have one, to its ranking.
  const back = usePrevious();
  const [wide, phone] = CARD[at ?? ""] ?? [190, 232];
  if (at === "watch")
    return (
      <div className="bx-wt" role="status" data-at={at}>
        <span className="bx-only">Loading Multi-view</span>
        <div className="bx-wt-rest" aria-hidden>
          <i className="bx-wt-h" />
          <div className="bx-wt-cards">
            {Array.from({ length: 8 }, (_, i) => (
              <i key={i} />
            ))}
          </div>
        </div>
      </div>
    );
  return (
    <div
      className="bx-wt"
      role="status"
      data-shape={shape}
      data-at={at}
      style={{ "--card": `${wide}px`, "--card-phone": `${phone}px` } as CSSProperties}
    >
      <span className="bx-only">{title ? `Loading ${title}` : "Loading"}</span>
      {(inner && back) || at === "eras" ? <i className="bx-wt-back" aria-hidden /> : null}
      {greets ? <i className="bx-wt-greets" aria-hidden /> : null}
      {/* The row of games stands over the card on these. */}
      {greets ? null : shape === "live" ||
        at === "schedule" ||
        at === "rankings" ||
        at === "ranking" ? (
        <div className="bx-wt-chips" aria-hidden>
          {[96, 70, 70, 70, 84, 66].map((w, i) => (
            <i key={i} style={{ width: w }} />
          ))}
        </div>
      ) : null}
      <TopCard className="bx-stage bx-wt-card" aria-hidden>
        <CardSky />
        <i style={{ width: "34%", height: 38 }} />
        <i style={{ width: "52%" }} />
      </TopCard>
      {shape === "live" ? (
        <div className="bx-wt-rest" aria-hidden>
          <i className="bx-wt-h" />
          <div className="bx-wt-cards">
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="bx-wt-two">
            <div>
              <i className="bx-wt-h" />
              <WaitingRows count={3} />
            </div>
            <div>
              <i className="bx-wt-h" />
              <WaitingRows count={3} />
            </div>
          </div>
        </div>
      ) : (
        <div className="bx-wt-rest" aria-hidden>
          <div className="bx-wt-two" data-k="side">
            <div>
              <i className="bx-wt-h" />
              <WaitingRows count={4} />
            </div>
            <div>
              <i className="bx-wt-h" />
              <i className="bx-wt-panel" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** A list on its way, in a page that already stands. */
export function WaitingList({ count = 4 }: { count?: number }) {
  return (
    <div className="bx-wt" role="status">
      <span className="bx-only">Loading</span>
      <div className="bx-wt-rest" aria-hidden>
        <WaitingRows count={count} />
      </div>
    </div>
  );
}

/** Something could not be loaded: say so plainly, and offer the one thing that might help. */
export function Problem({
  title = "This could not be loaded.",
  children,
  onRetry,
}: {
  title?: string;
  children?: ReactNode;
  onRetry?: () => void;
}) {
  // An answer that fails again at once would look as if the press had done nothing.
  const [trying, setTrying] = useState(false);
  useEffect(() => {
    if (!trying) return;
    const timer = setTimeout(() => setTrying(false), 600);
    return () => clearTimeout(timer);
  }, [trying]);
  return (
    <Moment
      alert
      className="bx-problem"
      title={title}
      action={
        onRetry ? (
          <button
            type="button"
            className="bx-btn"
            data-k="main"
            aria-busy={trying}
            onClick={() => {
              setTrying(true);
              onRetry();
            }}
          >
            <RotateCw size={16} aria-hidden />
            {trying ? "Trying…" : "Try again"}
          </button>
        ) : (
          <Link to="/search" className="bx-btn" data-k="main">
            <Search size={16} aria-hidden />
            Search
          </Link>
        )
      }
    >
      {children ?? "The connection may be down, or the source did not answer."}
    </Moment>
  );
}
