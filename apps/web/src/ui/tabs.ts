import { useCallback } from "react";

/**
 * Keys kept for as long as the browser's tab is, a reload included: what the viewer opened in a
 * list. Where the browser keeps nothing, for as long as the app is.
 */
export function tabSet(name: string): Set<string> {
  const read = (): string[] => {
    try {
      const kept: unknown = JSON.parse(sessionStorage.getItem(name) ?? "[]");
      return Array.isArray(kept) ? kept.filter((k) => typeof k === "string") : [];
    } catch {
      return [];
    }
  };
  const set = new Set(read());
  const write = () => {
    try {
      // The latest hundred: more is not come back to.
      sessionStorage.setItem(name, JSON.stringify([...set].slice(-100)));
    } catch {
      // Kept in memory all the same.
    }
  };
  const [add, remove] = [set.add.bind(set), set.delete.bind(set)];
  set.add = (key) => {
    add(key);
    write();
    return set;
  };
  set.delete = (key) => {
    const had = remove(key);
    write();
    return had;
  };
  return set;
}

/**
 * A row of picks that scrolls where it does not fit: the chosen one is brought into its middle,
 * when the page opens and whenever the choice (`chosen`) or the order of the row changes.
 */
export function usePickInSight(chosen: string, order = ""): (row: HTMLElement | null) => void {
  return useCallback(
    (row) => {
      const show = () => {
        const on = row?.querySelector<HTMLElement>("[aria-current], [aria-pressed='true']");
        if (!chosen || !row || !on || row.scrollWidth <= row.clientWidth) return;
        const at = on.getBoundingClientRect().left - row.getBoundingClientRect().left;
        row.scrollLeft += at - (row.clientWidth - on.offsetWidth) / 2;
      };
      show();
      // The names take their real width only once the font is here.
      if (row && document.fonts.status !== "loaded") void document.fonts.ready.then(show);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chosen, order],
  );
}
