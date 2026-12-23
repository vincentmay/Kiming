import type { RatingGroup } from "@bearing/domain/rating";
import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { useMemo } from "react";
import { groupName, useLeagues, useTopLeagues, useTopRatings } from "~/data/ratings";
import { useWide } from "~/ui/wide";
import { useFold } from "~/ui/kept";
import { usePickInSight } from "~/ui/tabs";

/** Where the best-known leagues are played: a letter code says it to nobody new. */
const REGION: Record<string, string> = {
  LCK: "Korea",
  "LCK CL": "Korea, second division",
  LPL: "China",
  LEC: "Europe",
  LCS: "North America",
  CBLOL: "Brazil",
  LCP: "Asia-Pacific",
  LFL: "France",
  LES: "Spain",
  TCL: "Turkey",
  NLC: "Northern Europe",
  HLL: "Greece",
  EBL: "Balkans",
  "LCK Challengers League": "Korea, second division",
  VCS: "Vietnam",
  LJL: "Japan",
  PCS: "Taiwan and South-East Asia",
};
export const regionOf = (name: string): string | undefined => REGION[name.trim()];

/**
 * The leagues with at least one team in the table; the others would open on nothing. Undefined
 * while they are on their way.
 */
function useRankedLeagues(game: string): RatingGroup[] | undefined {
  const leagues = useLeagues(game);
  const top = useTopRatings(game);
  const best = useTopLeagues(game);
  return useMemo(() => {
    const ranked = new Set(top?.flatMap((r) => (r.league && !r.idle ? [r.league] : [])));
    // The top leagues first, as the table the page opens on has them, then the rest.
    return (
      top &&
      leagues
        ?.filter((g) => ranked.has(g.key))
        .sort((a, b) => Number(!!best?.has(b.key)) - Number(!!best?.has(a.key)))
    );
  }, [leagues, top, best]);
}

/** Leagues offered at once; the rest stand behind "More leagues". */
const PICKS = 7;

/**
 * The leagues of a game as a row of picks over its Kiming table: the top ones together, all of
 * them, then one at a time, the strongest first. Nothing for a game without leagues of its own.
 */
export function LeaguePicks({ game, league }: { game: string; league?: string }) {
  const groups = useRankedLeagues(game);
  const [open, setAll] = useFold("leagues");
  const wide = useWide();
  const best = useTopLeagues(game);
  const bar = usePickInSight(league ?? "top");
  // A phone has them all in one row that scrolls; there is nothing to open.
  const all = open || !wide;
  // Only League has them (`useLeagues`): its row keeps its place until they are here.
  if (!groups && game === "lol") return <div className="bx-picks bx-lg-picks" aria-hidden />;
  if (!groups || groups.length < 2) return null;
  const shown =
    all || groups.length <= PICKS + 1
      ? groups
      : groups.filter((g, i) => i < PICKS || g.key === league);
  const link = (key: string | undefined, name: string) => (
    <Link
      key={key ?? "top"}
      to="/ranking/$discipline"
      params={{ discipline: game }}
      search={{ by: "kiming", ...(key && { league: key }) }}
      // One of them is the page: "Top" has no league in its address, and is not every league.
      activeOptions={{ exact: true, includeSearch: true }}
      resetScroll={false}
      aria-current={league === key ? "page" : undefined}
    >
      {name}
      {key && regionOf(name) ? <small>{regionOf(name)}</small> : null}
    </Link>
  );
  return (
    <nav className="bx-picks bx-lg-picks" aria-label="League" ref={bar}>
      {best?.size ? link(undefined, "Top leagues") : null}
      {link("all", "All leagues")}
      {shown.map((g) => link(g.key, groupName(g.key, g.name)))}
      {wide && groups.length > PICKS + 1 ? (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? "Fewer" : `${groups.length - PICKS} more`}
          <ChevronDown size={15} data-open={all ? "" : undefined} aria-hidden />
        </button>
      ) : null}
    </nav>
  );
}
