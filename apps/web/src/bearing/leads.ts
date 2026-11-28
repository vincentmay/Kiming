import type { Lead } from "@bearing/domain/seasons";
import { createContext } from "react";

/**
 * What each place of the standings drawn under it leads to: given by an event's page when the
 * event is a step of a season (`season.tsx`), read by the standings (`table.tsx`). Kept on its
 * own so that the standings need not know about seasons.
 */
export const LeadsOfPlace = createContext<((place: number) => Lead[]) | null>(null);
