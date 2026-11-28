import type { Follow } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowLeftRight, Bell, BellOff, BellRing, Clock3, Radio, Trophy } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type Alerts, type Switches, useAlerts, useDevice } from "../lib/alerts";
import { useFollow } from "../lib/world";
import { usePlaced } from "./calendar";
import { useDismiss } from "./ui";

/**
 * The alerts a follow can send, in the order they come. Roster moves are for teams and players
 * only (`teams`), and come once a day.
 */
export const KINDS = [
  { key: "soon", label: "Starts soon", line: "15 minutes before", Icon: Clock3 },
  { key: "live", label: "Live now", line: "As it begins", Icon: Radio },
  { key: "result", label: "Result", line: "Gives the score away", Icon: Trophy },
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

/**
 * A bell beside a followed thing's star, which opens its three switches in the same pane of
 * glass as the calendar's. Shown only for what the account itself follows, while it is signed
 * in and the deployment sends alerts.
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
  if (!alerts || !direct) return null;
  const s = alerts.of(follow);
  const any = s.soon || s.live || s.result || !!s.moves;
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
              {KINDS.filter(
                (k) => !("teams" in k) || follow.kind === "team" || follow.kind === "player",
              ).map(({ key, label, Icon }) => (
                <Switch
                  key={key}
                  role="menuitemcheckbox"
                  on={!!s[key]}
                  onClick={() => alerts.setFollow(follow, { ...s, [key]: !s[key] })}
                >
                  <Icon size={16} aria-hidden />
                  {label}
                </Switch>
              ))}
              <ThisDevice alerts={alerts} close={close} />
            </div>,
            root,
          )
        : null}
    </>
  );
}
