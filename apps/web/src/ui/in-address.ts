import { useRouter } from "@tanstack/react-router";
import { useState } from "react";

/**
 * A number a page is on (the game of a series, the move of a game), kept in its address, so that
 * coming back or loading it again finds it as it was left. It makes no step in the history.
 * Away from the page of its own (`on`), as in multi-view, it is only remembered.
 */
export function useInAddress(
  name: "game" | "ply" | "whole" | "turn",
  on: RegExp = /^\/(match|game)\//,
): [number | undefined, (to: number | undefined, also?: { whole?: undefined }) => void] {
  const router = useRouter();
  const [value, setValue] = useState(() => {
    const at = (router.state.location.search as Record<string, unknown>)[name];
    return typeof at === "number" ? at : undefined;
  });
  return [
    value,
    (to, also) => {
      setValue(to);
      const { pathname, search } = router.state.location;
      const had = search as Record<string, unknown>;
      if (!on.test(pathname) || (had[name] === to && !(also && "whole" in had))) return;
      void router.navigate({
        to: ".",
        search: { ...had, [name]: to, ...also } as never,
        replace: true,
        resetScroll: false,
      });
    },
  ];
}

/** Whole numbers of an address, by name; anything else in it is left out. */
export function numbersIn<K extends string>(...names: K[]) {
  return (search: Record<string, unknown>): { [k in K]?: number } =>
    Object.fromEntries(
      names.flatMap((n) => {
        const v = Number(search[n]);
        return search[n] !== undefined && Number.isInteger(v) && v >= 0 ? [[n, v]] : [];
      }),
    ) as { [k in K]?: number };
}
