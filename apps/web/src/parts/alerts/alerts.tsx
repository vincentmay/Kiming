import type { Follow } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowLeftRight, Bell, BellOff, BellRing, Clock3, Radio, Trophy } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAccount } from "~/viewer/account/account";
import {
  type Alerts,
  type Switches,
  useAlerts,
  useAlertsOffered,
  useDevice,
} from "~/viewer/alerts";
import { invite } from "~/viewer/invite";
import { usePrefs } from "~/viewer/prefs";
import { useFollow } from "~/data/world/atlas";
import { usePlaced } from "./calendar";
import { useDismiss } from "~/ui/dismiss";

/**
 * The alerts a follow can send, in the order they come. Roster moves are for teams, players and
 * organisations only (`teams`), and come once a day.
 */
export const KINDS = [
  { key: "soon", label: "Starts soon", line: "15 minutes before, a second alert", Icon: Clock3 },
  { key: "live", label: "Live now", line: "As it begins", Icon: Radio },
  { key: "result", label: "Result", line: "Not while you hide scores", Icon: Trophy },
  {
    key: "moves",
    label: "Roster moves",
    line: "Who joins and who leaves",
    Icon: ArrowLeftRight,
    teams: true,
  },
] as const satisfies readonly {
  key: keyof Switches;
  label: string;
  line: string;
  Icon: typeof Bell;
  teams?: boolean;
}[];

/** On or off, drawn as the switches beside the chess board are. */
export function Switch({
  on,
  label,
  onClick,
  disabled,
  role = "switch",
  children,
}: {
  on: boolean;
  /** Its name, where the words beside it are not inside it. */
  label?: string;
  onClick: () => void;
  disabled?: boolean;
  role?: "switch" | "menuitemcheckbox";
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      className="bx-switch"
      role={role}
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
      <i />
    </button>
  );
}

/** What the pane says about this device, when it does not get the alerts. */
function ThisDevice({ alerts, close }: { alerts: Alerts; close: () => void }) {
  const device = useDevice(alerts.publicKey);
  if (device.state.kind === "loading" || device.on) return null;
  return (
    <Link to="/settings" role="menuitem" onClick={close}>
      <BellRing size={16} aria-hidden />
      Switch on for this device
    </Link>
  );
}

/** The switches a follow of this kind has: roster moves only where there is a roster. */
export function kindsFor(kind: Follow["kind"]) {
  return KINDS.filter(
    (k) => !("teams" in k) || kind === "team" || kind === "player" || kind === "organization",
  );
}

/**
 * A bell beside a followed thing's star, which opens its switches in the same pane of glass as
 * the calendar's. Shown only for what the account itself follows, while it is signed in and the
 * deployment sends alerts; never for a game in My games, which sends nothing.
 */
export function FollowAlerts({ follow, name }: { follow: Follow; name: string }) {
  const alerts = useAlerts();
  const [direct] = useFollow(follow);
  const [open, setOpen] = useState(false);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useDismiss(open, close, [button, menu]);
  const shown = open && alerts !== null && direct;
  usePlaced(shown, button, menu);
  const s = alerts?.of(follow);
  if (!alerts || !direct || !s) return null;
  const any = s.soon || s.live || (s.result && alerts.hide === false) || !!s.moves;
  return (
    <>
      <button
        ref={button}
        type="button"
        className="bx-star"
        aria-haspopup="menu"
        aria-expanded={shown}
        aria-label={`Alerts for ${name}`}
        title="Alerts"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          // The pane goes into the app's own frame, so that it is drawn in the app's colours.
          setRoot(event.currentTarget.closest<HTMLElement>(".bx") ?? document.body);
          setOpen(!open);
        }}
      >
        {any ? <Bell size={17} /> : <BellOff size={17} />}
      </button>
      {shown && root
        ? createPortal(
            <div ref={menu} className="bx-menu" role="menu" style={{ position: "fixed" }}>
              <div className="bx-menu-who">
                <span className="bx-menu-face" data-out="">
                  <Bell size={18} aria-hidden />
                </span>
                <span style={{ minWidth: 0 }}>
                  <b>{name}</b>
                  <span className="bx-sub">Alerts</span>
                </span>
              </div>
              {kindsFor(follow.kind).map(({ key, label, Icon }) => {
                // Scores are hidden: no result is sent, and the switch says why.
                const held = key === "result" && alerts.hide === true;
                return (
                  <Switch
                    key={key}
                    role="menuitemcheckbox"
                    on={!!s[key] && !held}
                    disabled={held}
                    onClick={() => alerts.setFollow(follow, { ...s, [key]: !s[key] })}
                  >
                    <Icon size={16} aria-hidden />
                    <span className="bx-menu-two">
                      {label}
                      {held ? <small>Off while you hide scores</small> : null}
                    </span>
                  </Switch>
                );
              })}
              <ThisDevice alerts={alerts} close={close} />
            </div>,
            root,
          )
        : null}
    </>
  );
}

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

const HIDE_SENT = "kiming.alerts.hide";

function readSent(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSent(key: string, value: boolean) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Not remembered: the next look sends it again, which is still right.
  }
}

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
