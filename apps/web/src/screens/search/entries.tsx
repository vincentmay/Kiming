import { Trophy } from "lucide-react";
import type { ReactNode } from "react";
import type { Atlas, Follow } from "@bearing/domain";
import { lettersOf, type Organizer } from "@bearing/domain/organizers";
import type { Season } from "@bearing/domain/seasons";
import type { FidePlayer } from "~/data/fide";
import { notableOf } from "~/data/world/archive";
import { standing } from "~/parts/follow/standing";
import { defined, target } from "~/parts/follow/targets";
import { Disc } from "~/parts/marks/disc";
import { GameIcon } from "~/parts/marks/game";
import { fact, type FactIn } from "~/ui/facts";
import type { Board } from "~/view/board";
import { fideSide } from "~/view/fide-side";
import { standIn } from "~/view/side";

/** A row of search: where it leads, and what it says of the thing. */
export interface Entry {
  key: string;
  href?: string;
  disc: ReactNode;
  name: string;
  line: FactIn[];
  follow?: Follow;
}

/** Rows of a kind under its heading. */
export interface Group {
  label: string;
  entries: Entry[];
  /** How many there are, where only some are listed. */
  all?: number;
}

const PATHS = { team: "team", player: "player", tournament: "tournament", organization: "org" };

/** Where a followable thing's page is; a game's is its rankings. */
const hrefOf = ({ kind, id }: Follow) =>
  `/${kind === "discipline" ? "ranking" : PATHS[kind]}/${encodeURIComponent(id)}`;

/** The rows of teams, players, events, organisations and games, those that are known. */
export const entriesOf = (board: Board, follows: Follow[], names: Atlas = board.atlas): Entry[] =>
  follows
    .map((f) => target(names, f))
    .filter(defined)
    .map((t) => {
      const { kind, id } = t.follow;
      const told =
        kind === "discipline" ? gameLine(names, id) : lineOf({ ...board, atlas: names }, t);
      return {
        key: `${kind}:${id}`,
        href: hrefOf(t.follow),
        disc: t.disc,
        name: t.name,
        follow: t.follow,
        ...told,
      };
    });

/** A game says how much of it is on now; it has no "next match" of its own. */
function gameLine(atlas: Atlas, id: string): Pick<Entry, "line"> {
  const live = atlas.world.matches.filter(
    (m) => m.status === "live" && atlas.tournament(m.tournamentId)?.discipline === id,
  ).length;
  return { line: [fact.tag("Game"), live ? `${live} live now` : undefined] };
}

const WORDS = { team: "team", player: "player", tournament: "event", organization: "" };

/** Each row says what kind of thing it is ("CS2 team", "Chess player", "Organisation"), then how
    it stands. */
function lineOf(
  board: Board,
  { follow: { kind, id }, name, game }: NonNullable<ReturnType<typeof target>>,
): Pick<Entry, "name" | "line"> {
  const { atlas } = board;
  const word = WORDS[kind as keyof typeof WORDS];
  const what = fact.tag(kind === "organization" ? "Organisation" : game ? `${game} ${word}` : word);
  const now = standing(board, { kind, id });
  const player = kind === "player" ? atlas.player(id) : undefined;
  if (player?.discipline !== "chess") return { name, line: [what, undefined, now] };
  // A chess player is known by their whole name, and one of note by their years beside it: one
  // with nothing on says when they lived rather than "Nothing is scheduled".
  const known = notableOf(id);
  const years = known?.died
    ? `${known.born ?? ""}–${known.died}`
    : known?.born
      ? `Born ${known.born}`
      : undefined;
  return {
    name: player.name || name,
    line: [what, player.title, years && !atlas.matchesFor(id).length ? years : now],
  };
}

/** A season is a page of its own, which only its events lead to otherwise. */
export const seasonEntry = (s: Season): Entry => ({
  key: `season:${s.id}`,
  href: `/season/${encodeURIComponent(s.id)}`,
  disc: (
    <span className="bx-disc bx-disc-plain" style={{ "--s": "32px" } as never} aria-hidden>
      {s.game !== "multi" ? <GameIcon game={s.game} size={16} /> : <Trophy size={16} />}
    </span>
  ),
  name: s.name,
  line: [fact.tag("Season"), `${s.steps.filter((x) => !x.hidden).length} steps`],
});

/** A chess player from FIDE's own list. */
export const fideEntry = (p: FidePlayer): Entry => ({
  key: `fide:${p.id}`,
  href: `/player/${encodeURIComponent(p.id)}`,
  disc: <Disc size={32} side={fideSide(p.id, p.name, p)} />,
  name: p.name,
  line: [
    fact.tag("Chess player"),
    p.title,
    p.ratings[0] ? `FIDE ${p.ratings[0].value}` : undefined,
  ],
  follow: { kind: "player", id: p.id },
});

export const organizerEntry = (o: Organizer): Entry => ({
  key: `organizer:${o.id}`,
  href: `/organizer/${o.id}`,
  disc: (
    <Disc
      size={32}
      side={standIn({ name: o.name, short: lettersOf(o), image: undefined, person: false })}
    />
  ),
  name: o.name,
  line: [fact.tag("Organiser"), o.country],
});
