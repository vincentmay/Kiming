import type { OptimisticLocalStore } from "convex/browser";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useEffect, useMemo } from "react";
import type { Mark } from "@bearing/domain";
import {
  accountCopy,
  keepAccountCopy,
  removeDeviceMark,
  same,
  setDeviceMark,
} from "~/viewer/hidden-scores";
import { api } from "../../../convex/_generated/api";
import { accounts } from "./backend";

function useSignedInMarks(): Mark[] | null {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const data = useQuery(api.watchLater.list, isAuthenticated ? {} : "skip");
  // Kept on the device as well, so that a result stays hidden in the moment before the account
  // answers on the next visit; and let go of once nobody is signed in here.
  useEffect(() => {
    if (isAuthenticated && data) keepAccountCopy(data);
    else if (!isAuthenticated && !isLoading) keepAccountCopy(null);
  }, [isAuthenticated, isLoading, data]);
  if (isAuthenticated) return data ?? accountCopy();
  return isLoading ? accountCopy() : null;
}

/** The account's marks to watch later, or null when nobody is signed in or there are no accounts. */
export const useAccountMarks: () => Mark[] | null = accounts ? useSignedInMarks : () => null;

/** How marks to watch later are written: things of one press kept, or let go of, together. */
export interface MarkWriter {
  set: (marks: Mark[]) => void;
  remove: (kind: Mark["kind"], ids: string[]) => void;
}

const ON_DEVICE: MarkWriter = {
  set: (marks) => marks.forEach(setDeviceMark),
  remove: (kind, ids) => ids.forEach((id) => removeDeviceMark(kind, id)),
};

function useAccountMarkWriter(): MarkWriter {
  const { isAuthenticated } = useConvexAuth();
  // The page changes at once; the server confirms a moment later.
  const keep = (store: OptimisticLocalStore, marks: Mark[]) => {
    const list = store.getQuery(api.watchLater.list, {});
    const left = list?.filter((m) => !marks.some((x) => same(m, x)));
    if (left) store.setQuery(api.watchLater.list, {}, [...left, ...marks]);
  };
  const drop = (store: OptimisticLocalStore, kind: Mark["kind"], ids: string[]) => {
    const list = store.getQuery(api.watchLater.list, {});
    const left = list?.filter((m) => m.kind !== kind || !ids.includes(m.id));
    if (left) store.setQuery(api.watchLater.list, {}, left);
  };
  const set = useMutation(api.watchLater.set).withOptimisticUpdate((store, { mark }) =>
    keep(store, [mark]),
  );
  const setMany = useMutation(api.watchLater.setMany).withOptimisticUpdate((store, { marks }) =>
    keep(store, marks),
  );
  const remove = useMutation(api.watchLater.remove).withOptimisticUpdate((store, { kind, id }) =>
    drop(store, kind, [id]),
  );
  const removeMany = useMutation(api.watchLater.removeMany).withOptimisticUpdate(
    (store, { kind, ids }) => drop(store, kind, ids),
  );
  return useMemo(
    () =>
      isAuthenticated
        ? {
            // One is written alone; a whole event's in one go, not in a write for each.
            set: (marks) =>
              void (marks.length === 1 ? set({ mark: marks[0]! }) : setMany({ marks })),
            remove: (kind, ids) =>
              void (ids.length === 1 ? remove({ kind, id: ids[0]! }) : removeMany({ kind, ids })),
          }
        : ON_DEVICE,
    [isAuthenticated, set, setMany, remove, removeMany],
  );
}

/** Keep to watch later or let go: in the account when signed in, on this device otherwise. */
export const useMarkWriter: () => MarkWriter = accounts ? useAccountMarkWriter : () => ON_DEVICE;
