import type { Follow, Mark } from "@bearing/domain";
import { ClerkProvider, SignIn, useAuth, useClerk, useReverification, useUser } from "@clerk/react";
import { ConvexProvider, useConvexAuth, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { api } from "../../convex/_generated/api";
import { clerkKey, convex } from "./backend";
import { forgetDeviceFollows, setGameMinor, storedFollows, toggleFollow } from "./follows";
import {
  accountCopy,
  forgetDeviceMarks,
  keepAccountCopy,
  removeDeviceMark,
  same,
  setDeviceMark,
  storedMarks,
} from "./later";
import { usePrefs } from "./prefs";

/**
 * Accounts: optional, through Clerk, with follows kept in Convex. The app is fully usable
 * without one; then follows stay on the device. Signing in adds sync and is never a wall.
 *
 * Whether accounts exist at all is decided when the app is built (a Clerk key and a Convex
 * address are both configured), so each hook below is chosen once, here, and not on every call.
 */
export const accounts = clerkKey !== null;

const DARK = "(prefers-color-scheme: dark)";

/**
 * The ways in beside the email code, in the order they are offered: Google, Discord, Twitch.
 * Clerk shows those its instance has switched on, by itself, side by side in one row, but in
 * the order of their names; each is put in its place here. One switched off in Clerk is simply
 * not there.
 */
const SOCIAL_ORDER = ["google", "discord", "twitch"] as const;

const socialOrder = Object.fromEntries(
  SOCIAL_ORDER.flatMap((name, i) => [
    [`socialButtonsBlockButton__${name}`, { order: i + 1 }],
    [`socialButtonsIconButton__${name}`, { order: i + 1 }],
  ]),
);

/**
 * Clerk's screens, restyled to Kiming everywhere they appear (signing in, making an account and
 * its codes, the profile): Zalando Sans, the indigo accent, black and white grounds, round
 * buttons, rows like the Settings page's, glass behind the profile. Told by Clerk's own
 * variables and element names alone, never by its inner structure, which may change under it:
 * the "simple" theme leaves out Clerk's own sheens and shadows, so nothing has to undo them.
 */
const FACE = '"Zalando Sans Variable", system-ui, sans-serif';

/** Where the ways in stand: above the email field, each as a button with its name. */
const OPTIONS = {
  socialButtonsPlacement: "top",
  socialButtonsVariant: "blockButton",
} as const;

function useClerkLook() {
  const { theme } = usePrefs();
  const dark = theme === "dark" || (theme === "system" && window.matchMedia(DARK).matches);
  const ink = dark ? "#ffffff" : "#020307";
  const ink2 = dark ? "#c1c4cc" : "#5a5d67";
  const surface = dark ? "#0d0d10" : "#ffffff";
  const sunk = dark ? "#1c1c21" : "#eeeef1";
  const hair = dark ? "rgb(255 255 255 / 0.12)" : "rgb(19 22 31 / 0.1)";
  const accent = dark ? "#9fb5fe" : "#3140d6";
  const shadow = dark ? "0 24px 60px -24px #000" : "0 24px 50px -28px rgb(5 15 47 / 0.45)";
  // A round button: the app's own shape for every press.
  const pill = { borderRadius: "999px", boxShadow: "none", textTransform: "none" } as const;
  return {
    theme: "simple",
    variables: {
      colorPrimary: accent,
      colorPrimaryForeground: dark ? "#020307" : "#ffffff",
      colorForeground: ink,
      colorMutedForeground: ink2,
      colorMuted: sunk,
      colorBackground: surface,
      colorInput: sunk,
      colorInputForeground: ink,
      colorNeutral: ink,
      colorBorder: hair,
      colorRing: accent,
      colorShadow: "transparent",
      colorModalBackdrop: "rgb(2 3 14 / 0.38)",
      colorDanger: dark ? "#ff8a80" : "#c62828",
      colorSuccess: dark ? "#9fb5fe" : "#3140d6",
      colorWarning: ink,
      fontFamily: FACE,
      fontFamilyButtons: FACE,
      fontSize: "14.5px",
      borderRadius: "15px",
    },
    elements: {
      // One card, with the hairline, shadow and corners of every other card.
      cardBox: { borderRadius: "28px", border: `1px solid ${hair}`, boxShadow: shadow },
      card: { boxShadow: "none", border: "0", background: surface },
      footer: { background: surface, backgroundImage: "none" },
      headerTitle: { fontWeight: 800, letterSpacing: "-0.03em", fontSize: "24px" },
      headerSubtitle: { color: ink2, fontWeight: 550 },
      formButtonPrimary: { ...pill, height: "46px", fontSize: "15px", fontWeight: 750 },
      formButtonReset: { ...pill, fontWeight: 700 },
      socialButtonsBlockButton: { ...pill, height: "44px", border: `1px solid ${hair}` },
      socialButtonsBlockButtonText: { fontWeight: 700 },
      ...socialOrder,
      formFieldLabel: { fontWeight: 650 },
      formFieldInput: { height: "44px", borderRadius: "15px", border: "0", boxShadow: "none" },
      otpCodeFieldInput: { borderRadius: "12px", border: "0", background: sunk },
      dividerLine: { background: hair },
      dividerText: { color: ink2 },
      footerActionLink: { color: accent, fontWeight: 700 },
      identityPreview: { borderRadius: "999px", border: `1px solid ${hair}` },
      // The profile: a sheet of glass over the page, its own menu on the left like Settings'.
      modalBackdrop: { backdropFilter: "blur(10px) saturate(1.2)" },
      modalContent: { borderRadius: "30px", boxShadow: shadow },
      modalCloseButton: { borderRadius: "999px", background: sunk, color: ink2 },
      navbar: { background: dark ? "#08080b" : "#f7f7f9", borderRight: `1px solid ${hair}` },
      navbarButton: { borderRadius: "999px", fontWeight: 650, color: ink2 },
      navbarButtonIcon: { color: "inherit" },
      navbarMobileMenuButton: { ...pill, fontWeight: 700 },
      navbarMobileMenuRow: { background: surface, borderBottom: `1px solid ${hair}` },
      scrollBox: { background: surface, boxShadow: "none", borderRadius: "0" },
      profilePage: { gap: "8px" },
      profileSection: { borderTop: `1px solid ${hair}`, padding: "18px 0" },
      profileSectionTitleText: { fontSize: "16px", fontWeight: 750, letterSpacing: "-0.01em" },
      profileSectionContent: { gap: "4px" },
      profileSectionItem: { borderRadius: "15px", padding: "6px 10px" },
      profileSectionPrimaryButton: { ...pill, fontWeight: 700 },
      menuButton: { borderRadius: "999px" },
      menuList: { borderRadius: "18px", border: `1px solid ${hair}`, boxShadow: shadow },
      menuItem: { borderRadius: "12px", fontWeight: 600 },
      badge: {
        borderRadius: "999px",
        background: dark ? "rgb(159 181 254 / 0.14)" : "#eef1fe",
        color: accent,
        fontWeight: 700,
        textTransform: "none",
        letterSpacing: "0",
      },
      avatarBox: { borderRadius: "50%" },
      actionCard: { borderRadius: "22px", border: `1px solid ${hair}`, boxShadow: "none" },
      accordionTriggerButton: { borderRadius: "15px", background: "transparent" },
      tableHead: { color: ink2 },
      selectButton: { borderRadius: "15px", background: sunk, border: "0" },
      selectOptionsContainer: { borderRadius: "15px", border: `1px solid ${hair}` },
      // Clerk's own "Delete account" would delete the account and leave what Kiming keeps for it;
      // Settings has Kiming's own, which deletes both (`useDeleteAccount`).
      profileSection__danger: { display: "none" },
      // A step that removes something, said plainly and in red, but drawn like every button.
      formButtonPrimary__danger: { ...pill, fontWeight: 750 },
      userButtonPopoverCard: {
        borderRadius: "22px",
        border: `1px solid ${hair}`,
        boxShadow: shadow,
      },
      userButtonPopoverActionButton: { borderRadius: "14px", fontWeight: 600 },
      userPreviewMainIdentifier: { fontWeight: 800 },
    },
    options: OPTIONS,
  } as const;
}

/**
 * Clerk's own words where they say less than ours: one form signs in or makes an account.
 * The rest stays as Clerk writes it.
 */
const WORDS = {
  signIn: {
    start: {
      title: "Sign in or create an account",
      titleCombined: "Sign in or create an account",
      subtitle: "Your email address is all it takes.",
      subtitleCombined: "Your email address is all it takes.",
    },
  },
};

/** Moves the app to an address, the way its own links do. */
export type Navigate = (to: string, replace: boolean) => void;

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

/**
 * Clerk's form on the sky: white on the dark, the one button white, no card around it, the ways
 * in as glass, the way the app's own buttons stand on the sky.
 */
const ON_SKY = {
  theme: "simple",
  variables: {
    colorPrimary: "#ffffff",
    colorPrimaryForeground: "#050f2f",
    colorForeground: "#ffffff",
    colorMutedForeground: "#e2e9ff",
    colorMuted: "rgba(5, 15, 47, 0.42)",
    colorBackground: "#050f2f",
    colorInput: "rgba(5, 15, 47, 0.42)",
    colorInputForeground: "#ffffff",
    colorNeutral: "#ffffff",
    colorBorder: "rgba(255, 255, 255, 0.28)",
    colorRing: "#ffffff",
    colorShadow: "transparent",
    colorDanger: "#ffb4ab",
    colorSuccess: "#ffffff",
    fontFamily: FACE,
    fontFamilyButtons: FACE,
    fontSize: "14.5px",
    borderRadius: "15px",
  },
  elements: {
    rootBox: { width: "100%" },
    // Clerk's box clips what is in it, and with no padding that would cut a field's focus ring
    // (the code's six boxes at their left and top): nothing here needs clipping.
    cardBox: {
      width: "100%",
      maxWidth: "100%",
      border: "0",
      borderRadius: "0",
      boxShadow: "none",
      background: "transparent",
      overflow: "visible",
    },
    card: { padding: "0", background: "transparent", boxShadow: "none", overflow: "visible" },
    otpCodeFieldInputs: { overflow: "visible" },
    otpCodeFieldInput: {
      borderRadius: "12px",
      border: "0",
      background: "rgba(5, 15, 47, 0.42)",
      boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.28)",
    },
    // Its title, small: the page's own sentence stands large beside it.
    headerTitle: { color: "#ffffff", fontSize: "20px", fontWeight: 800, letterSpacing: "-0.02em" },
    headerSubtitle: { color: "#e2e9ff", fontWeight: 550 },
    footer: { background: "transparent", backgroundImage: "none" },
    footerActionLink: { color: "#ffffff", fontWeight: 700 },
    formFieldLabel: { color: "#e2e9ff", fontWeight: 650 },
    formFieldInput: {
      height: "46px",
      borderRadius: "999px",
      border: "0",
      background: "rgba(5, 15, 47, 0.42)",
      boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.28)",
    },
    formButtonPrimary: {
      height: "46px",
      borderRadius: "999px",
      boxShadow: "none",
      textTransform: "none",
      fontSize: "15px",
      fontWeight: 750,
    },
    identityPreview: { borderRadius: "999px", border: "1px solid rgba(255, 255, 255, 0.28)" },
    // Glass on the sky, like the app's own buttons there: round, with the provider's name.
    socialButtonsBlockButton: {
      height: "46px",
      borderRadius: "999px",
      background: "rgba(5, 15, 47, 0.42)",
      border: "1px solid rgba(255, 255, 255, 0.28)",
      boxShadow: "none",
      color: "#ffffff",
    },
    socialButtonsBlockButtonText: { color: "#ffffff", fontWeight: 700 },
    ...socialOrder,
    dividerLine: { background: "rgba(255, 255, 255, 0.2)" },
    dividerText: { color: "#c3d1fe" },
  },
  options: OPTIONS,
} as const;

