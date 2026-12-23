import { Block } from "~/ui/block";
import { useFold } from "~/ui/kept";
import { ShowAll } from "~/ui/show-all";
import type { MatchView } from "~/view/match";
import { CupStandings } from "./cup";

/** How many of a field are shown before the rest is asked for. */
const FIELD = 10;

/** A field of drivers in their order: the first ten, and the rest at a press. */
export function Field({ view }: { view: MatchView }) {
  const [all, setAll] = useFold("field");
  const long = view.standings.length > FIELD + 4;
  return (
    <Block cap="Standings" className="bx-mp-field" data-all={all || !long ? "" : undefined}>
      <CupStandings view={view} />
      {long ? (
        <ShowAll
          open={all}
          onChange={setAll}
          count={view.standings.length}
          what={view.discipline.competitor === "team" ? "teams" : "players"}
        />
      ) : null}
    </Block>
  );
}
