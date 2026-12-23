import { Link } from "@tanstack/react-router";
import { ChevronDown, LogIn, Settings as Gear, Share, UserRound } from "lucide-react";
import { type ReactNode, useContext, useState } from "react";
import { type Account, useAccount } from "~/viewer/account/account";
import { useDeleteAccount } from "~/viewer/account/delete";
import {
  type Alerts,
  type DeviceState,
  useAlerts,
  useAlertsOffered,
  useDevice,
} from "~/viewer/alerts";
import { reader } from "~/data/backend";
import { invite } from "~/viewer/invite";
import {
  BOARDS,
  type BoardStyle,
  PIECES,
  type PieceSet,
  type Prefs,
  setPrefs,
  usePrefs,
} from "~/viewer/prefs";
import { pinned, useMinute } from "~/data/clock";
import { useAtlas } from "~/data/world/atlas";
import { Switch } from "~/ui/switch";
import { kindsFor } from "~/parts/alerts/kinds";
import { DeleteAccountRow } from "./delete-account";
import { HomeScreenSteps } from "~/parts/home-screen-steps";
import { SCORES, TEAMS } from "~/viewer/hiding-choices";
import { LegalLinks } from "~/screens/legal/legal";
import { Sheet } from "~/ui/sheet";
import { Back, NoData } from "~/parts/back";
import { CardSky } from "~/ui/sky/sky";
import { useTimes } from "~/view/time";
import { Segmented } from "~/ui/segmented";
import { TopCard } from "~/ui/sky/top-card";

const THEMES = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const satisfies readonly { value: Prefs["theme"]; label: string }[];

const HOURS = [
  { value: "auto", label: "System" },
  { value: "24", label: "24 hours" },
  { value: "12", label: "12 hours" },
] as const satisfies readonly { value: Prefs["hours"]; label: string }[];

const PIECE_NAMES: Record<PieceSet, string> = {
  mpchess: "Modern",
  cburnett: "Classic",
  merida: "Merida",
};
const PIECE_SETS = PIECES.map((value) => ({ value, label: PIECE_NAMES[value] }));

const BOARD_NAMES: Record<BoardStyle, string> = {
  indigo: "Indigo",
  ink: "Ink",
  slate: "Slate",
  green: "Green",
  walnut: "Walnut",
};

function zones(): string[] {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return [];
  }
}

const OF_FOLLOWED =
  "Of who and what you follow, and of My games. Hidden results show when you tap them.";

/** What hiding the scores of what one follows covers: nothing yet, for who follows nothing. */
function OfFollowed() {
  if (useAtlas().world.follows.length) return OF_FOLLOWED;
  return (
    <>
      You follow nothing yet, so every score still shows.{" "}
      <Link to="/following">Choose what to follow</Link>
    </>
  );
}

/** One setting: its name, a line under it only where the control does not say it, the control. */
function Row({ name, line, children }: { name: string; line?: ReactNode; children: ReactNode }) {
  return (
    <div className="bx-set-row">
      <div>
        <b>{name}</b>
        {line ? <span>{line}</span> : null}
      </div>
      {children}
    </div>
  );
}

/** The viewer in the top card: their picture or initial, a figure, or a gear with no accounts. */
function Face({ account }: { account: Account }) {
  if (account.state === "in") {
    return (
      <span className="bx-set-av">
        {account.image ? (
          <img src={account.image} alt="" />
        ) : (
          <b aria-hidden>{(account.name ?? account.email ?? "?").slice(0, 1).toUpperCase()}</b>
        )}
      </span>
    );
  }
  return (
    <span className="bx-set-av" aria-hidden>
      {account.state === "none" ? <Gear size={30} /> : <UserRound size={30} />}
    </span>
  );
}

