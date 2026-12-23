import { Link } from "@tanstack/react-router";
import { LogIn, Share } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useAtlas } from "~/data/world/atlas";
import { kindsFor } from "~/parts/alerts/kinds";
import { HomeScreenSteps } from "~/parts/home-screen-steps";
import { Sheet } from "~/ui/sheet";
import { Switch } from "~/ui/switch";
import { type Alerts, type DeviceState, useDevice } from "~/viewer/alerts";
import { invite } from "~/viewer/invite";
import { Row } from "./row";

export const OF_FOLLOWED =
  "Of who and what you follow, and of My games. Hidden results show when you tap them.";

/** What hiding the scores of what one follows covers: nothing yet, for who follows nothing. */
export function OfFollowed() {
  if (useAtlas().world.follows.length) return OF_FOLLOWED;
  return (
    <>
      You follow nothing yet, so every score still shows.{" "}
      <Link to="/following">Choose what to follow</Link>
    </>
  );
}

/** Why this device cannot have alerts, where it cannot. */
function deviceLine(state: DeviceState, failed: boolean): ReactNode {
  switch (state.kind) {
    case "home-screen":
      return (
        <>
          On iPhone, add Kiming to the Home Screen first: <Share size={13} aria-label="Share" />{" "}
          then Add to Home Screen.
        </>
      );
    case "unsupported":
      return "This browser cannot show alerts.";
    case "denied":
      return "Blocked for Kiming in this browser's settings.";
    default:
      return failed ? "That did not work. Try again." : undefined;
  }
}

/** What each kind of follow sends by default. A game in My games sends nothing, so has no row. */
const GROUPS = [
  { group: "people", name: "Teams, players and organisations", kind: "team" },
  { group: "events", name: "Events", kind: "tournament" },
] as const;

/**
 * Alerts: this device on or off, and what each kind of follow sends until it is given switches
 * of its own on the Following page.
 */
export function YourAlerts({ alerts }: { alerts: Alerts }) {
  const device = useDevice(alerts.publicKey);
  const can = device.state.kind === "on" || device.state.kind === "off";
  const [showing, setShowing] = useState(false);
  return (
    <>
      <h2 className="bx-h2">Alerts</h2>
      <div className="bx-panel">
        <Row name="Alerts on this device" line={deviceLine(device.state, device.failed)}>
          {can ? (
            <Switch
              on={device.on}
              label="Alerts on this device"
              disabled={device.busy}
              onClick={device.on ? device.turnOff : device.turnOn}
            />
          ) : device.state.kind === "home-screen" ? (
            <button
              type="button"
              className="bx-btn"
              data-k="quiet"
              aria-haspopup="dialog"
              onClick={() => setShowing(true)}
            >
              Show me how
            </button>
          ) : null}
        </Row>
      </div>
      {GROUPS.map(({ group, name, kind }) => {
        const d = alerts.defaults[group];
        return (
          <div key={group}>
            <div className="bx-cap">{name}</div>
            <div className="bx-panel">
              {kindsFor(kind).map(({ key, label, line }) => {
                const held = key === "result" && alerts.hide === true;
                return (
                  <Row key={key} name={label} line={held ? "Off while you hide scores" : line}>
                    <Switch
                      on={!!d[key] && !held}
                      label={`${label}, ${name}`}
                      disabled={held}
                      onClick={() => alerts.setDefaults(group, { ...d, [key]: !d[key] })}
                    />
                  </Row>
                );
              })}
            </div>
          </div>
        );
      })}
      <Sheet
        open={showing}
        onClose={() => setShowing(false)}
        title="Alerts on iPhone"
        line="An iPhone sends alerts to sites on its Home Screen. Three taps put Kiming there."
      >
        <HomeScreenSteps />
      </Sheet>
    </>
  );
}

/**
 * Alerts, signed out: what they would be, dimmed, and what an account unlocks. A switch asks
 * for the account, naming alerts as the reason.
 */
export function AlertsSignedOut() {
  return (
    <>
      <h2 className="bx-h2">Alerts</h2>
      <div className="bx-panel">
        <Row
          name="Alerts come with an account"
          line="A message on this device when a team or player you follow goes live, with the result."
        >
          <Link
            to="/sign-in"
            search={{ from: "/settings", why: "alerts" }}
            className="bx-btn"
            data-k="quiet"
          >
            <LogIn size={16} aria-hidden />
            Sign in
          </Link>
        </Row>
        <div className="bx-set-dim">
          <Row name="Alerts on this device">
            <Switch on={false} label="Alerts on this device" onClick={() => invite("alerts")} />
          </Row>
          {kindsFor("team").map(({ key, label, line }) => (
            <Row key={key} name={label} line={line}>
              <Switch on={false} label={label} onClick={() => invite("alerts")} />
            </Row>
          ))}
        </div>
      </div>
    </>
  );
}
