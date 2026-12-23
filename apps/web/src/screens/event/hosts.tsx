import { Link } from "@tanstack/react-router";
import { Fragment } from "react";
import type { Tournament } from "@bearing/domain";
import { hostsOf, organizerById } from "@bearing/domain/organizers";

/** The event's organisers, by Kiming's rules; worked out here too for an event written before them. */
export function hostIds(t: Tournament): string[] {
  return t.hosts ?? hostsOf(t);
}

/** Who runs the event, each a link to their page; what the source said where no rule knows. */
export function Hosts({ t }: { t: Tournament }) {
  const ids = hostIds(t);
  if (!ids.length) return <>{t.organizer}</>;
  return (
    <>
      {ids.map((id, i) => (
        <Fragment key={id}>
          {i ? ", " : ""}
          <Link to="/organizer/$organizerId" params={{ organizerId: id }} className="bx-e-host">
            {organizerById(id)?.name ?? id}
          </Link>
        </Fragment>
      ))}
    </>
  );
}

/** "schaakbond.nl" out of "https://www.schaakbond.nl/competitie/". */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
