import { Link, useRouterState } from "@tanstack/react-router";
import { BellRing, LogIn, Share, Star } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { accounts } from "~/viewer/account/backend";
import { type Alerts, useAlerts, useDevice } from "~/viewer/alerts";
import { type Reason, alertsOffered, dismiss, useAsked } from "~/viewer/invite";
import { HideScoresSync } from "~/parts/alerts/alerts";
import { Sheet } from "~/ui/sheet";

/**
 * The invitations of `viewer/invite.ts`, drawn: a small sheet that names why an account is worth
 * having right now and leads to signing in, never a page in the way; and, signed in, the offer
 * to switch alerts on for this device once something is followed. Mounted once, in the frame.
 */
export function Invitations() {
  const asked = useAsked();
  if (!accounts) return null;
  return (
    <>
      <Invitation reason={asked?.kind === "invite" ? asked.reason : null} />
      <AlertsOffer open={asked?.kind === "alerts"} />
      <HideScoresSync />
    </>
  );
}

const WORDS: Record<Reason, { title: string; line: string }> = {
  calendar: {
    title: "Your calendar, updated by itself",
    line: "Every match of what you follow in Apple Calendar, Google Calendar or Outlook, kept up to date. It comes with an account, which keeps what you follow.",
  },
  alerts: {
    title: "Alerts when your matches start",
    line: "A message on this device when a team or player you follow goes live, with the result and their roster moves. Alerts come with an account, which knows what you follow.",
  },
  sync: {
    title: "Keep these on every device",
    line: "What you follow lives in this browser for now. With an account it is the same on your phone and your computer, and stays when this browser forgets.",
  },
};

/** The picture on the sky at the head of the sheet, one for each reason. */
function Picture({ reason }: { reason: Reason }) {
  if (reason === "calendar") {
    const now = new Date();
    return (
      <span className="bx-inv-art" aria-hidden>
        <span className="bx-inv-glass">
          <span className="bx-inv-cal">
            <small>{now.toLocaleDateString("en", { month: "short" })}</small>
            <b>{now.getDate()}</b>
            <i>
              <span />
            </i>
          </span>
        </span>
      </span>
    );
  }
  if (reason === "alerts") return <Notification />;
  return (
    <span className="bx-inv-art" aria-hidden>
      <span className="bx-inv-glass" style={{ width: 150, borderRadius: 30 }}>
        <span className="bx-inv-devices">
          <span>
            <Star size={22} fill="currentColor" />
          </span>
          <span>
            <Star size={13} fill="currentColor" />
          </span>
        </span>
      </span>
    </span>
  );
}

/** A notification as a phone shows one: Kiming's mark, the match, the time. */
function Notification() {
  return (
    <span className="bx-inv-push" aria-hidden>
      <span>
        <img src="/favicon.svg" alt="" width={20} height={20} />
      </span>
      <span>
        <b>Starts in 15 minutes</b>
        <small>Your team's next match</small>
      </span>
    </span>
  );
}

/** The invitation to make an account, for a reason. Leads to signing in, and back here. */
function Invitation({ reason }: { reason: Reason | null }) {
  const here = useRouterState({ select: (s) => s.location.href });
  // The words stay while the sheet closes, so that it does not empty on its way out.
  const [shown, setShown] = useState<Reason>("sync");
  useEffect(() => {
    if (reason) setShown(reason);
  }, [reason]);
  const words = WORDS[reason ?? shown];
  return (
    <Sheet
      open={reason !== null}
      onClose={dismiss}
      title={words.title}
      line={words.line}
      sky={<Picture reason={reason ?? shown} />}
      className="bx-invite"
    >
      <div className="bx-sheet-go">
        <Link
          to="/sign-in"
          search={{ from: here, why: reason ?? shown }}
          className="bx-btn"
          data-k="main"
          onClick={dismiss}
        >
          <LogIn size={17} aria-hidden />
          Sign in or create an account
        </Link>
        <button type="button" className="bx-btn" data-k="quiet" onClick={dismiss}>
          Not now
        </button>
      </div>
      <p className="bx-sheet-small">An email address is all it takes.</p>
    </Sheet>
  );
}

