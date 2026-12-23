import { CalendarCheck, CalendarPlus } from "lucide-react";
import { useState } from "react";
import { siteUrl } from "~/data/backend";
import { Sheet } from "~/ui/sheet";
import { useAccount } from "~/viewer/account/account";
import { useOwnCalendar } from "~/viewer/account/calendar";
import { invite } from "~/viewer/invite";
import { CalendarChoices } from "./calendar-choices";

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
