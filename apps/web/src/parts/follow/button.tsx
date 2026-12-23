import { Star } from "lucide-react";
import type { Follow } from "@bearing/domain";
import { useAtlas, useFollow } from "~/data/world/atlas";

/** Follow or stop, in words, on a top card. Followed through the organisation: shown, not changed. */
export function FollowButton({ follow, name }: { follow: Follow; name: string }) {
  const atlas = useAtlas();
  const [direct, toggle] = useFollow(follow);
  const inherited = !direct && follow.kind === "team" && atlas.followsOrgOf(follow.id);
  const on = direct || inherited;
  const says = inherited
    ? `${name} is followed through its organisation`
    : on
      ? `Stop following ${name}`
      : `Follow ${name}`;
  return (
    <button
      type="button"
      className="bx-btn bx-pp-follow"
      data-k="quiet"
      aria-pressed={on}
      aria-label={says}
      title={inherited ? says : undefined}
      disabled={inherited}
      onClick={toggle}
    >
      <Star size={17} aria-hidden />
      <span className="bx-pp-fl">{on ? "Following" : "Follow"}</span>
    </button>
  );
}
