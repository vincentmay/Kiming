import { Bell, BellRing } from "lucide-react";
import { useState } from "react";
import { useAccount } from "~/viewer/account/account";
import { type Alerts, useAlerts, useAlertsOffered, useDevice } from "~/viewer/alerts";
import { invite } from "~/viewer/invite";

/**
 * "Notify me" on a match's page: one match to hear about, as it begins and once it is over,
 * whatever the account follows. Following a game is interest and sends nothing, so this is
 * the way to hear about the one final of it that matters. Signed out, it asks for the account.
 */
export function MatchNotify({ matchId }: { matchId: string }) {
  const alerts = useAlerts();
  const account = useAccount();
  const offered = useAlertsOffered(account.state === "out");
  if (alerts) return <Notify alerts={alerts} matchId={matchId} />;
  if (account.state !== "out" || !offered) return null;
  return (
    <button type="button" className="bx-btn" data-k="quiet" onClick={() => invite("alerts")}>
      <Bell size={16} aria-hidden />
      Notify me
    </button>
  );
}

function Notify({ alerts, matchId }: { alerts: Alerts; matchId: string }) {
  const device = useDevice(alerts.publicKey);
  const on = alerts.asked(matchId);
  const kind = device.state.kind;
  const [failed, setFailed] = useState(false);
  // Asked on a device that does not take alerts yet: switched on in the same press.
  const toggle = () => {
    setFailed(false);
    alerts.setAsked(matchId, !on).catch(() => setFailed(true));
    if (!on && kind === "off") device.turnOn();
  };
  const line = failed
    ? "That did not work. The match may be over."
    : on && kind === "home-screen"
      ? "Add Kiming to your Home Screen to get it"
      : on && (kind === "denied" || kind === "unsupported")
        ? "This browser does not show alerts"
        : on
          ? "As it begins, and its result"
          : undefined;
  return (
    <button
      type="button"
      className="bx-btn"
      data-k="quiet"
      aria-pressed={on}
      title={line}
      onClick={toggle}
    >
      {on ? <BellRing size={16} aria-hidden /> : <Bell size={16} aria-hidden />}
      {failed ? "Try again" : on ? "Notifying you" : "Notify me"}
    </button>
  );
}

export function readSent(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeSent(key: string, value: boolean) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Not remembered: the next look sends it again, which is still right.
  }
}
