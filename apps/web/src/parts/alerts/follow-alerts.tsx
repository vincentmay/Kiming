import { Link } from "@tanstack/react-router";
import { Bell, BellOff, BellRing } from "lucide-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Follow } from "@bearing/domain";
import { useFollow } from "~/data/world/atlas";
import { useDismiss } from "~/ui/dismiss";
import { usePlaced } from "~/ui/placed";
import { Switch } from "~/ui/switch";
import { type Alerts, useAlerts, useDevice } from "~/viewer/alerts";
import { kindsFor } from "./kinds";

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
