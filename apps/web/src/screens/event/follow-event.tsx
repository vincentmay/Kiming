import { Star } from "lucide-react";
import { useFollow } from "~/data/world/atlas";
import { useWorld } from "~/data/world/world";
import { useToggleFollow } from "~/viewer/account/follows";
import { isFollowing } from "~/viewer/follows";

/**
 * Follow the event, or stop: a button in the top card, with Sunrise's star when on. Under the
 * name of several competitions it is all of them (`parts`), as the name over it says.
 */
export function FollowEvent({ id, name, parts }: { id: string; name: string; parts: string[] }) {
  const [on, toggleOne] = useFollow({ kind: "tournament", id });
  const world = useWorld();
  const flip = useToggleFollow();
  const toggle = () => {
    toggleOne();
    for (const part of parts) {
      const f = { kind: "tournament", id: part } as const;
      if (part !== id && isFollowing(world.follows, f) === on) flip(f);
    }
  };
  return (
    <button
      type="button"
      className="bx-btn"
      data-k="quiet"
      aria-pressed={on}
      aria-label={on ? `Stop following ${name}` : `Follow ${name}`}
      onClick={toggle}
    >
      <Star size={17} aria-hidden />
      {on ? "Following" : "Follow"}
    </button>
  );
}
