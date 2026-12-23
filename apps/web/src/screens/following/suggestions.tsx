import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, Plus, Star } from "lucide-react";
import { useFollow } from "~/data/world/atlas";
import { Go } from "~/parts/go";
import { Meta } from "~/ui/facts";
import { useKept } from "~/ui/kept";
import { type Pick, useSuggestions } from "./suggested";

/** One thing to follow, as a card: a tap follows it, another lets it go again. */
function PickCard({ pick }: { pick: Pick }) {
  const [on, toggle] = useFollow(pick.follow);
  return (
    <div className="bx-pk" data-on={on ? "" : undefined}>
      <Go
        to={{ kind: pick.follow.kind, id: pick.follow.id }}
        className="bx-stretch"
        aria-label={pick.name}
      />
      {pick.mark}
      <button
        type="button"
        className="bx-pk-tg"
        aria-pressed={on}
        aria-label={on ? `Stop following ${pick.name}` : `Follow ${pick.name}`}
        onClick={toggle}
      >
        {on ? <Star size={14} aria-hidden /> : <Plus size={15} strokeWidth={2.6} aria-hidden />}
        {on ? "Following" : "Follow"}
      </button>
      <span>
        <b>{pick.name}</b>
        <small>
          <Meta facts={pick.line} />
        </small>
      </span>
    </div>
  );
}

const MORE = 4;

/** The suggestions as cards; `few` is a row of them, with the rest at a press. */
export function Suggestions({
  picks,
  few,
}: {
  picks: ReturnType<typeof useSuggestions>;
  few: boolean;
}) {
  const [all, setAll] = useKept("suggestions");
  const people = few && !all ? picks.people.slice(0, MORE) : picks.people;
  return (
    <>
      {people.length ? (
        <>
          <h2 className="bx-h2">
            {picks.of ? `Popular in ${picks.of}` : "Popular teams and players"}
            <Link to="/search">
              Find others
              <ChevronRight size={15} aria-hidden />
            </Link>
          </h2>
          <div className="bx-pks">
            {people.map((p) => (
              <PickCard key={p.follow.id} pick={p} />
            ))}
          </div>
          {few && picks.people.length > MORE ? (
            <button
              type="button"
              className="lv-tiles-all"
              aria-expanded={all}
              onClick={() => setAll(!all)}
            >
              {all ? "Show fewer" : `Show ${picks.people.length - MORE} more`}
              <ChevronDown size={16} aria-hidden data-open={all ? "" : undefined} />
            </button>
          ) : null}
        </>
      ) : null}
      {picks.events.length ? (
        <>
          <h2 className="bx-h2">{picks.of ? `Events on now in ${picks.of}` : "Events on now"}</h2>
          <div className="bx-pks">
            {picks.events.map((p) => (
              <PickCard key={p.follow.id} pick={p} />
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}
