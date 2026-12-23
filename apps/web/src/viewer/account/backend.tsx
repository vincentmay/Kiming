import { ClerkProvider, useAuth } from "@clerk/react";
import { ConvexProvider } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import type { ReactNode } from "react";
import { clerkKey, convex } from "~/data/backend";
import { accounts } from "./accounts";
import { useClerkLook, WORDS } from "./clerk-look";
import { CarryOver } from "./follows";

/** Moves the app to an address, the way its own links do. */
type Navigate = (to: string, replace: boolean) => void;

function WithClerk({ children, navigate }: { children: ReactNode; navigate?: Navigate }) {
  const appearance = useClerkLook();
  // Clerk's own moves (after signing in, say) go through the app's router, not a reload.
  const move = (replace: boolean) => (to: string) => {
    const url = new URL(to, window.location.href);
    if (url.origin !== window.location.origin || !navigate) window.location.assign(url.href);
    else navigate(url.pathname + url.search + url.hash, replace);
  };
  return (
    <ClerkProvider
      publishableKey={clerkKey!}
      afterSignOutUrl="/"
      appearance={appearance}
      localization={WORDS}
      {...(navigate ? { routerPush: move(false), routerReplace: move(true) } : {})}
    >
      <ConvexProviderWithClerk client={convex!} useAuth={useAuth}>
        <CarryOver />
        {children}
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}

/** Puts the backend, and accounts if there are any, around the app. */
export function Backend({ children, navigate }: { children: ReactNode; navigate?: Navigate }) {
  if (!convex) return <>{children}</>;
  if (!accounts) return <ConvexProvider client={convex}>{children}</ConvexProvider>;
  return <WithClerk navigate={navigate}>{children}</WithClerk>;
}
