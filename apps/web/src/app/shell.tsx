import type { Atlas } from "@bearing/domain";
import {
  Link,
  Outlet,
  useElementScrollRestoration,
  useNavigate,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import { CalendarDays, Radio, Search, Star, Trophy } from "lucide-react";
import { useBackCloses } from "~/ui/back-closes";
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePrefs } from "~/viewer/prefs";
import { forYou, gamesOf, liveNow } from "~/view/live";
import { useSamplePlayer } from "./sample-player";
import { storedFollows } from "~/viewer/follows";
import { useAtlas } from "~/data/world/atlas";
import { PLACES, homeOf, moveOf, placeOf } from "./moves";
import { sayHead } from "~/view/head";
import { useTrail } from "~/view/trail";
import { FinderOver } from "~/screens/search/finder";
import { WatchDock } from "~/parts/streams/streams";
import { welcomed } from "~/viewer/welcomed";
import { ScoresPill } from "./scores-pill";
import { Invitations } from "./invitations";
import { Farewell } from "~/screens/settings/delete-account";
import { Logo } from "~/ui/logo";
import { AccountLink } from "./account-link";
import { Waiting } from "~/ui/waiting";

const TABS = [
  { to: "/", label: "Live", icon: Radio },
  { to: "/schedule", label: "Schedule", icon: CalendarDays },
  { to: "/rankings", label: "Rankings", icon: Trophy },
  { to: "/following", label: "Following", icon: Star },
] as const;

type Tab = (typeof TABS)[number];

/** Pages that belong to no tab: none is lit while they are open. */
const LOOSE = /^\/(settings|privacy|imprint|sign-in)\b/;

/** The tab the viewer is in, which is also where "back" leads from a page further in. */
const Origin = createContext<Tab>(TABS[0]);

export function useOrigin(): Tab {
  return useContext(Origin);
}

const Find = createContext<() => void>(() => {});

/** Opens search over the page, as its button in the frame and Ctrl K do. */
export function useFind(): () => void {
  return useContext(Find);
}

/** Which tab an address belongs to, or none for a page further in. */
const tabOf = placeOf;

/**
 * The place in the top bar where a page further in puts its way back, on a phone: there the bar
 * stays at the top of the screen, so the way back is always a thumb away, as in any app. With
 * room, the way back stays at the top of the page.
 */
const BarSlot = createContext<HTMLElement | null>(null);

export function useBarSlot(): HTMLElement | null {
  return useContext(BarSlot);
}

/**
 * Each tab is kept as it was left, as the tabs of an app are: how far down it was scrolled and
 * what it showed (the day of the schedule). Kept for as long as the page is open.
 */
const kept = new Map<string, { href: string; y: number }>();
/** The tab being returned to, whose place is put back once it stands. */
let returning: string | null = null;

/** The tab an address is a page of (every game's ranking is the Rankings tab's), or null. */
function tabRoot(path: string): string | null {
  if (path.startsWith("/ranking/")) return "/rankings";
  return (PLACES as readonly string[]).includes(path) ? path : null;
}

/** On search's own page its field is the one to go to; true where there is one. */
function toField(): boolean {
  const field = document.querySelector<HTMLInputElement>(".bx-pal[data-page] input");
  field?.focus();
  return !!field;
}

/** Search asked for while the first page was still on its way: it opens with the page. */
let asked = false;

