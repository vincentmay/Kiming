import { CalendarDays, CalendarPlus, Check, Link2 } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { siteUrl } from "../lib/backend";
import { useDismiss } from "./ui";

/**
 * A calendar's two addresses: the `webcal:` one that a calendar app opens to subscribe, and
 * the plain one to paste where an app asks for it. Null without a backend, which is where the
 * calendars are served from: the sample in the browser has none.
 */
export function calendarLinks(path: string | null): { webcal: string; https: string } | null {
  if (!siteUrl || !path) return null;
  const https = `${siteUrl}/ics/${path}.ics`;
  return { https, webcal: https.replace(/^https?:/, "webcal:") };
}

/** The address of a team's, a player's or an event's calendar, under /ics/. */
export function calendarPath(kind: "team" | "player" | "event", id: string): string {
  return `${kind}/${encodeURIComponent(id)}`;
}

/**
 * A pane of glass put at the foot of the page, placed under the button that opens it: its right
 * edge on the button's, and never past the side of the screen. The top cards that such buttons
 * mostly sit in cut off whatever reaches past their edge, so the pane cannot sit inside them.
 */
export function usePlaced(
  shown: boolean,
  button: { current: HTMLElement | null },
  menu: { current: HTMLElement | null },
) {
  useLayoutEffect(() => {
    const pane = menu.current;
    const anchor = button.current;
    if (!shown || !pane || !anchor) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      // Measured from the left, against the width the page shows: a page that is a little too
      // wide for a phone makes the window wider than what is seen of it.
      const room = document.documentElement.clientWidth - pane.offsetWidth - 16;
      // Above the button where there is no room under it, and room over it.
      const up =
        r.bottom + 10 + pane.offsetHeight > innerHeight - 16 &&
        r.top - 10 - pane.offsetHeight >= 16;
      pane.style.top = `${up ? r.top - 10 - pane.offsetHeight : r.bottom + 10}px`;
      pane.style.transformOrigin = up ? "calc(100% - 16px) 100%" : "";
      pane.style.left = `${Math.max(16, Math.min(r.right - pane.offsetWidth, room))}px`;
      pane.style.right = "auto";
    };
    place();
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    return () => {
      removeEventListener("resize", place);
      removeEventListener("scroll", place, true);
    };
  }, [shown, button, menu]);
}

/**
 * Add to calendar: a button that opens the account menu's pane of glass with the two ways in.
 * The pane is put at the foot of the page and placed under the button, because the top cards
 * it mostly sits in cut off whatever reaches past their edge.
 *
 * Without a backend there is nothing to subscribe to, and nothing is shown.
 */
export function AddToCalendar({
  path,
  what,
  line,
  label,
  prepare,
  children,
}: {
  /** Where the calendar is under /ics/; null while it does not exist yet (see `prepare`). */
  path: string | null;
  /** Whose calendar, for the words: "Team Vitality", "What you follow". */
  what: string;
  line: string;
  /** Words on the button. Without them the button is the icon alone, beside a Follow button. */
  label?: string;
  /** Makes the calendar when there is none yet; the pane opens once it is there. */
  prepare?: () => Promise<unknown>;
  /** More ways, under the two every calendar has. */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const links = calendarLinks(path);
  useDismiss(open, () => setOpen(false), [button, menu]);

  const shown = open && links !== null;
  usePlaced(shown, button, menu);

  if (!siteUrl) return null;

  const copy = async () => {
    if (!links) return;
    try {
      await navigator.clipboard.writeText(links.https);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard (an old browser, or one that asks first and was told no): the address is
      // put where it can be copied by hand.
      window.prompt("The address of the calendar", links.https);
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className="bx-btn"
        data-k={label ? "quiet" : "icon"}
        aria-haspopup="menu"
        aria-expanded={shown}
        aria-label={label ? undefined : `Add ${what} to your calendar`}
        title={label ? undefined : "Add to calendar"}
        onClick={(event) => {
          // The pane goes into the app's own frame, so that it is drawn in the app's colours.
          setRoot(event.currentTarget.closest<HTMLElement>(".bx") ?? document.body);
          if (open) return setOpen(false);
          setOpen(true);
          if (!links && prepare) void prepare();
        }}
      >
        <CalendarPlus size={17} aria-hidden />
        {label}
      </button>
      {shown && root
        ? createPortal(
            <div ref={menu} className="bx-menu" role="menu" style={{ position: "fixed" }}>
              <div className="bx-menu-who">
                <span className="bx-menu-face" data-out="">
                  <CalendarDays size={18} aria-hidden />
                </span>
                <span style={{ minWidth: 0 }}>
                  <b>{what}</b>
                  <span className="bx-sub">{line}</span>
                </span>
              </div>
              <a href={links.webcal} role="menuitem" onClick={() => setOpen(false)}>
                <CalendarPlus size={16} aria-hidden />
                Subscribe in your calendar app
              </a>
              <button type="button" role="menuitem" onClick={() => void copy()}>
                {copied ? <Check size={16} aria-hidden /> : <Link2 size={16} aria-hidden />}
                {copied ? "Link copied" : "Copy the link"}
              </button>
              {children}
            </div>,
            root,
          )
        : null}
    </>
  );
}
