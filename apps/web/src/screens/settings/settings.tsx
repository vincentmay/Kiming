import "./settings.css";

import { Link } from "@tanstack/react-router";
import { ChevronDown, Settings as Gear, LogIn, UserRound } from "lucide-react";
import { useContext } from "react";
import { reader } from "~/data/backend";
import { pinned, useMinute } from "~/data/clock";
import { Back, NoData } from "~/parts/back";
import { LegalLinks } from "~/parts/legal-links";
import { Segmented } from "~/ui/segmented";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { useTimes } from "~/view/time";
import { type Account, useAccount } from "~/viewer/account/account";
import { useDeleteAccount } from "~/viewer/account/delete";
import { useAlerts, useAlertsOffered } from "~/viewer/alerts";
import { SCORES, TEAMS } from "~/viewer/hiding-choices";
import {
  BOARDS,
  type BoardStyle,
  PIECES,
  type PieceSet,
  type Prefs,
  setPrefs,
  usePrefs,
} from "~/viewer/prefs";
import { AlertsSignedOut, OF_FOLLOWED, OfFollowed, YourAlerts } from "./alerts";
import { DeleteAccountRow } from "./delete-account";
import { Row } from "./row";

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
