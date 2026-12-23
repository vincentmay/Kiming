import type { Atlas, Match } from "@bearing/domain";
import { type Entry, type EventFacts, matchEntry, writeCalendar } from "@bearing/domain/calendar";
import {
  Bell,
  CalendarCheck,
  CalendarPlus,
  Check,
  Download,
  Gamepad2,
  Link2,
  RotateCw,
  Trophy,
  Users,
} from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type CalendarOptions, type OwnCalendar, useOwnCalendar } from "~/viewer/account/calendar";
import { useAccount } from "~/viewer/account/account";
import { useAlerts } from "~/viewer/alerts";
import { siteUrl } from "~/data/backend";
import { invite } from "~/viewer/invite";
import { Switch } from "./alerts";
import { Sheet } from "~/ui/sheet";
import { Segmented } from "~/ui/segmented";
import { useDismiss } from "~/ui/dismiss";

/**
 * Calendars. An account has one: everything it follows, at one address that a calendar app
 * subscribes to, which keeps answering with whatever the account chooses here. It is reached
 * from the Schedule's Subscribe button, and from nowhere else. A match can also be added to a
 * calendar by itself, once, from its page, without an account.
 */

/**
 * The ways to the account's calendar: the `webcal:` address that Apple's Calendar (and most
 * others) subscribe to, the plain one to copy, and the pages where Google Calendar and Outlook
 * subscribe by address. Null without a backend, which is where the calendars are served from.
 */
