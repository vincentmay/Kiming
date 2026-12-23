import type { Follow } from "@bearing/domain";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import { accounts } from "~/viewer/account/backend";

/**
 * Alerts: push messages about what an account follows, on the devices it switches them on for
 * (`convex/alerts.ts`, `public/sw.js`). They exist only for a signed-in account, and only where
 * the deployment has keys for them; everywhere else these hooks give null and nothing is shown.
 */

export interface Switches {
  soon: boolean;
  live: boolean;
  result: boolean;
  /** A player joining or leaving a team followed, or a player followed moving. */
  moves?: boolean;
}

/** Which defaults a follow takes: teams, players and organisations, or events. */
export type Group = "people" | "events";

/** What a follow of a kind sends; null for a game, which is interest and sends nothing. */
export function groupOf(kind: Follow["kind"]): Group | null {
  return kind === "discipline" ? null : kind === "tournament" ? "events" : "people";
}

export interface Alerts {
  /** The key a device subscribes with. */
  publicKey: string;
  /** What a follow sends until it is given switches of its own, by kind. */
  defaults: Record<Group, Switches>;
  /**
   * The account hides scores: no result is sent, whatever the switches say. Null until one of
   * its devices has said (`HideScoresSync`); results are held back until then.
   */
  hide: boolean | null;
  /** A follow's switches; null for a game. */
  of: (f: Follow) => Switches | null;
  setDefaults: (group: Group, s: Switches) => void;
  setFollow: (f: Follow, s: Switches) => void;
  setHide: (hide: boolean) => Promise<void>;
  /** Whether the account asked for this one match ("Notify me"). */
  asked: (matchId: string) => boolean;
  /** Rejects when the server refuses: the match is over, or not known to it. */
  setAsked: (matchId: string, on: boolean) => Promise<void>;
}

function useSignedInAlerts(): Alerts | null {
  const { isAuthenticated } = useConvexAuth();
  const setup = useQuery(api.alerts.setup, isAuthenticated ? {} : "skip");
  // A switch answers at once; the server confirms a moment later.
  const setDefaults = useMutation(api.alerts.setDefaults).withOptimisticUpdate(
    (store, { group, switches }) => {
      const now = store.getQuery(api.alerts.setup, {});
      if (now)
        store.setQuery(
          api.alerts.setup,
          {},
          { ...now, defaults: { ...now.defaults, [group]: switches } },
        );
    },
  );
  const setHide = useMutation(api.alerts.setHide).withOptimisticUpdate((store, { hide }) => {
    const now = store.getQuery(api.alerts.setup, {});
    if (now) store.setQuery(api.alerts.setup, {}, { ...now, defaults: { ...now.defaults, hide } });
  });
  const setFollow = useMutation(api.alerts.setFollow).withOptimisticUpdate(
    (store, { follow, switches }) => {
      const now = store.getQuery(api.alerts.setup, {});
      if (!now) return;
      const others = now.follows.filter((x) => !(x.kind === follow.kind && x.id === follow.id));
      store.setQuery(
        api.alerts.setup,
        {},
        { ...now, follows: [...others, { kind: follow.kind, id: follow.id, ...switches }] },
      );
    },
  );
  const setNotify = useMutation(api.alerts.setNotify).withOptimisticUpdate(
    (store, { match, on }) => {
      const now = store.getQuery(api.alerts.setup, {});
      if (!now) return;
      const others = now.matches.filter((m) => m !== match);
      store.setQuery(api.alerts.setup, {}, { ...now, matches: on ? [...others, match] : others });
    },
  );
  if (!isAuthenticated || !setup) return null;
  const { people, events, hide } = setup.defaults;
  return {
    publicKey: setup.publicKey,
    defaults: { people, events },
    hide,
    of: (f) => {
      const group = groupOf(f.kind);
      if (!group) return null;
      const own = setup.follows.find((x) => x.kind === f.kind && x.id === f.id);
      return own
        ? { soon: own.soon, live: own.live, result: own.result, moves: own.moves ?? false }
        : setup.defaults[group];
    },
    setDefaults: (group, switches) => void setDefaults({ group, switches }),
    setFollow: (follow, switches) => void setFollow({ follow, switches }),
    setHide: async (next) => {
      if (next !== hide) await setHide({ hide: next });
    },
    asked: (id) => setup.matches.includes(id),
    setAsked: async (match, on) => {
      await setNotify({ match, on });
    },
  };
}

