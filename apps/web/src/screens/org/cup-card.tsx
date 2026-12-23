import { Link } from "@tanstack/react-router";
import { ChevronRight, Trophy } from "lucide-react";
import { useMemo } from "react";
import { ordinal } from "@bearing/domain";
import { type ClubLine, clubTable } from "@bearing/domain/seasons";
import { useSeasonBook, useSeasons } from "~/data/seasons";
import type { Board } from "~/view/board";
import { answersTo, type Org } from "~/view/orgs";

const MONEY = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

/** One Club Championship the organisation has a place in: Kiming's count and the official order. */
interface Cup {
  season: string;
  name: string;
  line?: ClubLine;
  final?: { rank: number; prize: number };
  of: number;
}

/** The Club Championships across games, and where the organisation stands in each. */
export function useCups(board: Board, org: Org | undefined): Cup[] {
  const book = useSeasonBook();
  const seasons = useMemo(() => (book ?? []).filter((s) => s.clubs), [book]);
  const { reads, atlas, kept } = useSeasons(board.atlas, seasons, board.now);
  return useMemo(() => {
    // A place in it is a result like any other.
    if (!org || kept) return [];
    return reads.flatMap((read): Cup[] => {
      const rules = read.season.clubs!;
      const line = clubTable(read, atlas).find(
        (l) => l.key === org.id || answersTo(org, l.name) || answersTo(org, l.key),
      );
      const final = rules.final?.find((f) => answersTo(org, f.club));
      if (!line && !final) return [];
      return [
        {
          season: read.season.id,
          name: read.season.name,
          line,
          final: final ?? line?.final,
          of: rules.final?.length ?? 0,
        },
      ];
    });
  }, [reads, atlas, org, kept]);
}

/** Where the organisation stands in a Club Championship: its place, its prize, its games. */
export function CupCard({ cup, board }: { cup: Cup; board: Board }) {
  const { atlas } = board;
  return (
    <>
      <h2 className="bx-h2">
        {cup.name}
        <small>Club Championship</small>
      </h2>
      <Link to="/season/$seasonId" params={{ seasonId: cup.season }} className="bx-og-cup">
        <span className="bx-og-cup-n" data-k={cup.final?.rank === 1 ? "won" : undefined}>
          {cup.final?.rank === 1 ? <Trophy size={22} aria-hidden /> : null}
          <b>{cup.final ? ordinal(cup.final.rank) : "–"}</b>
          <small>{cup.final ? `of ${cup.of} clubs` : "No final place"}</small>
        </span>
        {cup.final?.prize ? (
          <span className="bx-og-cup-f">
            <b>{MONEY.format(cup.final.prize)}</b>
            <small>Prize money</small>
          </span>
        ) : null}
        {/* Kiming's partial points only until the official place is out (see the season). */}
        {cup.line && !cup.final ? (
          <span className="bx-og-cup-f">
            <b className="bx-num">{cup.line.points.toLocaleString("en")}</b>
            <small>Points in Kiming's games</small>
          </span>
        ) : null}
        {cup.line?.results.length ? (
          <span className="bx-og-cup-g" title="Its places in the games Kiming follows">
            {cup.line.results.map((r) => (
              <span key={r.step} className="bx-og-chip" data-k={r.place === 1 ? "won" : undefined}>
                {atlas.discipline(r.game).short}{" "}
                {r.to > r.place ? `${ordinal(r.place)}–${ordinal(r.to)}` : ordinal(r.place)}
              </span>
            ))}
          </span>
        ) : null}
        <ChevronRight size={18} aria-hidden className="bx-og-chev" />
      </Link>
    </>
  );
}
