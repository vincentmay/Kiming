import { useMemo } from "react";
import { Atlas, type Follow, type Mark, type World } from "@bearing/domain";
import { nowMs } from "~/data/clock";
import { useAccountFollows, useToggleFollow } from "~/viewer/account/follows";
import { useAccountMarks, useMarkWriter } from "~/viewer/account/marks";
import { isFollowing, useFollows } from "~/viewer/follows";
import { reveal, useDeviceMarks, veilAtlas } from "~/viewer/hidden-scores";
import { noteFollow } from "~/viewer/invite";
import { usePrefs } from "~/viewer/prefs";
import { useArchived } from "./archive";
import { useWorld } from "./world";

/** What the viewer follows: their account's list when signed in, this device's otherwise. */
function useMine(world: World): Follow[] {
  const device = useFollows(world.follows);
  return useAccountFollows() ?? device;
}

/**
 * The viewer's marks on matches: those revealed, and any still kept from "Watch later". Their
 * account's when signed in, this device's otherwise.
 */
export function useMarks(): Mark[] {
  const device = useDeviceMarks();
  return useAccountMarks() ?? device;
}

/**
 * The world as the viewer sees it: with the scores they hide taken out (all, or those of what
 * they follow, except the matches they revealed), and everything those results decided.
 * Whatever is read into the world later goes through here again, so that nothing comes back by
 * another way.
 */
export function useVeiled(raw: Atlas): Atlas {
  const marks = useMarks();
  const { scores, teams, named } = usePrefs();
  return useMemo(
    () => veilAtlas(raw, marks, scores, teams, named),
    [raw, marks, scores, teams, named],
  );
}

/**
 * The indexed world, with the viewer's own follows and marks applied, and what they follow
 * read in where the screens do not have it at hand: a team between its events, a player who has
 * left one, an event long over, every team of a followed organisation.
 */
export function useAtlas(): Atlas {
  const world = useWorld();
  const follows = useMine(world);
  const seen = useVeiled(useMemo(() => new Atlas({ ...world, follows }), [world, follows]));
  const named = useMemo(() => {
    const of = (...kinds: Follow["kind"][]) =>
      follows.filter((f) => kinds.includes(f.kind)).map((f) => f.id);
    return { events: of("tournament"), people: of("team", "player"), orgs: of("organization") };
  }, [follows]);
  return useArchived(seen, named.events, named.people, named.orgs).atlas;
}

/**
 * Below the most an account keeps (`convex/watchLater.ts`, 500): past it, the match revealed
 * longest ago is let go to make room. Its result hides again only if it is ever looked at again.
 */
const ROOM = 480;

/**
 * Reveal one match's hidden score: it is marked as watched, and shows as it is from then on, on
 * this device or, signed in, on every device. It names its sides with it (`veil`); how the
 * matches that led to it ended stays hidden until it is asked for.
 * Several at once are a whole event's, shown at one press. The names alone are `nameSides`.
 */
export function useReveal(): (which: string | string[]) => void {
  const marks = useMarks();
  const writer = useMarkWriter();
  return (which) => {
    const fresh = [which].flat();
    reveal(fresh);
    if (marks.length + fresh.length > ROOM) {
      const oldest = marks
        .filter((m) => m.kind === "match" && m.watched && !fresh.includes(m.id))
        .sort((a, b) => a.since.localeCompare(b.since))
        .slice(0, marks.length + fresh.length - ROOM);
      if (oldest.length)
        writer.remove(
          "match",
          oldest.map((m) => m.id),
        );
    }
    const since = new Date(nowMs()).toISOString();
    writer.set(fresh.map((id) => ({ kind: "match", id, since, watched: true })));
  };
}

/** Results shown again, hidden once more: the way back from `useReveal`. */
export function useHideAgain(): (ids: string[]) => void {
  const writer = useMarkWriter();
  return (ids) => writer.remove("match", ids);
}

export function useFollow(f: Follow): [boolean, () => void] {
  const world = useWorld();
  const device = useFollows(world.follows);
  const account = useAccountFollows();
  const follows = account ?? device;
  const toggle = useToggleFollow();
  const on = isFollowing(follows, f);
  return [
    on,
    () => {
      toggle(f);
      // A follow is a moment an account can be worth something (`invite.ts`). Signed in, the
      // offer of alerts comes with a team, a player or an event, not with a game: that sends none.
      if (!on && (account === null || f.kind !== "discipline"))
        noteFollow(follows.length + 1, account !== null);
    },
  ];
}
