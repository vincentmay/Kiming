import { Star } from "lucide-react";
import { useState } from "react";
import type { Follow } from "@bearing/domain";
import { useAtlas, useFollow } from "~/data/world/atlas";

/** Follow or stop following, in one tap. */
export function FollowStar({
  follow,
  name,
  said = false,
}: {
  follow: Follow;
  name: string;
  /** With its word beside it: where letting go is what the viewer comes for. */
  said?: boolean;
}) {
  const atlas = useAtlas();
  const [direct, toggle] = useFollow(follow);
  const [taps, setTaps] = useState(0);
  // Followed through something wider, such as the organisation: shown as followed, changed there.
  const inherited = !direct && follow.kind === "team" && atlas.followsOrgOf(follow.id);
  const on = direct || inherited;
  return (
    <button
      type="button"
      className="bx-star"
      data-said={said ? "" : undefined}
      aria-pressed={on}
      aria-label={
        inherited
          ? `${name} is followed through its organisation`
          : on
            ? `Stop following ${name}`
            : `Follow ${name}`
      }
      title={inherited ? "Followed through its organisation" : on ? "Following" : "Follow"}
      disabled={inherited}
      data-pop={taps ? "" : undefined}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle();
        setTaps((n) => n + 1);
      }}
    >
      <Star key={taps} size={17} />
      {said ? <span aria-hidden>{on ? "Following" : "Follow"}</span> : null}
    </button>
  );
}
