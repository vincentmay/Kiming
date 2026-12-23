import { useLayoutEffect, useState } from "react";

/**
 * The width of an element and how much of the window's height is left under its top. A ref
 * that is a callback, so that it measures the element whenever it appears (the page may first
 * show that it is waiting).
 */
export function useArea<T extends HTMLElement>(): [(el: T | null) => void, number, number] {
  const [el, setEl] = useState<T | null>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      // The capsule at the foot of a phone's screen takes its share.
      const foot = window.matchMedia("(max-width: 899.98px)").matches ? 96 : 24;
      setRoom({ width: el.clientWidth, height: Math.max(320, window.innerHeight - top - foot) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [el]);
  return [setEl, room.width, room.height];
}