/** Search opens over any page: from its button, with Ctrl K (or Cmd K), or with a plain "/". */
function useFinder(ready: boolean): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => asked);
  useEffect(() => {
    asked = open && !ready;
  }, [open, ready]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((event.target as HTMLElement)?.tagName);
      if ((event.key === "k" || event.key === "K") && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        if (!toField()) setOpen((was) => !was);
      } else if (event.key === "/" && !typing && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        if (!toField()) setOpen(true);
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  return [open, setOpen];
}

/**
 * The frame every screen sits in: the mark, the four places (Live, Schedule, Rankings,
 * Following), search and the account. With room the places sit in the top bar; on a phone they
 * move to a capsule at the bottom, within reach of a thumb. The frame is there from the first moment, around whatever
 * the page is doing, so that a page still on its way arrives into a frame that has not moved.
 */
function Chrome({
  active,
  inner,
  live = 0,
  own = false,
  find = "ready",
  children,
}: {
  active: number;
  inner: boolean;
  /**
   * How many of the viewer's own matches are being played (what they follow and their games; a
   * round of many chess boards is one), said on the Live tab.
   */
  live?: number;
  /** Whether that number is of the viewer's own only: it wears a star then, as they do. */
  own?: boolean;
  /** Search needs the world: on its way, a press is kept for it; without it, there is none. */
  find?: "ready" | "waits" | "none";
  children: ReactNode;
}) {
  const { theme } = usePrefs();
  const at = useRouterState({ select: (s) => s.location.pathname });
  const [finding, setFinding] = useFinder(find === "ready");
  const open = useCallback(() => setFinding(true), [setFinding]);
  const leave = useBackCloses(finding && find === "ready", () => setFinding(false));
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const navigate = useNavigate();
  // A tab pressed: the one you are on goes back to its top, and from there to its start (today
  // on the schedule); from a page further in it goes back to the tab's own page; another tab
  // opens as it was left.
  const press = (event: React.MouseEvent, to: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    const here = window.location.pathname;
    if (tabRoot(here) === to) {
      if (window.scrollY > 2) window.scrollTo({ top: 0, behavior: "smooth" });
      else if (window.location.search) void navigate({ href: here });
      return;
    }
    returning = to;
    const back = kept.get(to);
    void navigate({ href: back?.href ?? to, resetScroll: false });
  };
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  // The way past the frame shows only to whoever moves by keyboard: a press with the pointer
  // that leaves the focus somewhere odd must not bring it up.
  const [keys, setKeys] = useState(false);
  useEffect(() => {
    const key = (event: KeyboardEvent) => event.key === "Tab" && setKeys(true);
    const point = () => setKeys(false);
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", point);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", point);
    };
  }, []);
  return (
    <div
      className="bx"
      data-theme={theme === "system" ? undefined : theme}
      data-keys={keys ? "" : undefined}
    >
      {/* For whoever moves by keyboard: past the frame, straight to the page. */}
      <a href="#main" className="bx-skip">
        Skip to the page
      </a>
      <header className="bx-bar">
        <Link to="/" className="bx-brand" aria-label="Kiming: what is live">
          <Logo height={19} label="Kiming" />
        </Link>
        <div className="bx-bar-back" ref={setSlot} />
        <nav className="bx-tabs" aria-label="Main">
          {active >= 0 ? <i style={{ transform: `translateX(${active * 100}%)` }} /> : null}
          {TABS.map((tab, i) => (
            <Link
              key={tab.to}
              to={tab.to}
              aria-current={i === active && !inner ? "page" : undefined}
              data-on={i === active ? "" : undefined}
              onClick={(event) => press(event, tab.to)}
            >
              <tab.icon size={21} strokeWidth={2} aria-hidden />
              {tab.label}
              {i === 0 && live ? (
                <small title={own ? `${live} of yours live` : undefined}>
                  <span className="bx-only">{own ? "of yours live: " : "playing: "}</span>
                  {own ? <Star size={9} fill="currentColor" strokeWidth={0} aria-hidden /> : null}
                  {live}
                </small>
              ) : null}
            </Link>
          ))}
        </nav>
        <div className="bx-bar-r">
          {/* The settings hold the same choice, in full. */}
          {at === "/settings" ? null : <ScoresPill />}
          {/* Search's own page is the field itself. */}
          {find === "none" || at === "/search" ? null : (
            <button
              type="button"
              className="bx-find"
              aria-label="Search"
              aria-keyshortcuts="Control+K Meta+K"
              aria-busy={finding && find === "waits" ? true : undefined}
              onClick={() => setFinding(true)}
            >
              <Search size={17} aria-hidden />
              <span>Search</span>
              <kbd className="bx-kbd">{mac ? "⌘ K" : "Ctrl K"}</kbd>
            </button>
          )}
          <AccountLink />
        </div>
      </header>
      <Find value={open}>
        <BarSlot value={slot}>{children}</BarSlot>
      </Find>
      {finding && find === "ready" ? (
        <FinderOver onClose={() => setFinding(false)} onOpen={leave} />
      ) : null}
    </div>
  );
}

/**
 * Which page an address belongs to. The parts of one event (its group stage, its semifinals,
 * its final) are one page with several addresses: moving between them changes what the page
 * shows and does not replace it.
 */
function pageOf(atlas: Atlas, path: string): string {
  const [, kind, raw] = path.split("/");
  if (kind === "ranking" || kind === "rankings") return "rankings";
  const series =
    kind === "tournament" && raw ? atlas.tournament(decodeURIComponent(raw))?.series : undefined;
  return series ? `event:${series}` : path;
}

/** After this long without an answer the wait is said, so that grey shapes are not all there is. */
const LONG_WAIT = 6000;

/** The frame while the world is on its way: the same frame, with the shape of a page in it. */
export function ShellWaiting() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const found = tabOf(path);
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), LONG_WAIT);
    return () => clearTimeout(timer);
  }, []);
  // A first visit begins with the welcome over the card.
  const greets = path === "/" && !welcomed() && !storedFollows()?.length;
  return (
    <Chrome
      active={LOOSE.test(path) ? -1 : Math.max(homeOf(path), 0)}
      inner={found < 0}
      find="waits"
    >
      <main className="bx-page">
        {long ? (
          <p className="bx-wt-long" role="status">
            Kiming's server is slow to answer. Still trying.
          </p>
        ) : null}
        <Waiting
          greets={greets}
          title={found >= 0 ? TABS[found]?.label : undefined}
          shape={path === "/" ? "live" : "page"}
          at={path.split("/")[1] || "live"}
          inner={found < 0}
        />
      </main>
    </Chrome>
  );
}

