import { useEffect, useRef } from "react";
import { useAccount } from "~/viewer/account/account";
import { useAlerts } from "~/viewer/alerts";
import { usePrefs } from "~/viewer/prefs";
import { readSent, writeSent } from "./match-notify";

const HIDE_SENT = "kiming.alerts.hide";

/**
 * Hide scores is chosen on a device; the alerts are sent from the server, which has to know it
 * to hold results back. Kept per account on each device:
 * - the account has not said yet: this device says what it has;
 * - this device has not said for this account: it says only that it hides scores, so that a new
 *   browser with nothing chosen does not undo a choice made on another device;
 * - after that, whatever changes here is said.
 * What was said is remembered only once the server has it, so a failure is tried again.
 */
export function HideScoresSync() {
  const alerts = useAlerts();
  const account = useAccount();
  const { scores } = usePrefs();
  const hide = scores !== "off";
  const known = alerts ? alerts.hide : undefined;
  // A new function on every draw: kept aside, so that only what it says starts the effect.
  const setHide = useRef(alerts?.setHide);
  setHide.current = alerts?.setHide;
  const who = account.state === "in" ? (account.email ?? account.name ?? "in") : null;
  useEffect(() => {
    const send = setHide.current;
    if (!send || known === undefined || !who) return;
    const key = `${HIDE_SENT}:${who}`;
    const sent = readSent(key);
    if (sent === String(hide)) return;
    const say = known === null || sent !== null || hide;
    if (!say) return writeSent(key, hide);
    let live = true;
    send(hide)
      .then(() => {
        if (live) writeSent(key, hide);
      })
      .catch(() => {
        // Not said: tried again the next time this is drawn.
      });
    return () => {
      live = false;
    };
  }, [known, hide, who]);
  return null;
}
