import { useNavigate } from "@tanstack/react-router";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { Atlas, Match } from "@bearing/domain";
import { leadMatch, type Upcoming } from "~/view/live";
import { latestOf } from "./sections";

/** How long a match on top that has ended stays, saying so. */
const STAYS = 3600;

/**
 * The match the page puts on top by itself. When it ends it stays a moment, saying so, before
 * the next one takes its place.
 */
function useLead(atlas: Atlas, pick: Match | undefined): Match | undefined {
  const [shown, setShown] = useState(pick?.id);
  const held = shown ? atlas.match(shown) : undefined;
  const ended = held?.status === "finished";
  useEffect(() => {
    if (pick?.id === shown) return;
    const timer = setTimeout(() => setShown(pick?.id), ended ? STAYS : 0);
    return () => clearTimeout(timer);
  }, [pick?.id, shown, ended]);
  return held ?? pick;
}

/** The match on top: the one the viewer put there from the tiles, or the one that matters most now. */
export function useOnTop(
  atlas: Atlas,
  mine: Upcoming[],
  now: number,
  { focus, game }: { focus?: string; game?: string },
): {
  lead: Match | undefined;
  /** The viewer's own pick, where it is not the page's choice. */
  picked: Match | undefined;
  /** The page's own choice. */
  auto: Match | undefined;
  onPick: (m: Match) => void;
  /** Back to the page's own choice. */
  clear: () => void;
  /** The card changes softly from the first press on; the page's first match simply stands. */
  swapped: boolean;
  stage: RefObject<HTMLDivElement | null>;
} {
  const navigate = useNavigate();
  const stage = useRef<HTMLDivElement>(null);
  const [swapped, setSwapped] = useState(false);
  // With nothing on and nothing to come (one game on a quiet day), its latest result.
  const auto = useLead(atlas, leadMatch(atlas, mine, now, !!game) ?? latestOf(atlas, now));
  const asked = focus ? atlas.match(focus) : undefined;
  const picked = asked && asked.id !== auto?.id ? asked : undefined;
  const lead = picked ?? auto;
  const setFocus = (m: Match | undefined) =>
    void navigate({ to: "/", search: m ? { m: m.id } : {}, replace: true, resetScroll: false });
  const onPick = (m: Match) => {
    // The viewer's own pick pressed again puts the page's own choice back on top.
    if (m.id === lead?.id) {
      if (picked && auto && auto.id !== m.id) {
        setSwapped(true);
        setFocus(undefined);
      }
      return;
    }
    setSwapped(true);
    // The page's own choice pressed again is no choice of the viewer's: the address stays clean.
    setFocus(m.id === auto?.id ? undefined : m);
    const top = stage.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) {
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      stage.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
    }
  };
  // A match the viewer put on top that has ended stays a moment too, then the page's own choice
  // comes back.
  const ended = picked?.status === "finished";
  useEffect(() => {
    if (!ended) return;
    const timer = setTimeout(() => {
      setSwapped(true);
      void navigate({ to: "/", search: {}, replace: true, resetScroll: false });
    }, STAYS);
    return () => clearTimeout(timer);
  }, [ended, navigate]);
  return { lead, picked, auto, onPick, clear: () => setFocus(undefined), swapped, stage };
}
