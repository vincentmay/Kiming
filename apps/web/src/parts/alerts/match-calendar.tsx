import { CalendarPlus, Download } from "lucide-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Atlas, Match } from "@bearing/domain";
import { matchEntry, writeCalendar } from "@bearing/domain/calendar";
import { siteUrl } from "~/data/backend";
import { useDismiss } from "~/ui/dismiss";
import { usePlaced } from "~/ui/placed";
import { factsOf, googleEvent } from "./calendar-links";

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
