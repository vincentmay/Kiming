import { createFileRoute } from "@tanstack/react-router";
import type { WatchSearch } from "~/screens/watch/address";
import { WatchPage } from "~/screens/watch/watch";

/**
 * Many games at once. `e` narrows it to one event (all of its live games and the boards of
 * the round under way); without it, everything being played. `m` lists the games the viewer
 * chose to see, in place of all of them; otherwise `a` adds games to those shown by themselves
 * and `x` takes games off. `f` is the one in focus.
 */
export const Route = createFileRoute("/_app/watch")({
  validateSearch: (search: Record<string, unknown>): WatchSearch => {
    const id = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim() : undefined);
    const e = id(search.e);
    const f = id(search.f);
    const list = (x: unknown) => {
      const s = id(x);
      return s ? [...new Set(s.split(",").filter(Boolean))].join(",") || undefined : undefined;
    };
    const m = list(search.m);
    const a = list(search.a);
    const x = list(search.x);
    return {
      ...(e && { e }),
      ...(m && { m }),
      ...(a && { a }),
      ...(x && { x }),
      ...(f && { f }),
      ...(search.only === "live" && { only: "live" as const }),
    };
  },
  component: function WatchRoute() {
    const search = Route.useSearch();
    return <WatchPage {...search} />;
  },
});
