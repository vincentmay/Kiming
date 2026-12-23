import { Link, useRouterState } from "@tanstack/react-router";
import { Contrast, LogIn, LogOut, Settings, UserRound } from "lucide-react";
import { useRef, useState } from "react";
import { useDismiss } from "~/ui/dismiss";
import { useAccount } from "~/viewer/account/account";
import { usePrefs } from "~/viewer/prefs";

/**
 * The way to the viewer's own corner: their picture or initial when signed in, a figure when
 * not, and a plain gear where there are no accounts at all.
 */
/** The choice of hidden scores, in a word. */
const HIDE_SAYS = { off: "Off", followed: "Following", all: "All" } as const;

export function AccountLink({ className }: { className?: string }) {
  const account = useAccount();
  const { scores } = usePrefs();
  // Where to come back to after signing in.
  const here = useRouterState({ select: (s) => s.location.href });
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useDismiss(open, () => setOpen(false), [box]);
  const button = className ? `bx-iconbtn ${className}` : "bx-iconbtn";
  // Without accounts there is nobody to be: the way leads straight to the settings.
  if (account.state === "none") {
    return (
      <Link
        to="/settings"
        className={className ? `bx-find ${className}` : "bx-find"}
        aria-label="Settings"
        activeProps={{ "aria-current": "page" }}
      >
        <Settings size={18} aria-hidden />
        <span>Settings</span>
      </Link>
    );
  }
  const signedIn = account.state === "in";
  const face = signedIn ? (
    account.image ? (
      <img src={account.image} alt="" />
    ) : (
      <span aria-hidden>{(account.name ?? account.email ?? "?").slice(0, 1).toUpperCase()}</span>
    )
  ) : null;
  const then = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  return (
    <span className="bx-account" ref={box}>
      <button
        type="button"
        className={button}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={signedIn ? "Your account" : "Account"}
        data-account={signedIn ? "" : undefined}
        onClick={() => setOpen(!open)}
      >
        {face ?? <UserRound size={18} />}
      </button>
      {open ? (
        <div className="bx-menu" role="menu">
          <div className="bx-menu-who">
            <span className="bx-menu-face" data-out={signedIn ? undefined : ""}>
              {face ?? <UserRound size={18} aria-hidden />}
            </span>
            <span style={{ minWidth: 0 }}>
              <b>{signedIn ? (account.name ?? "Signed in") : "Not signed in"}</b>
              <span className="bx-sub">
                {signedIn ? account.email : "What you follow is kept on this device."}
              </span>
            </span>
          </div>
          {signedIn ? (
            <button type="button" role="menuitem" onClick={then(account.manage)}>
              <UserRound size={16} aria-hidden />
              Manage account
            </button>
          ) : (
            <Link
              to="/sign-in"
              search={{ from: here }}
              role="menuitem"
              onClick={() => setOpen(false)}
            >
              <LogIn size={16} aria-hidden />
              Sign in or create an account
            </Link>
          )}
          <Link to="/settings" hash="scores" role="menuitem" onClick={() => setOpen(false)}>
            <Contrast size={16} aria-hidden />
            Hide scores
            <span className="bx-menu-val">{HIDE_SAYS[scores]}</span>
          </Link>
          <Link to="/settings" role="menuitem" onClick={() => setOpen(false)}>
            <Settings size={16} aria-hidden />
            Settings
          </Link>
          {signedIn ? (
            <button type="button" role="menuitem" onClick={then(account.signOut)}>
              <LogOut size={16} aria-hidden />
              Sign out
            </button>
          ) : null}
        </div>
      ) : null}
    </span>
  );
}
