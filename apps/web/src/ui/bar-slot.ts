import { createContext, useContext } from "react";

/**
 * The place in the top bar where a page further in puts its way back, on a phone: there the bar
 * stays at the top of the screen, so the way back is always a thumb away, as in any app. With
 * room, the way back stays at the top of the page.
 */
export const BarSlot = createContext<HTMLElement | null>(null);

export function useBarSlot(): HTMLElement | null {
  return useContext(BarSlot);
}
