import { useClerk, useReverification, useUser } from "@clerk/react";
import { useMutation } from "convex/react";
import { useCallback, useSyncExternalStore } from "react";
import { forgetDeviceFollows } from "~/viewer/follows";
import { forgetDeviceMarks, keepAccountCopy } from "~/viewer/hidden-scores";
import { api } from "../../../convex/_generated/api";
import { accounts } from "./accounts";

// ---- Deleting the account ----

/**
 * Deletes the signed-in account, with everything it holds: Kiming's store first, while still
 * signed in (`convex/account.ts`), then the account at Clerk, then what this device kept of it.
 * Clerk asks for a fresh code or password first when the sign-in is not recent. Afterwards
 * nobody is signed in, the viewer is on Live, and the frame says the account is gone.
 */
export type DeleteAccount = () => Promise<void>;

/** Which of the two steps failed: Kiming's store is not cleared, or the account is still there. */
export class DeleteFailed extends Error {
  constructor(readonly step: "store" | "account") {
    super(step === "store" ? "Kiming's store was not cleared." : "Clerk kept the account.");
  }
}

function useClerkDeleteAccount(): DeleteAccount {
  const clerk = useClerk();
  const { user } = useUser();
  const erase = useMutation(api.account.erase);
  const remove = useReverification(async () => {
    await user?.delete();
  });
  return useCallback(async () => {
    if (!user) throw new DeleteFailed("account");
    const id = user.id;
    try {
      await erase({});
    } catch {
      throw new DeleteFailed("store");
    }
    try {
      await remove();
    } catch {
      throw new DeleteFailed("account");
    }
    forgetDevice(id);
    sayFarewell();
    // As Clerk's own form does after a deletion: no session, and back to the start.
    await clerk.setActive({ session: null, redirectUrl: "/" });
  }, [clerk, user, erase, remove]);
}

/** Deletes the account; null where there are no accounts. */
export const useDeleteAccount: () => DeleteAccount | null = accounts
  ? useClerkDeleteAccount
  : () => null;

/**
 * What this device kept of the account: the copy of its marks, the lists that were carried into
 * it on the first sign-in, and the note that they were. The device's own look and time stay.
 */
function forgetDevice(id: string) {
  keepAccountCopy(null);
  forgetDeviceFollows();
  forgetDeviceMarks();
  try {
    localStorage.removeItem(`bearing.carried.${id}`);
    localStorage.removeItem(`bearing.carried.later.${id}`);
  } catch {
    // Storage unavailable: nothing was kept in it.
  }
}

/** Set once an account has been deleted, until the frame has said so. */
const FAREWELL = "bearing.farewell";

const farewellListeners = new Set<() => void>();

let farewell = (() => {
  try {
    return sessionStorage.getItem(FAREWELL) === "1";
  } catch {
    return false;
  }
})();

function setFarewell(next: boolean) {
  farewell = next;
  try {
    if (next) sessionStorage.setItem(FAREWELL, "1");
    else sessionStorage.removeItem(FAREWELL);
  } catch {
    // Kept for this page only.
  }
  for (const l of farewellListeners) l();
}

function sayFarewell() {
  setFarewell(true);
}

/** Whether to say that the account was deleted, and the way to stop saying it. */
export function useFarewell(): [boolean, () => void] {
  const shown = useSyncExternalStore(
    (l) => {
      farewellListeners.add(l);
      return () => farewellListeners.delete(l);
    },
    () => farewell,
    () => false,
  );
  return [shown, useCallback(() => setFarewell(false), [])];
}
