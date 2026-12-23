import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import type { Match } from "@bearing/domain";
import { EventMark } from "~/parts/marks/event";
import { Ping } from "~/ui/ping";
import { chessResult, gameOf } from "./games";
import type { Section } from "./sections";

/** A round of chess at a glance: how many games are decided, and how. */
export function RoundBar({ matches }: { matches: Match[] }) {
  let white = 0;
  let draw = 0;
  let black = 0;
  let live = 0;
  let hidden = false;
  for (const m of matches) {
    if (m.veiled) hidden = true;
    const { game } = gameOf(m);
    const result = chessResult(game);
    if (result === "1–0") white++;
    else if (result === "0–1") black++;
    else if (result) draw++;
    else if (m.status === "live") live++;
  }
  const done = white + draw + black;
  const all = matches.length;
  if (!done || hidden) return live ? <span className="wv-count">{`${live} live`}</span> : null;
  const part = (n: number) => `${(n / all) * 100}%`;
  return (
    <span
      className="wv-round"
      title={`White won ${white}, ${draw} drawn, Black won ${black}; ${live} being played`}
    >
      <span className="wv-roundbar" aria-hidden>
        <i data-k="w" style={{ width: part(white) }} />
        <i data-k="d" style={{ width: part(draw) }} />
        <i data-k="b" style={{ width: part(black) }} />
      </span>
      <span className="wv-count">{`${done} of ${all} decided`}</span>
    </span>
  );
}

export function SectionHead({
  section,
  scoped,
  compact,
}: {
  section: Section;
  /** The view is of this one event: its name is the page's. */
  scoped: boolean;
  compact?: boolean;
}) {
  const { t, round, matches, more } = section;
  const live = matches.filter((m) => m.status === "live").length;
  return (
    <div className="wv-sh" data-compact={compact ? "" : undefined}>
      {scoped ? null : (
        <Link to="/tournament/$tournamentId" params={{ tournamentId: t.id }} className="wv-sh-name">
          {t.image ? (
            <EventMark image={t.image} size={compact ? 18 : 22} game={t.discipline} />
          ) : null}
          <b>{t.name}</b>
          <ChevronRight size={15} aria-hidden />
        </Link>
      )}
      {round ? <span className="wv-sh-round">{round}</span> : null}
      {t.discipline === "chess" ? (
        <RoundBar matches={section.whole} />
      ) : live && matches.length > 1 ? (
        // One game under its event's name needs no count: its tile says it is live.
        <span className="wv-count">
          <Ping />
          <span>{`${live} live`}</span>
        </span>
      ) : null}
      {more && !compact && !scoped ? (
        <Link to="/watch" search={{ e: t.id }} className="wv-sh-more">
          All {matches.length + more} boards
          <ChevronRight size={15} aria-hidden />
        </Link>
      ) : null}
    </div>
  );
}
