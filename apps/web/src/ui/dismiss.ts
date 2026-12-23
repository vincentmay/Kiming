import { useEffect, useRef } from "react";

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
