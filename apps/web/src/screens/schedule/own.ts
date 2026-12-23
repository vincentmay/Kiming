import { type Atlas, type Match, prominence, type Tournament } from "@bearing/domain";
import { gamesOf, upcomingForYou } from "~/view/live";
import { conditionOf } from "~/view/upcoming";

/** Which matches and events are the viewer's, and what goes first in a list made for them. */
export function ownOf(atlas: Atlas) {
  const followed = (kind: string) =>
    new Set<string>(atlas.world.follows.filter((f) => f.kind === kind).map((f) => f.id));
  // What the viewer follows includes matches a followed team only reaches by winning first.
  const coming = new Map(upcomingForYou(atlas).map((u) => [u.match.id, u]));
  // A game in My games is the viewer's too, as on Live: its matches count as theirs, and only
  // what they follow by name goes first.
  const picked = followed("discipline");
  const events = followed("tournament");
  const games = gamesOf(atlas);

  /** Followed by name, or a match one of theirs may get to. */
  const mine = (m: Match) => atlas.isFollowed(m) || coming.has(m.id);
  // The viewer's own games come before the rest, as their own leagues do in a football app; a
  // game put into My games by name goes before one that only comes with a followed team: adding
  // a game is seen at once, in the order of the day.
  const gameRank = (t: Tournament) =>
    picked.has(t.discipline) ? 0 : !games.size || games.has(t.discipline) ? 1 : 2;

  return {
    mine,
    /** Theirs by name or by its game. */
    yours: (m: Match) => mine(m) || picked.has(atlas.tournamentOf(m).discipline),
    /** Under what condition a followed team is in a match: "If Vitality win". */
    condition: (m: Match) => {
      const u = coming.get(m.id);
      return u && conditionOf(atlas, u);
    },
    follows: (t: Tournament) => events.has(t.id),
    gameRank,
    // Within the viewer's games, and then among the rest, the bigger events first (`prominence`:
    // the tier, the event's name, its field), so a World Championship stands above a small
    // event of its tier.
    tier: (t: Tournament) => gameRank(t) * 100_000 - prominence(atlas, t),
  };
}

export type Own = ReturnType<typeof ownOf>;