export function calendarLinks(
  token: string | null | undefined,
): { webcal: string; https: string; google: string; outlook: string } | null {
  if (!siteUrl || !token) return null;
  const https = `${siteUrl}/ics/me/${token}.ics`;
  const webcal = https.replace(/^https?:/, "webcal:");
  return {
    https,
    webcal,
    google: `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`,
    outlook: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(https)}&name=Kiming`,
  };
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
      // Under its button's right edge; for a button near the left side, under its left edge.
      const right = r.right - pane.offsetWidth;
      pane.style.left = `${Math.max(16, Math.min(right >= 16 ? right : r.left, room))}px`;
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

// ---------------------------------------------------------------------------------------------
// The account's calendar

/**
 * Subscribe, on the Schedule: the sheet with the account's calendar, what it holds and where to
 * add it. Once it has been taken to a calendar app the button is "Your calendar", and opens the
 * same sheet. Signed out it invites to make an account, naming the calendar as the reason.
 * Without accounts, or without a backend to serve the calendar from, there is none.
 */
export function Subscribe() {
  const account = useAccount();
  const calendar = useOwnCalendar();
  const [open, setOpen] = useState(false);
  if (!siteUrl || (account.state !== "in" && account.state !== "out")) return null;
  const yours = account.state === "in" && !!calendar?.settings?.added;
  return (
    <>
      <button
        type="button"
        className="bx-btn bx-subscribe"
        data-k="quiet"
        aria-haspopup="dialog"
        onClick={() => (account.state === "in" ? setOpen(true) : invite("calendar"))}
      >
        {yours ? <CalendarCheck size={17} aria-hidden /> : <CalendarPlus size={17} aria-hidden />}
        {yours ? "Your calendar" : "Subscribe"}
      </button>
      {calendar ? (
        <Sheet
          open={open}
          onClose={() => setOpen(false)}
          title={yours ? "Your calendar" : "Subscribe to your calendar"}
          line="Every match of what you follow, in the calendar app you use. What you change here, the calendar follows."
          className="bx-calsheet"
        >
          <CalendarChoices calendar={calendar} />
        </Sheet>
      ) : null}
    </>
  );
}

const GAMES = [
  { value: "big", label: "Big events" },
  { value: "all", label: "All matches" },
] as const satisfies readonly { value: CalendarOptions["games"]; label: string }[];

const REMINDERS = [
  { value: "0", label: "None" },
  { value: "15", label: "15 min" },
  { value: "60", label: "1 h" },
] as const;

/** One choice in the sheet: its sign, its name and the control. */
function Choice({
  icon,
  name,
  line,
  off,
  control,
  children,
}: {
  icon: ReactNode;
  name: string;
  line?: string;
  off?: boolean;
  control?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="bx-sheet-row" data-off={off ? "" : undefined}>
      {icon}
      <span>
        <b>{name}</b>
        {line ? <small>{line}</small> : null}
      </span>
      {control ?? <span />}
      {children}
    </div>
  );
}

/** What the calendar holds, how it looks, and where to add it. The calendar is made when first opened. */
function CalendarChoices({ calendar }: { calendar: OwnCalendar }) {
  const { settings } = calendar;
  // The server holds results back while the account hides scores (as in its alerts).
  const held = useAlerts()?.hide === true;
  const [copied, setCopied] = useState(false);
  const [renewed, setRenewed] = useState(false);
  const making = useRef(false);
  useEffect(() => {
    if (settings !== null || making.current) return;
    making.current = true;
    void calendar.open().finally(() => (making.current = false));
  }, [settings, calendar]);
  const o = settings?.options;
  const links = calendarLinks(settings?.token);
  if (!o || !links) {
    return (
      <div className="bx-sheet-rows bx-sheet-wait" aria-busy="true">
        {[56, 44, 64].map((w) => (
          <div key={w} className="bx-sheet-row">
            <i />
            <i style={{ width: `${w}%` }} />
            <span />
          </div>
        ))}
      </div>
    );
  }
  const set = (patch: Partial<CalendarOptions>) => calendar.configure({ ...o, ...patch });
  const copy = async () => {
    calendar.added();
    try {
      await navigator.clipboard.writeText(links.https);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard (an old browser, or one that asks first and was told no): the address is
      // put where it can be copied by hand.
      window.prompt("The address of your calendar", links.https);
    }
  };
  const games = o.games !== "off";
  return (
    <>
      <h3>What's in it</h3>
      <div className="bx-sheet-rows">
        <Choice
          icon={<Users size={18} aria-hidden />}
          name="Teams, players and organisations"
          off={!o.competitors}
          control={
            <Switch
              on={o.competitors}
              label="Teams, players and organisations you follow"
              onClick={() => set({ competitors: !o.competitors })}
            />
          }
        />
        <Choice
          icon={<Trophy size={18} aria-hidden />}
          name="Events you follow"
          off={!o.events}
          control={
            <Switch
              on={o.events}
              label="Events you follow"
              onClick={() => set({ events: !o.events })}
            />
          }
        />
        <Choice
          icon={<Gamepad2 size={18} aria-hidden />}
          name="My games"
          off={!games}
          control={
            <Switch
              on={games}
              label="My games"
              onClick={() => set({ games: games ? "off" : "big" })}
            />
          }
        >
          {games ? (
            <Segmented
              options={GAMES}
              value={o.games === "all" ? "all" : "big"}
              onChange={(value) => set({ games: value })}
              label="Which matches of My games"
            />
          ) : null}
        </Choice>
      </div>

      <h3>How it looks</h3>
      <div className="bx-sheet-rows">
        <Choice
          icon={<Check size={18} aria-hidden />}
          name="Results in past matches"
          off={held}
          line={
            held
              ? "Off while you hide scores"
              : o.results
                ? "Past matches say who won"
                : "Past matches say who played, not who won"
          }
          control={
            <Switch
              on={o.results && !held}
              disabled={held}
              label="Results in past matches"
              onClick={() => set({ results: !o.results })}
            />
          }
        />
        <Choice icon={<Bell size={18} aria-hidden />} name="Reminder before start">
          <Segmented
            options={REMINDERS}
            value={String(o.reminder) as (typeof REMINDERS)[number]["value"]}
            onChange={(value) => set({ reminder: Number(value) as CalendarOptions["reminder"] })}
            label="Reminder before start"
          />
        </Choice>
      </div>

      <h3>Add to</h3>
      <div className="bx-sheet-apps">
        <a className="bx-sheet-app" href={links.webcal} onClick={calendar.added}>
          <AppIcon kind="apple" />
          Apple Calendar
        </a>
        <a
          className="bx-sheet-app"
          href={links.google}
          target="_blank"
          rel="noreferrer"
          onClick={calendar.added}
        >
          <AppIcon kind="google" />
          Google Calendar
        </a>
        <a
          className="bx-sheet-app"
          href={links.outlook}
          target="_blank"
          rel="noreferrer"
          onClick={calendar.added}
        >
          <AppIcon kind="outlook" />
          Outlook
        </a>
        <button type="button" className="bx-sheet-app" onClick={() => void copy()}>
          <AppIcon kind={copied ? "copied" : "link"} />
          {copied ? "Link copied" : "Copy link"}
        </button>
      </div>
      <p className="bx-sheet-note">
        Google Calendar refreshes a subscribed calendar slowly, up to about a day. Apple Calendar
        and Outlook ask again sooner. Anyone with the link can see what you follow.
      </p>
      <button
        type="button"
        className="bx-sheet-link"
        onClick={() =>
          void calendar.rotate().then(() => {
            setRenewed(true);
            setTimeout(() => setRenewed(false), 2000);
          })
        }
      >
        {renewed ? <Check size={15} aria-hidden /> : <RotateCw size={15} aria-hidden />}
        {renewed ? "New link made: add it again" : "Make a new link, ending the old one"}
      </button>
    </>
  );
}

/**
 * A calendar app's tile, drawn small in the app's own colours: a page of Apple's calendar with
 * today's date, Google's blue, Outlook's. Not their marks: a hint of them, enough to find one.
 */
function AppIcon({ kind }: { kind: "apple" | "google" | "outlook" | "link" | "copied" }) {
  const day = new Date().getDate();
  if (kind === "apple")
    return (
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden>
        <rect
          x="0.5"
          y="0.5"
          width="31"
          height="31"
          rx="8"
          fill="#fff"
          stroke="rgb(0 0 0 / 0.12)"
        />
        <text x="16" y="11" textAnchor="middle" fontSize="6.5" fontWeight="800" fill="#ff3b30">
          {new Date().toLocaleDateString("en", { weekday: "short" }).toUpperCase()}
        </text>
        <text x="16" y="25.5" textAnchor="middle" fontSize="14" fontWeight="600" fill="#111">
          {day}
        </text>
      </svg>
    );
  if (kind === "google")
    return (
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden>
        <rect
          x="0.5"
          y="0.5"
          width="31"
          height="31"
          rx="8"
          fill="#fff"
          stroke="rgb(0 0 0 / 0.12)"
        />
        <path
          d="M6 6h20v20H6z"
          fill="#fff"
          stroke="#4285f4"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path d="M6 6h20v5H6z" fill="#4285f4" />
        <text x="16" y="23.5" textAnchor="middle" fontSize="10" fontWeight="800" fill="#1a73e8">
          {day}
        </text>
      </svg>
    );
  if (kind === "outlook")
    return (
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="8" fill="#0f6cbd" />
        <rect
          x="7"
          y="8"
          width="18"
          height="17"
          rx="2.5"
          fill="none"
          stroke="#fff"
          strokeWidth="2"
        />
        <path d="M7 13h18M12 6v4M20 6v4" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        <circle cx="12.5" cy="18" r="1.4" fill="#fff" />
        <circle cx="16" cy="18" r="1.4" fill="#fff" />
        <circle cx="19.5" cy="18" r="1.4" fill="#fff" />
      </svg>
    );
  return (
    <span className="bx-sheet-appi" aria-hidden>
      {kind === "copied" ? <Check size={17} /> : <Link2 size={17} />}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// One match

/** What of an event a calendar entry names: the event, its stage and its round. */
function factsOf(atlas: Atlas, match: Match): EventFacts | undefined {
  const t = atlas.tournament(match.tournamentId);
  if (!t) return undefined;
  return {
    id: t.id,
    name: t.name,
    short: t.short,
    discipline: t.discipline,
    start: t.start,
    end: t.end,
    stages: t.stages.map((s) => ({
      id: s.id,
      name: s.name,
      rounds: s.rounds.map((r) => ({ id: r.id, name: r.name })),
    })),
  };
}

/** An instant as Google writes it in a link: 20261115T174000Z. */
function googleTime(ms: number): string {
  return new Date(ms)
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replace(/[-:]/g, "");
}

/** Google Calendar's page that adds one event, filled in: who plays, when, and the way back. */
function googleEvent(entry: Entry): string | null {
  if (!("start" in entry)) return null;
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: entry.summary,
    dates: `${googleTime(entry.start)}/${googleTime(entry.end)}`,
    details: entry.description,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

/**
 * Add to calendar, on a match's page before it begins: the match once, as a file any calendar
 * app takes (Apple's opens it at once), or on Google Calendar's own page. Who plays and when,
 * never how it went; no account needed. The file is served by the backend where there is one,
 * which an iPhone opens straight into Calendar, and made in the browser where there is none.
 */
export function MatchCalendar({
  atlas,
  match,
  sides,
}: {
  atlas: Atlas;
  match: Match;
  /** The sides as the page names them: a place still open is "Vitality or Aurora". */
  sides: { id: string | null; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), [button, menu]);
  usePlaced(open, button, menu);
  const said = {
    ...match,
    sides: match.sides.map((s, i) =>
      s.competitorId ? s : { ...s, placeholder: sides[i]?.name ?? s.placeholder },
    ),
  };
  const entry = matchEntry(said, factsOf(atlas, match), (id) =>
    atlas.competitor(id) ? atlas.name(id) : undefined,
  );
  const google = googleEvent(entry);
  const file = siteUrl ? `${siteUrl}/ics/match/${encodeURIComponent(match.id)}.ics` : undefined;
  const download = (event: React.MouseEvent<HTMLAnchorElement>) => {
    setOpen(false);
    if (file) return;
    // No backend: the file is written here.
    event.preventDefault();
    const text = writeCalendar({
      name: "Kiming",
      description: entry.summary,
      stamp: Date.now(),
      entries: [entry],
      reminder: 15,
      once: true,
    });
    const url = URL.createObjectURL(new Blob([text], { type: "text/calendar" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "match.ics";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="bx-btn"
        data-k="quiet"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          // The pane goes into the app's own frame, so that it is drawn in the app's colours.
          setRoot(event.currentTarget.closest<HTMLElement>(".bx") ?? document.body);
          setOpen(!open);
        }}
      >
        <CalendarPlus size={16} aria-hidden />
        Add to calendar
      </button>
      {open && root
        ? createPortal(
            <div ref={menu} className="bx-menu" role="menu" style={{ position: "fixed" }}>
              <a role="menuitem" href={file ?? "#"} download onClick={download}>
                <Download size={16} aria-hidden />
                Apple Calendar or Outlook
              </a>
              {google ? (
                <a
                  role="menuitem"
                  href={google}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setOpen(false)}
                >
                  <CalendarPlus size={16} aria-hidden />
                  Google Calendar
                </a>
              ) : null}
            </div>,
            root,
          )
        : null}
    </>
  );
}

/**
 * Where Following says what else following brings: alerts and a calendar of it all. With
 * accounts, the way to subscribe; without them nothing, as there is nothing to be had.
 */
export function FollowingExtras() {
  const account = useAccount();
  if (account.state === "loading") return null;
  if (account.state === "none" || !siteUrl) return null;
  return (
    <div className="bx-fx-note">
      <span>Alerts as your teams play, and every match of theirs in your calendar app.</span>
      <Subscribe />
    </div>
  );
}
