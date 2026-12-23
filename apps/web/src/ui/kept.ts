import { useLocation } from "@tanstack/react-router";
import { useReducer, useState } from "react";
import { useInAddress } from "./in-address";
import { tabSet } from "./tabs";

/** Rounds and events the viewer opened in a list: still open when they come back to it. */
const OPENED = tabSet("kiming.opened.v1");

/** Whether something in a list is open, remembered for as long as the tab is. */
export function useKept(key: string): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => OPENED.has(key));
  return [
    open,
    (to) => {
      if (to) OPENED.add(key);
      else OPENED.delete(key);
      setOpen(to);
    },
  ];
}

const KEPT = new Map<string, unknown>();

/** A choice made in a list (which row is open), remembered for as long as the app is. */
export function useKeptValue<T>(key: string, first: () => T): [T, (next: T) => void] {
  const [value, setValue] = useState(() => (KEPT.has(key) ? (KEPT.get(key) as T) : first()));
  return [
    value,
    (next) => {
      KEPT.set(key, next);
      setValue(next);
    },
  ];
}

/** The same for a fold of a page ("Show all 24"), remembered per address. */
export function useFold(name: string): [boolean, (open: boolean) => void] {
  const path = useLocation({ select: (at) => at.pathname });
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const key = `${path}#${name}`;
  return [
    OPENED.has(key),
    (to) => {
      if (to) OPENED.add(key);
      else OPENED.delete(key);
      redraw();
    },
  ];
}

/** The figures of a whole series together, not of one game: kept in the address as well. */
export function useWhole(): [boolean, (on: boolean) => void] {
  const path = useLocation({ select: (at) => at.pathname });
  const [asked, keep] = useInAddress("whole");
  useState(() => asked && OPENED.add(`${path}#whole`));
  const [open, fold] = useFold("whole");
  return [
    open,
    (on) => {
      fold(on);
      keep(on ? 1 : undefined);
    },
  ];
}
