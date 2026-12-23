import type { ReactNode } from "react";
import type { Provenance } from "@bearing/domain";
import { CONFIRMED_WITHIN } from "@bearing/domain/freshness";
import type { Times } from "~/view/time";

/**
 * The credit GRID's terms ask of every page that shows its data (sections 9.5 and 9.6 of the
 * terms of November 2026): the words "Official Riot Esports Data powered by GRID" with GRID's
 * logo, that neither Riot Games nor GRID endorses or sponsors Kiming, and the notice Riot's
 * legal policy asks of anything made with its games. Quiet, like the line above it, but
 * always whole. The logo is GRID's own file (grid.gg/brand/grid-logo.svg); GRID publishes no
 * other form of it yet.
 */
function Grid() {
  return (
    <div className="bx-src bx-src-grid">
      <p>
        <a href="https://grid.gg" target="_blank" rel="noreferrer" className="bx-src-grid-mark">
          <img src="/grid-logo.svg" alt="GRID" width={28} height={18} />
        </a>
        Official Riot Esports Data powered by GRID
      </p>
      <p>Kiming and any product on it are not endorsed or sponsored by Riot Games or GRID.</p>
      <p>
        Kiming isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games
        or anyone officially involved in producing or managing Riot Games properties. Riot Games,
        and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
      </p>
    </div>
  );
}

/**
 * Where a fact comes from and when it was last checked, for every match and event: one quiet
 * line. It speaks up only when a match still open has not been confirmed for hours.
 */
export function Source({
  provenance,
  now,
  times,
  also,
  pending,
  grid,
}: {
  provenance: Provenance;
  now: number;
  times: Times;
  /** Further sources that added to what the first one gave, each led by its comma. */
  also?: ReactNode;
  /** Still to be played or being played: what is shown can go out of date. */
  pending?: boolean;
  /** The page shows facts from GRID, which then has to be credited as its terms ask (`Grid`). */
  grid?: boolean;
}) {
  if (provenance.source === "Bearing sample data") {
    return <p className="bx-src">Sample data</p>;
  }
  const link = provenance.note?.startsWith("http") ? provenance.note : undefined;
  // The time of checking is written at most every six hours when nothing else changed, so a
  // younger one says nothing; past `CONFIRMED_WITHIN` the source has not been read.
  const old = pending && now - Date.parse(provenance.checkedAt) > CONFIRMED_WITHIN;
  const day = times.day(provenance.checkedAt, now);
  const line = (
    <p className="bx-src">
      {link ? (
        <a href={link} target="_blank" rel="noreferrer">
          {provenance.source}
        </a>
      ) : (
        provenance.source
      )}
      {also}
      {/* Trackmania.io asks to be credited wherever its data is shown. */}
      {/nadeo|trackmania/i.test(provenance.source) ? (
        <>
          ,{" "}
          <a href="https://trackmania.io" target="_blank" rel="noreferrer">
            Powered by Trackmania.io
          </a>
        </>
      ) : null}
      , {old ? "last checked" : "checked"}{" "}
      {day === "Today" ? "" : `${day === "Yesterday" ? "yesterday" : day} `}
      {times.clock(provenance.checkedAt)}
      {old ? ": what is shown may be out of date" : ""}
    </p>
  );
  if (!grid) return line;
  return (
    <>
      {line}
      <Grid />
    </>
  );
}

/** Where a source named in a match's `also` can be found. */
export const ALSO: Record<string, string> = {
  Wikipedia: "https://en.wikipedia.org",
  // start.gg's terms ask that its data is shown with its name and a link back.
  "start.gg": "https://www.start.gg",
  "ballchasing.com": "https://ballchasing.com",
  // Dota 2 games (`opendota.ts`): OpenDota publishes no terms beyond its API page; it is named
  // as the source all the same.
  OpenDota: "https://www.opendota.com",
};
