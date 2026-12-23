import { useClerk, useUser } from "@clerk/react";
import { accounts } from "./accounts";

export interface Account {
  /** "none": this copy of Bearing has no accounts. */
  state: "none" | "loading" | "out" | "in";
  email?: string;
  /** What to call the viewer, and their own picture if they have set one. */
  name?: string;
  image?: string;
  signOut: () => void;
  manage: () => void;
}

const NO_ACCOUNTS: Account = {
  state: "none",
  signOut: () => {},
  manage: () => {},
};

function useClerkAccount(): Account {
  const clerk = useClerk();
  const { isLoaded, isSignedIn, user } = useUser();
  return {
    state: !isLoaded ? "loading" : isSignedIn ? "in" : "out",
    email: user?.primaryEmailAddress?.emailAddress,
    name: user?.firstName ?? user?.username ?? user?.primaryEmailAddress?.emailAddress,
    image: user?.hasImage ? user.imageUrl : undefined,
    signOut: () => void clerk.signOut(),
    manage: () => clerk.openUserProfile(),
  };
}

/** Who is signed in, for the Settings screen. */
export const useAccount: () => Account = accounts ? useClerkAccount : () => NO_ACCOUNTS;