/**
 * Signed in, after something is followed: alerts for this device, once. On an iPhone that has
 * not added Kiming to its Home Screen, the steps to do that, drawn. Where this device cannot
 * have alerts, or has them already, nothing is offered.
 */
function AlertsOffer({ open }: { open: boolean }) {
  const alerts = useAlerts();
  // The account's alerts may still be on their way; without them in a moment, nothing is said.
  useEffect(() => {
    if (!open || alerts) return;
    const timer = setTimeout(dismiss, 5000);
    return () => clearTimeout(timer);
  }, [open, alerts]);
  // Drawn only while offered: this device's state is asked for then, and not on every page.
  if (!alerts || !open) return null;
  return <Offer open={open} alerts={alerts} />;
}

function Offer({ open, alerts }: { open: boolean; alerts: Alerts }) {
  const device = useDevice(alerts.publicKey);
  const kind = device.state.kind;
  const can = kind === "off" || kind === "home-screen";
  const known = kind !== "loading";
  useEffect(() => {
    if (!open || !known) return;
    // Offered once, whether it could be made here or not.
    alertsOffered();
    if (!can || device.on) dismiss();
  }, [open, known, can, device.on]);
  const home = kind === "home-screen";
  return (
    <Sheet
      open={open && known && can && !device.on}
      onClose={dismiss}
      title={home ? "Alerts on iPhone" : "Alerts on this device?"}
      line={
        home
          ? "An iPhone sends alerts to sites on its Home Screen. Three taps put Kiming there."
          : "A message when a team or player you follow goes live, with the result. Choose what each follow sends on Following."
      }
      sky={<Notification />}
      className="bx-invite"
    >
      {home ? (
        <>
          <HomeScreenSteps />
          <div className="bx-sheet-go">
            <button type="button" className="bx-btn" data-k="main" onClick={dismiss}>
              Done
            </button>
          </div>
        </>
      ) : (
        <div className="bx-sheet-go">
          <button
            type="button"
            className="bx-btn"
            data-k="main"
            disabled={device.busy}
            onClick={device.turnOn}
          >
            <BellRing size={17} aria-hidden />
            Turn on alerts
          </button>
          <button type="button" className="bx-btn" data-k="quiet" onClick={dismiss}>
            Not now
          </button>
          {device.failed ? <p className="bx-sheet-small">That did not work. Try again.</p> : null}
        </div>
      )}
    </Sheet>
  );
}

/** One step of adding Kiming to the Home Screen: a piece of the screen, and what to tap. */
function Step({ picture, children }: { picture: ReactNode; children: ReactNode }) {
  return (
    <li>
      <span className="bx-hs-pic" aria-hidden>
        {picture}
      </span>
      <b>{children}</b>
    </li>
  );
}

/**
 * Adding Kiming to an iPhone's Home Screen, the step alerts need there: Safari's Share button,
 * the line "Add to Home Screen" in its menu, and Kiming among the apps, each drawn as it looks.
 */
export function HomeScreenSteps() {
  return (
    <ol className="bx-hs">
      <Step
        picture={
          <span className="bx-hs-bar">
            <span>‹</span>
            <span>›</span>
            <span data-on="">
              <Share size={15} />
            </span>
            <span>□</span>
          </span>
        }
      >
        Tap Share in Safari
      </Step>
      <Step
        picture={
          <span className="bx-hs-menu">
            <span>Copy</span>
            <span data-on="">Add to Home Screen</span>
            <span>Add Bookmark</span>
          </span>
        }
      >
        Choose Add to Home Screen
      </Step>
      <Step
        picture={
          <span className="bx-hs-home">
            <span />
            <span />
            <span />
            <span />
            <span />
            <img src="/apple-touch-icon.png" alt="" />
            <span />
            <span />
          </span>
        }
      >
        Open Kiming from there, and turn alerts on
      </Step>
    </ol>
  );
}
