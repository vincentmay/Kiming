import { useConvexAuth, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import { accounts } from "./accounts";

/** What an account's calendar holds and how it looks (`convex/calendars.ts`). */
export type CalendarOptions = NonNullable<
  FunctionReturnType<typeof api.calendars.settings>
>["options"];

/**
 * The account's own calendar: its secret once there is one, what it holds, whether it has been
 * taken to a calendar app, and the ways to make it, change it and renew its address.
 */
export interface OwnCalendar {
  /** Undefined while it is asked for; null until the account has a calendar. */
  settings: { token: string; options: CalendarOptions; added: boolean } | null | undefined;
  open: () => Promise<string>;
  configure: (options: CalendarOptions) => void;
  added: () => void;
  rotate: () => Promise<string>;
}

function useSignedInCalendar(): OwnCalendar | null {
  const { isAuthenticated } = useConvexAuth();
  const settings = useQuery(api.calendars.settings, isAuthenticated ? {} : "skip");
  const open = useMutation(api.calendars.open);
  const rotate = useMutation(api.calendars.rotate);
  // A switch answers at once; the server confirms a moment later.
  const configure = useMutation(api.calendars.configure).withOptimisticUpdate(
    (store, { options }) => {
      const now = store.getQuery(api.calendars.settings, {});
      if (now) store.setQuery(api.calendars.settings, {}, { ...now, options });
    },
  );
  const added = useMutation(api.calendars.added).withOptimisticUpdate((store) => {
    const now = store.getQuery(api.calendars.settings, {});
    if (now) store.setQuery(api.calendars.settings, {}, { ...now, added: true });
  });
  if (!isAuthenticated) return null;
  return {
    settings,
    open: () => open({}),
    configure: (options) => void configure({ options }),
    added: () => void added({}),
    rotate: () => rotate({}),
  };
}

/** The signed-in account's calendar; null when nobody is signed in or there are no accounts. */
export const useOwnCalendar: () => OwnCalendar | null = accounts ? useSignedInCalendar : () => null;
