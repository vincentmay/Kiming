import { Link } from "@tanstack/react-router";
import { ArrowUpRight, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { type Match, PLATFORM_NAME } from "@bearing/domain";
import { useAtlas } from "~/data/world/atlas";
import { fact, Meta } from "~/ui/facts";
import { nameOf as pageName } from "~/view/trail";
import { PlatformMark } from "./platform-mark";
import { StopUnplayable, subscribe, usePlaying, watch, type Watching } from "./playing";
import { drawnByPage, mainOf, offersWatch, onPage, playable, viewerLanguage } from "./stream";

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
