import type { Atlas } from "@bearing/domain";
import { useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { plainName } from "./model";
import { orgById } from "./orgs";
import { historyName } from "~/data/history";

/**
 * Where the viewer has been, step by step, so that "back" can lead to the page they came from
 * and say its name. The browser keeps the steps; this keeps which address sits at which step.
 * It lasts as long as the tab does.
 */
const KEY = "bearing.trail";

function read(): Record<string, string> {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "{}");
    return stored && typeof stored === "object" ? (stored as Record<string, string>) : {};
  } catch {
    return {};
  }
}

const trail = read();

function step(state: unknown): number {
  const index = (state as { __TSR_index?: unknown } | undefined)?.__TSR_index;
  return typeof index === "number" ? index : 0;
}

/** An address as a page of its own: the Multi-view of one event is another than that of all. */
function usePlace(): string {
  return useRouterState({
    select: ({ location }) => {
      const e = (location.search as { e?: unknown }).e;
      return location.pathname === "/watch" && typeof e === "string"
        ? `/watch?e=${encodeURIComponent(e)}`
        : location.pathname;
    },
  });
}

/** Called once by the frame: note the address of every step as it is shown. */
export function useTrail() {
  const path = usePlace();
  const index = useRouterState({ select: (s) => step(s.location.state) });
  useEffect(() => {
    trail[index] = path;
    try {
      sessionStorage.setItem(KEY, JSON.stringify(trail));
    } catch {
      // Without storage the trail lasts until the page is reloaded, which is enough.
    }
  }, [path, index]);
}

/** The address one step back, if that step was inside Bearing. */
export function usePrevious(): string | undefined {
  const path = usePlace();
  const index = useRouterState({ select: (s) => step(s.location.state) });
  const before = index > 0 ? trail[index - 1] : undefined;
  return before && before !== path ? before : undefined;
}

const TABS: Record<string, string> = {
  "/": "Live",
  "/schedule": "Schedule",
  "/rankings": "Rankings",
  "/following": "Following",
  "/search": "Search",
  "/settings": "Settings",
  "/watch": "Multi-view",
  "/sign-in": "Sign in",
  "/privacy": "Privacy policy",
  "/imprint": "Imprint",
};

/** What a page is called on the button that leads back to it. */
export function nameOf(atlas: Atlas, path: string): string {
  const tab = TABS[path.split("?")[0]!];
  if (tab) return tab;
  const [, kind, raw] = path.split("/");
  const id = raw ? decodeURIComponent(raw) : "";
  if (kind === "team") return plainName(atlas, id) || "Back";
  // A chess player or game the archive knows, and Kiming's events do not.
  if (kind === "player")
    return (atlas.player(id) && plainName(atlas, id)) || historyName(id) || "Back";
  if (kind === "game") return historyName(id) ?? "Game";
  if (kind === "tournament") return atlas.tournament(id)?.name ?? "Back";
  // A game's rankings page is named for its game: which table it showed is in its address.
  if (kind === "ranking") {
    const game = atlas.world.disciplines.find((d) => d.id === id);
    return game ? `${game.short} rankings` : "Rankings";
  }
  if (kind === "eras") {
    const game = atlas.world.disciplines.find((d) => d.id === id);
    return game ? `${game.short} history` : "History";
  }
  if (kind === "org") return orgById(atlas, id)?.name ?? "Back";
  if (kind === "settings") return "Settings";
  if (kind === "match") {
    const match = atlas.match(id);
    if (!match) return "Back";
    const names = match.sides.flatMap((s) => (s.competitorId ? [s.competitorId] : []));
    return names.length === 2
      ? names.map((n) => plainName(atlas, n)).join(" vs ")
      : atlas.tournamentOf(match).short;
  }
  return "Back";
}