function who(account: Account): string {
  switch (account.state) {
    case "in": {
      const name = account.name ?? account.email ?? "you";
      const mail = account.email && account.email !== name ? ` (${account.email})` : "";
      return `Signed in as ${name}${mail}. What you follow is the same on every device.`;
    }
    case "out":
      return "Not signed in. What you follow is kept on this device; signing in keeps it the same on every device.";
    case "none":
      return "What you follow is kept on this device. Kiming runs here without accounts, so there are no alerts or calendar feed; a match page adds that one match to your calendar.";
    default:
      return "Looking for your account.";
  }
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
function YourAlerts({ alerts }: { alerts: Alerts }) {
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
function AlertsSignedOut() {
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

/**
 * Appearance and time, which stay on this device, and what the account holds besides its
 * follows: its alerts. (Its calendar is on the Schedule, behind Subscribe, and only there.)
 */
export function Settings() {
  const prefs = usePrefs();
  const bare = useContext(NoData);
  const times = useTimes();
  const now = useMinute();
  const account = useAccount();
  const remove = useDeleteAccount();
  const alerts = useAlerts();
  const offered = useAlertsOffered(account.state === "out");
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <div className="bx-page-set bx-set">
      <Back />

      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <Face account={account} />
            <div>
              <h1>Settings</h1>
              <p>{who(account)}</p>
            </div>
            {account.state === "in" ? (
              <div className="bx-eh-acts">
                <button type="button" className="bx-btn" data-k="quiet" onClick={account.manage}>
                  Manage account
                </button>
                <button type="button" className="bx-btn" data-k="quiet" onClick={account.signOut}>
                  Sign out
                </button>
              </div>
            ) : account.state === "out" ? (
              <div className="bx-eh-acts">
                <Link to="/sign-in" search={{ from: "/settings" }} className="bx-btn" data-k="main">
                  <LogIn size={16} aria-hidden />
                  Sign in or create an account
                </Link>
              </div>
            ) : null}
          </div>
        </div>
      </TopCard>

      <h2 className="bx-h2">Look</h2>
      <div className="bx-panel">
        <Row name="Appearance">
          <Segmented
            options={THEMES}
            value={prefs.theme}
            onChange={(theme) => setPrefs({ theme })}
            label="Appearance"
          />
        </Row>
      </div>

      <h2 className="bx-h2" id="scores">
        Scores
      </h2>
      <div className="bx-panel">
        <Row
          name="Hide scores"
          line={
            prefs.scores !== "followed" ? (
              "Hidden results show when you tap them."
            ) : bare ? (
              OF_FOLLOWED
            ) : (
              <OfFollowed />
            )
          }
        >
          <Segmented
            options={SCORES}
            value={prefs.scores}
            onChange={(scores) => setPrefs({ scores })}
            label="Hide scores"
          />
        </Row>
        {prefs.scores === "off" ? null : (
          <Row
            name="Hide teams too"
            line="A later round says “Vitality or NAVI” until you show it. The first round of a bracket and the pairings of a Swiss stage still name their teams."
          >
            <Segmented
              options={TEAMS}
              value={prefs.teams ? "on" : "off"}
              onChange={(teams) => setPrefs({ teams: teams === "on" })}
              label="Hide teams too"
            />
          </Row>
        )}
      </div>

      <h2 className="bx-h2">Time</h2>
      <div className="bx-panel">
        <Row
          name="Clock"
          line={`It is ${times.clock(now)} on ${times.date(now)}${times.zone ? ` (${times.zone})` : ""}.`}
        >
          <Segmented
            options={HOURS}
            value={prefs.hours}
            onChange={(hours) => setPrefs({ hours })}
            label="Clock"
          />
        </Row>
        <Row name="Time zone">
          <label className="bx-set-sel">
            <span className="bx-only">Time zone</span>
            <select
              value={prefs.zone ?? ""}
              onChange={(e) => setPrefs({ zone: e.target.value || null })}
            >
              <option value="">This device ({device})</option>
              {zones().map((z) => (
                <option key={z} value={z}>
                  {z.replaceAll("_", " ")}
                </option>
              ))}
            </select>
            <ChevronDown size={16} aria-hidden />
          </label>
        </Row>
      </div>

      {alerts ? <YourAlerts alerts={alerts} /> : offered ? <AlertsSignedOut /> : null}

      <h2 className="bx-h2">Chess</h2>
      <div className="bx-panel">
        <Row
          name="Pieces"
          line={
            <span className="bx-set-men" data-board={prefs.board} aria-hidden>
              {["wK", "wQ", "wN", "bB", "bP"].map((man) => (
                <img key={man} src={`/chessmen/${prefs.pieces}/${man}.svg`} alt="" />
              ))}
            </span>
          }
        >
          <Segmented
            options={PIECE_SETS}
            value={prefs.pieces}
            onChange={(pieces) => setPrefs({ pieces })}
            label="Pieces"
          />
        </Row>
        <Row name="Board" line={BOARD_NAMES[prefs.board]}>
          <div className="bx-set-sws" role="group" aria-label="Board">
            {BOARDS.map((name) => (
              <button
                key={name}
                type="button"
                data-board={name}
                aria-pressed={prefs.board === name}
                aria-label={BOARD_NAMES[name]}
                title={BOARD_NAMES[name]}
                onClick={() => setPrefs({ board: name })}
              />
            ))}
          </div>
        </Row>
      </div>

      <h2 className="bx-h2">About Kiming</h2>
      <div className="bx-panel bx-set-text">
        {pinned() ? (
          <p>
            Kiming is running on sample data: real names, fictional events and generated results.
            The live matches are played forward faster than real time so that there is something to
            follow.{" "}
            {reader
              ? "The sample is kept on the server, so every open screen sees the same moment."
              : "The sample is kept in this browser and starts again when the page is reloaded."}
          </p>
        ) : (
          <p>
            What Kiming shows is real, and comes from those who publish it: schedules, results and
            line-ups from PandaScore; the inside of League of Legends games from lolesports.com and
            Leaguepedia (CC BY-SA 3.0); chess from Lichess broadcasts; the Counter-Strike ranking
            from Valve. Every match and event names its sources and when they were last asked, at
            the foot of its page.
          </p>
        )}
        {account.state === "none" ? null : (
          <p>
            An account holds an email address and the list of what you follow, with the matches
            whose hidden score you revealed, the address of your calendar once you ask for one and
            the devices you switch alerts on for; nothing else. The other settings on this page stay
            on this device.
          </p>
        )}
      </div>

      <h2 className="bx-h2">Privacy</h2>
      <LegalLinks />

      {account.state === "in" && remove ? <DeleteAccountRow remove={remove} /> : null}
    </div>
  );
}
