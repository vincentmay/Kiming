import { useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { listOf, without, type WatchSearch } from "./address";
import type { Shown } from "./shown";

const tileOf = (id: string) =>
  document.querySelector<HTMLElement>(`.wv-hit[data-match="${CSS.escape(id)}"]`);

/** Nothing has the keyboard: what had it is gone from the page. */
const isLost = () => !document.activeElement || document.activeElement === document.body;

/**
 * What the viewer does with the games on the screen, kept in the address, and where the keyboard
 * goes on from when what was pressed is gone.
 */
export function useChoices(
  { m, a, x: hidden, f }: WatchSearch,
  { picked, pickedIds, defaults, ordered, focus: focusedGame }: Shown,
) {
  const navigate = useNavigate();
  const router = useRouter();
  const set = (next: Partial<WatchSearch>) =>
    void navigate({
      to: "/watch",
      search: (s: WatchSearch) => {
        const out = { ...s, ...next };
        for (const k of Object.keys(out) as (keyof WatchSearch)[]) if (!out[k]) delete out[k];
        return out;
      },
      replace: true,
    });

  const stepped = useRef(false);
  /** The tile the keyboard goes on from when the one it was on is taken off the screen. */
  const beside = useRef<string>(undefined);
  // A tile is drawn again only when its own game changes, and must still do what is right now.
  const act = useRef({ focus: (_id: string | undefined) => {}, hide: (_id: string) => {} });
  act.current = {
    // Focusing a game is a step the way back undoes: from the grid it is a new entry, and
    // letting go of it goes back to that grid, where the step was taken here.
    focus: (id) => {
      if (id && !f) {
        stepped.current = true;
        void navigate({ to: "/watch", search: (s: WatchSearch) => ({ ...s, f: id }) });
        return;
      }
      if (!id && f && stepped.current) {
        stepped.current = false;
        return router.history.back();
      }
      set({ f: id });
    },
    // The address keeps what changed from what is shown by itself, so that it stays short.
    hide: (id) => {
      if (picked.length <= 1) return;
      const at = ordered.findIndex((x) => x.id === id);
      beside.current = (ordered[at + 1] ?? ordered[at - 1])?.id;
      const out = f === id ? undefined : f;
      if (m) return set({ m: without(listOf(m), id), f: out });
      if (listOf(a).includes(id)) return set({ a: without(listOf(a), id), f: out });
      set({ x: [...listOf(hidden), id].join(","), f: out });
    },
  };

  /** The buttons that let go of the game in focus, and that open the list to choose from. */
  const release = useRef<HTMLButtonElement>(null);
  const pick = useRef<HTMLButtonElement>(null);
  const last = useRef<string>(undefined);
  // A game taken off the screen by the keyboard leaves it on the next one.
  useEffect(() => {
    const next = beside.current;
    beside.current = undefined;
    if (next && isLost()) tileOf(next)?.focus({ preventScroll: true });
  }, [pickedIds]);
  // A tile that is pressed goes, and another view comes: the keyboard goes on from the way back
  // out of the focus, and after it from the tile it came from.
  useEffect(() => {
    const lost = isLost();
    if (f && lost) release.current?.focus({ preventScroll: true });
    if (!f && last.current && lost) tileOf(last.current)?.focus();
    last.current = f;
  }, [f]);
  // Escape lets go of the game in focus, where no sheet or menu is open.
  useEffect(() => {
    if (!focusedGame) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      act.current.focus(undefined);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [focusedGame]);

  return {
    release,
    pick,
    focus: (id: string | undefined) => act.current.focus(id),
    /** Taking a game off the screen; the last one stays. */
    hide: picked.length > 1 ? (id: string) => act.current.hide(id) : undefined,
    showDone: (on: boolean) => set({ only: on ? undefined : "live" }),
    /** Back to what is shown by itself. */
    reset: () => {
      set({ m: undefined, a: undefined, x: undefined });
      // The button pressed goes with the choice: a keyboard goes on from the one beside it.
      pick.current?.focus({ preventScroll: true });
    },
    // Games put on or taken off the screen. The address keeps only what differs from what is
    // shown by itself, unless the viewer chose an exact list.
    choose: (ids: string[], on: boolean) => {
      const next = new Set(pickedIds);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      if (!next.size) return;
      const out = f && !next.has(f) ? undefined : f;
      if (m) return set({ m: [...next].join(","), f: out });
      const usual = new Set(defaults.map((x) => x.id));
      set({
        a: [...next].filter((id) => !usual.has(id)).join(",") || undefined,
        x: [...usual].filter((id) => !next.has(id)).join(",") || undefined,
        f: out,
      });
    },
  };
}

export type Choices = ReturnType<typeof useChoices>;
