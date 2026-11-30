import "./delete.css";
import {
  BellRing,
  CalendarDays,
  Check,
  EyeOff,
  LoaderCircle,
  Star,
  Trash2,
  UserRound,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { type DeleteAccount, DeleteFailed, useFarewell } from "../lib/account";
import { Sheet } from "./sheet";

/** What goes with the account, in the order the viewer would miss it. */
const GOES: { icon: ReactNode; name: string; line: string }[] = [
  {
    icon: <UserRound size={20} aria-hidden />,
    name: "Your account",
    line: "Your email address and your sign-in",
  },
  {
    icon: <Star size={20} aria-hidden />,
    name: "What you follow",
    line: "With the alerts and tiers you chose for each",
  },
  {
    icon: <CalendarDays size={20} aria-hidden />,
    name: "Your calendar",
    line: "Its link stops working at once",
  },
  {
    icon: <BellRing size={20} aria-hidden />,
    name: "Alerts",
    line: "Your devices and your defaults",
  },
  {
    icon: <EyeOff size={20} aria-hidden />,
    name: "Hidden scores",
    line: "What you keep to watch later",
  },
];

const FAILED = {
  store: "That did not work, and nothing was deleted. Try again.",
  account:
    "Everything Kiming kept for your account is deleted, but the account itself is still there. Try again.",
} as const;

/**
 * Deleting the account, at the foot of Settings: one row, and a sheet that says exactly what
 * goes before anything does.
 */
export function DeleteAccountRow({ remove }: { remove: DeleteAccount }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<keyof typeof FAILED | null>(null);
  const go = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await remove();
    } catch (error) {
      setFailed(error instanceof DeleteFailed ? error.step : "account");
      setBusy(false);
    }
  };
  return (
    <>
      <h2 className="bx-h2">Account</h2>
      <div className="bx-panel">
        <div className="bx-set-row">
          <div>
            <b>Delete account</b>
            <span>Your account and everything it holds, for good.</span>
          </div>
          <button
            type="button"
            className="bx-btn bx-del-open"
            data-k="quiet"
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
          >
            <Trash2 size={17} aria-hidden />
            Delete
          </button>
        </div>
      </div>
      <Sheet
        open={open}
        onClose={() => {
          // Halfway through, the sheet stays until it is done.
          if (!busy) {
            setOpen(false);
            setFailed(null);
          }
        }}
        title="Delete your account?"
        line="It cannot be undone. Following again would start from nothing."
        className="bx-del"
      >
        <h3>What goes</h3>
        <ul className="bx-sheet-rows bx-del-rows">
          {GOES.map(({ icon, name, line }) => (
            <li key={name} className="bx-sheet-row">
              {icon}
              <span>
                <b>{name}</b>
                <small>{line}</small>
              </span>
            </li>
          ))}
        </ul>
        <h3>What stays</h3>
        <p className="bx-del-stays">
          <b>Nothing.</b> This device keeps only its look and its clock.
        </p>
        <div className="bx-sheet-go">
          <button
            type="button"
            className="bx-btn"
            data-k="danger"
            aria-busy={busy || undefined}
            disabled={busy}
            onClick={() => void go()}
          >
            {busy ? <LoaderCircle size={18} className="bx-del-spin" aria-hidden /> : null}
            {busy ? "Deleting" : "Delete account"}
          </button>
          <button
            type="button"
            className="bx-btn"
            data-k="quiet"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              setFailed(null);
            }}
          >
            Keep my account
          </button>
        </div>
        {failed ? (
          <p className="bx-sheet-small bx-del-failed" role="alert">
            {FAILED[failed]}
          </p>
        ) : null}
      </Sheet>
    </>
  );
}

/** How long the frame says the account is gone. */
const SHOWN = 6000;

/**
 * Once an account is deleted: a word at the top of Live that it is gone, which leaves by itself
 * or at a tap. Mounted once, in the frame.
 */
export function Farewell() {
  const [shown, done] = useFarewell();
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!shown) return;
    setLeaving(false);
    const leave = setTimeout(() => setLeaving(true), SHOWN);
    return () => clearTimeout(leave);
  }, [shown]);
  if (!shown) return null;
  return (
    <div className="bx-bye" role="status" data-leaving={leaving || undefined}>
      <button
        type="button"
        className="bx-bye-in"
        aria-label="Your account is deleted. Close"
        onClick={() => setLeaving(true)}
        onAnimationEnd={(event) => {
          if (event.animationName === "bx-bye-out") done();
        }}
      >
        <span className="bx-bye-mark" aria-hidden>
          <Check size={17} strokeWidth={2.6} />
        </span>
        <span>
          <b>Your account is deleted</b>
          <small>Everything it held is gone.</small>
        </span>
      </button>
    </div>
  );
}
