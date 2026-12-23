import { useUser } from "@clerk/react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useCallback, useEffect } from "react";
import type { Follow } from "@bearing/domain";
import { storedFollows, toggleFollow } from "~/viewer/follows";
import { storedMarks } from "~/viewer/hidden-scores";
import { api } from "../../../convex/_generated/api";
import { accounts } from "./accounts";

/**
 * Follows and marks to watch later made on this device before signing in are carried into the
 * account the first time that account is used here. After that the account's lists count.
 */
export function CarryOver() {
  const { isAuthenticated } = useConvexAuth();
  const { user } = useUser();
  const merge = useMutation(api.follows.merge);
  const mergeMarks = useMutation(api.watchLater.merge);
  const id = user?.id;
  useEffect(() => {
    if (!isAuthenticated || !id) return;
    const flag = `bearing.carried.${id}`;
    const later = `bearing.carried.later.${id}`;
    try {
      if (!localStorage.getItem(flag)) {
        const mine = storedFollows();
        void merge({ follows: mine ?? [] }).then(() => localStorage.setItem(flag, "1"));
      }
      if (!localStorage.getItem(later)) {
        const marks = storedMarks();
        void mergeMarks({ marks: marks ?? [] }).then(() => localStorage.setItem(later, "1"));
      }
    } catch {
      // Storage unavailable: there is nothing on this device to carry over.
    }
  }, [isAuthenticated, id, merge, mergeMarks]);
  return null;
}

function useSignedInFollows(): Follow[] | null {
  const { isAuthenticated } = useConvexAuth();
  // Asked on the account's own connection, which knows who is signed in.
  const data = useQuery(api.follows.list, isAuthenticated ? {} : "skip");
  return isAuthenticated ? (data ?? null) : null;
}

/** The account's follows, or null when nobody is signed in or there are no accounts. */
export const useAccountFollows: () => Follow[] | null = accounts ? useSignedInFollows : () => null;

function useAccountToggle(): (f: Follow) => void {
  const { isAuthenticated } = useConvexAuth();
  // The star answers at once; the server confirms a moment later.
  const toggle = useMutation(api.follows.toggle).withOptimisticUpdate((store, { follow }) => {
    const list = store.getQuery(api.follows.list, {});
    if (!list) return;
    const has = list.some((x) => x.kind === follow.kind && x.id === follow.id);
    store.setQuery(
      api.follows.list,
      {},
      has ? list.filter((x) => !(x.kind === follow.kind && x.id === follow.id)) : [...list, follow],
    );
  });
  return useCallback(
    (f: Follow) => {
      if (isAuthenticated) void toggle({ follow: f });
      else toggleFollow(f);
    },
    [isAuthenticated, toggle],
  );
}

/** Follow or stop following: in the account when signed in, on this device otherwise. */
export const useToggleFollow: () => (f: Follow) => void = accounts
  ? useAccountToggle
  : () => toggleFollow;