/** The signed-in account's alerts; null without accounts, without keys, or when signed out. */
export const useAlerts: () => Alerts | null = accounts ? useSignedInAlerts : () => null;

function useDeploymentAlerts(ask: boolean): boolean {
  return useQuery(api.alerts.offered, ask ? {} : "skip") === true;
}

/**
 * Whether this deployment sends alerts at all, for someone not signed in (`ask`); false while it
 * is asked and without accounts.
 */
export const useAlertsOffered: (ask: boolean) => boolean = accounts
  ? useDeploymentAlerts
  : () => false;

// ---------------------------------------------------------------------------------------------
// This device

export type DeviceState =
  | { kind: "loading" }
  /** An iPhone or iPad in Safari, not opened from the Home Screen: push needs that first. */
  | { kind: "home-screen" }
  | { kind: "unsupported" }
  | { kind: "denied" }
  | { kind: "off" }
  | { kind: "on"; endpoint: string };

const appleHandheld = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Opened from the Home Screen, or installed elsewhere, and not in a browser's tab. */
const standalone = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const supported = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function bytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** The service worker that shows the alerts. Registered only once someone asks for alerts. */
const register = () => navigator.serviceWorker.register("/sw.js", { scope: "/" });

export interface Device {
  state: DeviceState;
  /** On for this account: the browser has a subscription, and the server has it for this account. */
  on: boolean;
  busy: boolean;
  failed: boolean;
  turnOn: () => void;
  turnOff: () => void;
}

/** Whether this device gets the account's alerts, and the way to switch it. */
export function useDevice(publicKey: string): Device {
  const [state, setState] = useState<DeviceState>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const subscribe = useMutation(api.alerts.subscribe);
  const unsubscribe = useMutation(api.alerts.unsubscribe);

  const refresh = useCallback(async () => {
    if (!supported())
      return setState({ kind: appleHandheld() && !standalone() ? "home-screen" : "unsupported" });
    if (Notification.permission === "denied") return setState({ kind: "denied" });
    const worker = await navigator.serviceWorker.getRegistration("/");
    const existing = await worker?.pushManager.getSubscription();
    setState(existing ? { kind: "on", endpoint: existing.endpoint } : { kind: "off" });
  }, []);
  useEffect(() => {
    void refresh().catch(() => setState({ kind: "unsupported" }));
  }, [refresh]);

  // The browser may still hold a subscription that the server forgot, or that another account
  // made on this device: then it counts as off here.
  const known = useQuery(
    api.alerts.device,
    state.kind === "on" ? { endpoint: state.endpoint } : "skip",
  );

  const run = (work: () => Promise<unknown>) => () => {
    setBusy(true);
    setFailed(false);
    void work()
      .catch(() => setFailed(true))
      .then(refresh)
      .finally(() => setBusy(false));
  };

  return {
    state,
    on: state.kind === "on" && known === true,
    busy,
    failed,
    turnOn: run(async () => {
      // Asked within the tap itself: Safari allows the question only there.
      if ((await Notification.requestPermission()) !== "granted") return;
      const worker = await register();
      await navigator.serviceWorker.ready;
      // A subscription made with another key cannot be used; it is started over.
      const old = await worker.pushManager.getSubscription();
      if (old) await old.unsubscribe();
      const subscription = await worker.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: bytes(publicKey),
      });
      const keys = subscription.toJSON().keys;
      await subscribe({
        endpoint: subscription.endpoint,
        p256dh: keys?.p256dh ?? "",
        auth: keys?.auth ?? "",
      });
    }),
    turnOff: run(async () => {
      const worker = await navigator.serviceWorker.getRegistration("/");
      const subscription = await worker?.pushManager.getSubscription();
      if (!subscription) return;
      await unsubscribe({ endpoint: subscription.endpoint });
      await subscription.unsubscribe();
    }),
  };
}
