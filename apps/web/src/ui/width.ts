import { useLayoutEffect, useState } from "react";

/**
 * The width an element has been given, kept up to date: what to hand the element as its `ref`, its
 * width, and the element itself. Zero until it has been measured, which is before the first
 * paint. The element is state, not a ref: it is measured whenever it appears, which may be long
 * after the component around it does.
 */
export function useWidth<T extends HTMLElement = HTMLDivElement>(): [
  (el: T | null) => void,
  number,
  T | null,
] {
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setEl, width, el];
}
