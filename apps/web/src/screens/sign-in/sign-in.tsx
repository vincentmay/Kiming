import "./sign-in.css";

import { Link } from "@tanstack/react-router";
import { X } from "lucide-react";
import { SignInForm } from "~/viewer/account/sign-in-form";
import { useAccount } from "~/viewer/account/account";
import type { Reason } from "~/viewer/invite";
import { useWide } from "~/ui/wide";
import { Logo } from "~/ui/logo";
import { SkyScene } from "~/ui/sky/sky";
import { GameIcon } from "~/parts/marks/game";

/** The page's sentence, for the feature the viewer came from. */
const HEADS: Record<Reason, string> = {
  calendar: "Your calendar, updated by itself.",
  alerts: "Know the moment they play.",
  sync: "Everything you follow, coming into view.",
};

/** What an account gives, said for the feature the viewer came from. */
const BECAUSE: Record<Reason, string> = {
  calendar:
    "Sign in for your calendar: every match of what you follow in Apple Calendar, Google Calendar or Outlook, updated by itself.",
  alerts: "Sign in for alerts: a message on this device when what you follow is about to start.",
  sync: "Sign in to keep your teams, players and events the same on every device.",
};

/**
 * Signing in (brand book §11): the whole sky at the viewer's hour, the one place inside the
 * product where the display size is used. The sentence stands large on the left and the form
 * sits beside it in a pane of dark glass; on a phone the words come first and the form under
 * them. Where signing in is not possible, the pane says so in place of the form.
 *
 * Reached from a feature (`why`), the page speaks of that feature, not only of every device.
 */
export function SignInPage({ back, why }: { back: string; why?: Reason }) {
  const account = useAccount();
  const wide = useWide();
  return (
    <div className="bx bx-signin bx-onsky bx-sin" data-theme="dark">
      {wide ? (
        <SkyScene width={1600} height={1000} horizon={0.94} stars={260} grain />
      ) : (
        <SkyScene width={800} height={1500} horizon={0.5} stars={160} grain />
      )}
      <header className="bx-sin-top">
        <Link to="/" className="bx-sin-logo" aria-label="Kiming: today">
          <Logo height={20} />
        </Link>
        {/* Where there is no form the pane has the way on itself. */}
        {account.state === "in" || account.state === "none" ? null : (
          <Link to={back} className="bx-sin-x" aria-label="Not now" title="Not now">
            <X size={20} />
          </Link>
        )}
      </header>
      <main className="bx-sin-main">
        <div className="bx-sin-words">
          <h1>{HEADS[why ?? "sync"]}</h1>
          {account.state === "out" || account.state === "loading" ? (
            <p>{BECAUSE[why ?? "sync"]}</p>
          ) : null}
        </div>
        <div className="bx-sin-pane">
          {account.state === "in" ? (
            <>
              <b>You're signed in</b>
              <p>
                {account.email ? `As ${account.email}. ` : ""}What you follow is the same on every
                device.
              </p>
              <Link to={back} className="bx-sin-go">
                Carry on
              </Link>
            </>
          ) : account.state === "none" ? (
            <>
              <b>Signing in is not available</b>
              <p>Kiming runs here without accounts. What you follow is kept on this device.</p>
              <Link to={back} className="bx-sin-go">
                Carry on
              </Link>
            </>
          ) : (
            <>
              <div className="bx-sin-form">
                <SignInForm back={back}>
                  <small>
                    No account yet? Enter your email, and one is made for you. How we handle your
                    data: our <Link to="/privacy">privacy policy</Link>.
                  </small>
                </SignInForm>
              </div>
              <Link to={back} className="bx-sin-alt">
                Not now, look around first
              </Link>
            </>
          )}
        </div>
      </main>
      <footer className="bx-sin-foot">
        {(
          [
            ["cs2", "Counter-Strike"],
            ["lol", "League of Legends"],
            ["valorant", "Valorant"],
            ["dota2", "Dota 2"],
            ["r6siege", "Rainbow Six Siege"],
            ["rocket-league", "Rocket League"],
            ["chess", "Chess"],
            ["trackmania", "Trackmania"],
          ] as const
        ).map(([id, game]) => (
          <span key={id}>
            <GameIcon game={id} size={14} />
            {game}
          </span>
        ))}
      </footer>
    </div>
  );
}