/** The frame around something that went wrong or is not there, with the ways on intact. */
export function ShellProblem({
  children,
  find = "ready",
}: {
  children: ReactNode;
  /** Nothing to search where the data itself could not be loaded. */
  find?: "ready" | "waits" | "none";
}) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const found = tabOf(path);
  // A page that failed keeps the tab it is part of lit; an address that is none belongs to none.
  return (
    <Chrome active={found < 0 ? homeOf(path) : found} inner={found < 0} find={find}>
      <main className="bx-page">{children}</main>
    </Chrome>
  );
}

/** Puts the page at this height. Part of it may still be on its way, so that it is not yet long
 *  enough: it is put in place as it grows, for a moment, unless the viewer moves it first. */
function settle(y: number) {
  window.scrollTo(0, y);
  const grow = new ResizeObserver(() => {
    if (Math.abs(window.scrollY - y) > 2) window.scrollTo(0, y);
  });
  const stop = () => {
    grow.disconnect();
    clearTimeout(timer);
    removeEventListener("touchstart", stop);
    removeEventListener("wheel", stop);
    removeEventListener("keydown", stop);
  };
  const timer = setTimeout(stop, 1500);
  addEventListener("touchstart", stop, { passive: true });
  addEventListener("wheel", stop, { passive: true });
  addEventListener("keydown", stop);
  grow.observe(document.body);
  return stop;
}

export function Shell() {
  useSamplePlayer();
  useTrail();
  // The four places are a press away at any moment: their code is fetched as soon as the first
  // page stands, so that pressing one never waits on the network.
  const router = useRouter();
  useEffect(() => {
    const fetchTabs = () => {
      for (const tab of TABS) void router.preloadRoute({ to: tab.to }).catch(() => undefined);
    };
    const timer = setTimeout(fetchTabs, 600);
    return () => clearTimeout(timer);
  }, [router]);
  const path = useRouterState({ select: (s) => s.location.pathname });
  const href = useRouterState({ select: (s) => s.location.href });
  const found = tabOf(path);
  // Where each tab was left: noted as it is scrolled, and as what it shows changes.
  useEffect(() => {
    const root = tabRoot(path);
    if (!root) return;
    kept.set(root, { href, y: kept.get(root)?.y ?? 0 });
    const note = () => {
      if (tabRoot(window.location.pathname) === root) kept.set(root, { href, y: window.scrollY });
    };
    window.addEventListener("scroll", note, { passive: true });
    return () => window.removeEventListener("scroll", note);
  }, [path, href]);
  // A page further in (a match, a team) belongs to the tab it was opened from; opened first, to
  // the tab it is part of (a game's ranking to Rankings), or else to Live.
  // Settings and the legal pages belong to no tab, and light none.
  const last = useRef(homeOf(path));
  useEffect(() => {
    if (found >= 0) last.current = found;
  }, [found]);
  const loose = LOOSE.test(path);
  const active = found >= 0 ? found : loose ? -1 : last.current;
  const inner = found < 0;
  // The page that is standing, which for a moment after a press is still the one before: the
  // address changes at once, the page when its successor is ready. Everything about the page
  // itself goes by this one, so that the page being left is not built a second time on its
  // way out.
  const shown = useRouterState({
    select: (s) => s.matches[s.matches.length - 1]?.pathname ?? s.location.pathname,
  }).replace(/(.)\/$/, "$1");
  // How this page was come to, decided once when it changes: between tabs, into a page, or
  // back out of one. The page arrives accordingly.
  // The first page of a visit comes in over its loading shape: `bx-first` fades the content in
  // and leaves the sky, which was there already, alone.
  const [move, setMove] = useState({ path: shown, how: "bx-first" });
  // Where the browser's Back or Forward leads to, as it was left.
  const left = useElementScrollRestoration({ getElement: () => window })?.scrollY;
  // A tab or a page returned to stands where it was left, before it is drawn.
  useLayoutEffect(() => {
    const root = tabRoot(shown);
    if (!root || returning !== root) return left ? settle(left) : undefined;
    returning = null;
    const y = kept.get(root)?.y ?? 0;
    return settle(y);
  }, [shown]);
  if (move.path !== shown) {
    const how = { tab: "bx-view", in: "bx-view-in", out: "bx-view-out" }[moveOf(move.path, shown)];
    setMove({ path: shown, how });
  }
  // The page says what it is in the browser's own title: in the tab, the history, a bookmark.
  const atlas = useAtlas();
  // So do the page's description and its one address, for whatever reads the page as drawn.
  useEffect(() => sayHead(atlas, shown), [atlas, shown]);
  const live = useMemo(() => {
    const games = gamesOf(atlas);
    return liveNow(atlas).filter((one) => forYou(atlas, one.match, games)).length;
  }, [atlas]);
  return (
    <Chrome active={active} inner={inner} live={live} own={atlas.world.follows.length > 0}>
      <Origin value={TABS[active] ?? TABS[0]}>
        <main id="main" key={pageOf(atlas, shown)} className={`bx-page ${move.how}`}>
          <Outlet />
        </main>
        {/* What the viewer is watching keeps playing in a small player while they browse on. */}
        <WatchDock />
        {/* An account offered where it is worth something, and alerts once something is followed. */}
        <Invitations />
        {/* Once an account is deleted, a word that it is gone. */}
        <Farewell />
      </Origin>
    </Chrome>
  );
}