/**
 * Signing in or creating an account, in one form: an address that has no account yet gets one.
 * Afterwards the viewer goes back to `back`. `children` is shown under the form while it works.
 * Nothing at all where there are no accounts.
 */
export function SignInForm({ back, children }: { back: string; children?: ReactNode }) {
  if (!accounts) return null;
  return <ClerkSignIn back={back} note={children} />;
}

function ClerkSignIn({ back, note }: { back: string; note?: ReactNode }) {
  const clerk = useClerk();
  // When Clerk cannot be reached (no connection, or an address it does not serve) it stays
  // "loading" rather than failing; after a while that is said in words.
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 8000);
    return () => clearTimeout(timer);
  }, []);
  if (late && !clerk.loaded) {
    return (
      <p className="bx-si-failed" role="status">
        Signing in is not available right now. What you follow is kept on this device until it is.
      </p>
    );
  }
  return (
    <>
      <SignIn
        routing="hash"
        withSignUp
        fallbackRedirectUrl={back}
        signUpFallbackRedirectUrl={back}
        appearance={ON_SKY}
      />
      {note}
    </>
  );
}

/**
 * Follows and marks to watch later made on this device before signing in are carried into the
 * account the first time that account is used here. After that the account's lists count.
 */
function CarryOver() {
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

function useAccountSetMinor(): (id: string, minor: boolean) => void {
  const { isAuthenticated } = useConvexAuth();
  const setMinor = useMutation(api.follows.setMinor).withOptimisticUpdate(
    (store, { id, minor }) => {
      const list = store.getQuery(api.follows.list, {});
      if (!list) return;
      store.setQuery(
        api.follows.list,
        {},
        list.map((x) =>
          x.kind === "discipline" && x.id === id
            ? minor
              ? { ...x, minor: true }
              : { kind: x.kind, id: x.id }
            : x,
        ),
      );
    },
  );
  return useCallback(
    (id: string, minor: boolean) => {
      if (isAuthenticated) void setMinor({ id, minor });
      else setGameMinor(id, minor);
    },
    [isAuthenticated, setMinor],
  );
}

/**
 * A followed game with its events of tiers C and D too, or only its big ones: in the account
 * when signed in, on this device otherwise.
 */
export const useSetMinor: () => (id: string, minor: boolean) => void = accounts
  ? useAccountSetMinor
  : () => setGameMinor;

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

/** How marks to watch later are written: one thing kept, or let go of. */
export interface MarkWriter {
  set: (mark: Mark) => void;
  remove: (kind: Mark["kind"], id: string) => void;
}

const ON_DEVICE: MarkWriter = { set: setDeviceMark, remove: removeDeviceMark };

function useAccountMarkWriter(): MarkWriter {
  const { isAuthenticated } = useConvexAuth();
  // The page changes at once; the server confirms a moment later.
  const set = useMutation(api.watchLater.set).withOptimisticUpdate((store, { mark }) => {
    const list = store.getQuery(api.watchLater.list, {});
    if (list)
      store.setQuery(api.watchLater.list, {}, [...list.filter((m) => !same(m, mark)), mark]);
  });
  const remove = useMutation(api.watchLater.remove).withOptimisticUpdate((store, gone) => {
    const list = store.getQuery(api.watchLater.list, {});
    if (list)
      store.setQuery(
        api.watchLater.list,
        {},
        list.filter((m) => !same(m, gone)),
      );
  });
  return useMemo(
    () =>
      isAuthenticated
        ? { set: (mark) => void set({ mark }), remove: (kind, id) => void remove({ kind, id }) }
        : ON_DEVICE,
    [isAuthenticated, set, remove],
  );
}

/** Keep to watch later or let go: in the account when signed in, on this device otherwise. */
export const useMarkWriter: () => MarkWriter = accounts ? useAccountMarkWriter : () => ON_DEVICE;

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
