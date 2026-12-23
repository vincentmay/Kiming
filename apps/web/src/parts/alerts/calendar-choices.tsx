import { Bell, Check, Gamepad2, RotateCw, Trophy, Users } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Segmented } from "~/ui/segmented";
import { Switch } from "~/ui/switch";
import type { CalendarOptions, OwnCalendar } from "~/viewer/account/calendar";
import { useAlerts } from "~/viewer/alerts";
import { AppIcon } from "./app-icon";
import { calendarLinks } from "./calendar-links";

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
export function CalendarChoices({ calendar }: { calendar: OwnCalendar }) {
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
