import type { ReactNode } from "react";
import type { Atlas, Follow } from "@bearing/domain";
import { Disc } from "~/parts/marks/disc";
import { EventFace } from "~/parts/marks/event";
import { GameIcon } from "~/parts/marks/game";
import { fact, type FactIn } from "~/ui/facts";
import { orgById, orgSide, teamsOf } from "~/view/orgs";
import { sideOf, type SideView } from "~/view/side";

export function target(atlas: Atlas, follow: Follow): Target | undefined {
  const plain = (icon: ReactNode) => (
    <span className="bx-disc bx-disc-plain" style={{ "--s": "26px" } as never} aria-hidden>
      {icon}
    </span>
  );
  switch (follow.kind) {
    case "team":
    case "player": {
      const c = atlas.competitor(follow.id);
      if (!c) return undefined;
      // A small disc is too small for letters beside a mark; one with no mark keeps its
      // letters, or it would be an empty circle (dark on a dark ground).
      const own = sideOf(atlas, follow.id);
      const side = { ...own, short: own.image ? "" : own.short };
      const game = atlas.discipline(c.discipline).short;
      return {
        follow,
        name: side.name,
        kind: [fact.tag(game), c.kind === "team" ? "Team" : "Player"],
        game,
        disc: <Disc side={side} size={26} />,
        side,
      };
    }
    case "organization": {
      const o = orgById(atlas, follow.id);
      if (!o) return undefined;
      // An organisation has no mark of its own: its best team's stands for it (`orgs.ts`).
      const teams = teamsOf(atlas, o);
      const games = [...new Set(teams.map((c) => atlas.discipline(c.discipline).short))];
      const side: SideView = { ...orgSide(atlas, o, teams), short: "" };
      return {
        follow,
        name: o.name,
        kind: [...games.map(fact.tag), "Organisation"],
        disc: <Disc side={side} size={26} />,
      };
    }
    case "tournament": {
      const t = atlas.tournament(follow.id);
      if (!t) return undefined;
      return {
        follow,
        name: t.name,
        kind: [fact.tag(atlas.discipline(t.discipline).short), "Event"],
        game: atlas.discipline(t.discipline).short,
        // The event's own mark where it has one, as on its page; its game's sign where not.
        disc: <EventFace image={t.image} game={t.discipline} size={26} />,
      };
    }
    case "discipline": {
      const d = atlas.world.disciplines.find((x) => x.id === follow.id);
      if (!d) return undefined;
      return {
        follow,
        name: d.name,
        kind: ["Game"],
        disc: plain(<GameIcon game={d.id} size={14} />),
      };
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Search

/** Everything that can be found, with the words it answers to. */
export function everything(
  atlas: Atlas,
): { follow: Follow; words: string; game?: string; group: string }[] {
  const { world } = atlas;
  return [
    ...world.competitors.map((c) => ({
      follow: { kind: c.kind, id: c.id } satisfies Follow,
      words:
        c.kind === "team"
          ? `${c.name} ${c.short} ${atlas.discipline(c.discipline).name}`
          : `${c.handle} ${c.name ?? ""}`,
      game: atlas.discipline(c.discipline).short,
      group: c.kind === "team" ? "Teams" : "Players",
    })),
    ...world.tournaments.map((t) => ({
      follow: { kind: "tournament", id: t.id } satisfies Follow,
      words: `${t.name} ${t.short} ${t.series ?? ""} ${atlas.discipline(t.discipline).name}`,
      game: atlas.discipline(t.discipline).short,
      group: "Events",
    })),
    ...world.organizations.map((o) => ({
      follow: { kind: "organization", id: o.id } satisfies Follow,
      words: o.name,
      group: "Organisations",
    })),
    ...world.disciplines.map((d) => ({
      follow: { kind: "discipline", id: d.id } satisfies Follow,
      words: `${d.name} ${d.short} ${d.id} rankings ratings`,
      group: "Games",
    })),
  ];
}

// ---------------------------------------------------------------------------------------------
// Things that can be followed: a team, a player, an event, a whole game, an organisation

export interface Target {
  follow: Follow;
  name: string;
  /** What kind of thing it is, in words, with its game as a chip. */
  kind: FactIn[];
  /** The game's short name, for a team or player: two teams of one organisation share a name. */
  game?: string;
  /** Its disc: a colour for teams, players and organisations; an icon for the rest. */
  disc: ReactNode;
  side?: SideView;
}

export function defined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

/** A game typed is what was meant before any team named after it, so games come first. */
export const GROUPS = ["Games", "Teams", "Players", "Events", "Organisations"];
