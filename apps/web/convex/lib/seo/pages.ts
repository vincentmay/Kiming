import { Reader } from "../share/reader";
import type { Answer } from "./answer";
import { anEvent } from "./event";
import { aMatch } from "./match";
import { anOrg } from "./org";
import { aPlayer } from "./player";
import { aRanking, eras, everyRanking } from "./ranking";
import { aSeason } from "./season";
import { aTeam } from "./team";

/** The kinds of page there are, by the first word of their address. */
export const PAGES = {
  match: aMatch,
  team: aTeam,
  player: aPlayer,
  tournament: anEvent,
  ranking: aRanking,
  rankings: everyRanking,
  org: anOrg,
  season: aSeason,
  eras,
} satisfies Record<string, (r: Reader, id: string) => Promise<Answer>>;

export type PageKind = keyof typeof PAGES;

export const isPage = (kind: string): kind is PageKind => Object.hasOwn(PAGES, kind);

/**
 * A page the app puts together itself though the store does not have it: a chess player the
 * store has in no event, looked up in FIDE's list, and a club made of its teams' names.
 */
export const appsOwn = (kind: PageKind, id: string) =>
  kind === "org" || (kind === "player" && /^fide-\d+$/.test(id));
