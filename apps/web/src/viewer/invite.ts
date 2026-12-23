import { useSyncExternalStore } from "react";

/**
 * Invitations to make an account, at the moments an account is worth something, and never as a
 * wall: a small sheet that names the reason (`app/invitations.tsx`). One comes when the viewer
 * asks for something only an account keeps (their calendar, alerts), and one, once, when what
 * they follow on this device has grown to three things. A signed-in viewer is offered alerts
 * for this device once, after the first thing they follow.
 *
 * What was offered and put aside is remembered on this device.
 */

/** Why an account is asked for, which the sheet and the sign-in page say in words. */
export type Reason = "calendar" | "alerts" | "sync";

/** What is open: an invitation for a reason, or the offer of alerts on this device. */
export type Asked = { kind: "invite"; reason: Reason } | { kind: "alerts" } | null;

const DAY = 24 * 60 * 60 * 1000;
/** Put aside, the invitation that follows the third follow stays away at least this long. */
export const QUIET = 30 * DAY;
/** How many things followed on this device bring the invitation to keep them everywhere. */
export const ENOUGH = 3;

const SYNC_KEY = "bearing.invite.sync.v1";
const ALERTS_KEY = "bearing.offer.alerts.v1";

let asked: Asked = null;
/** An invitation waiting for the picks on screen to be done with (see `useInvitation`). */
let waiting: Asked = null;
const listeners = new Set<() => void>();

function set(next: Asked) {
  asked = next;
  for (const l of listeners) l();
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not remembered: the offer may come once more, which does no harm.
  }
}

/** Opens the invitation for a reason the viewer just asked for. */
export function invite(reason: Reason) {
  set({ kind: "invite", reason });
}

/** Closes whatever is open. The invitation to keep follows everywhere stays away a while. */
export function dismiss() {
  if (asked?.kind === "invite" && asked.reason === "sync") write(SYNC_KEY, String(Date.now()));
  set(null);
}

/** Whether the invitation that follows the third follow may come now: never put aside, or long ago. */
export function syncDue(now: number, aside: string | null): boolean {
  const at = aside === null ? Number.NaN : Number(aside);
  return !Number.isFinite(at) || now - at >= QUIET;
}

/**
 * Something was just followed: `count` things are followed now. Signed out, the third brings
 * the invitation to keep them on every device; signed in, the first brings the offer of alerts
 * on this device, if this device can have them and does not already (`alerts` says).
 */
export function noteFollow(count: number, signedIn: boolean) {
  if (asked) return;
  if (!signedIn) {
    if (count >= ENOUGH && syncDue(Date.now(), read(SYNC_KEY))) {
      // Set aside at once: the moment is this follow, not one later.
      write(SYNC_KEY, String(Date.now()));
      waiting = { kind: "invite", reason: "sync" };
      soon();
    }
    return;
  }
  if (read(ALERTS_KEY) === null) {
    waiting = { kind: "alerts" };
    soon();
  }
}

/** The offer of alerts was shown (or could not be made here): it does not come again. */
export function alertsOffered() {
  write(ALERTS_KEY, "1");
}

/** Whether the viewer is picking what to follow: the first visit's page of picks, or Following's. */
function picking(): boolean {
  return typeof document !== "undefined" && document.querySelector(".bx-pk") !== null;
}

let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * What is waiting comes out a moment after the follow, once the viewer is done picking: while a
 * page of picks is on screen a sheet over it would interrupt the very thing that brought it.
 */
function soon() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!waiting) return;
    if (asked || picking()) return soon();
    const next = waiting;
    waiting = null;
    set(next);
  }, 900);
}

export function useAsked(): Asked {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => asked,
    () => asked,
  );
}
