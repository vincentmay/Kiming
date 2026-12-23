import type { Atlas, Follow, Tournament } from "@bearing/domain";
import { DAY } from "@bearing/domain/days";
import { ORGANIZERS } from "@bearing/domain/organizers";
import { SEASONS } from "@bearing/domain/seasons";
import type { FidePlayer } from "~/data/fide";
import { notableOf } from "~/data/world/archive";
import { everything, GROUPS } from "~/parts/follow/targets";
import type { Board } from "~/view/board";
import { fold, rankOf } from "~/view/find";
import { entriesOf, fideEntry, type Group, organizerEntry, seasonEntry } from "./entries";

/** Results of a kind shown before all of them are asked for, and then. */
const SHOWN = 5;
const MOST = 40;

/** Words that name events and not who plays in them: with one typed, events come first. */
const EVENT_WORDS =
  /\b(majors?|masters|cups?|worlds?|leagues?|championships?|opens?|finals?|invitational|series|season|challengers?|classic|festival|memorial|qualifiers?|tournament)\b/;

/** Names of a club's other teams. */
const SECOND =
  /\b(academy|youth|junior|juniors|javelins|challengers?|rising|prodigy|nxt|gc|fe|female|women)\b/i;

type Thing = ReturnType<typeof everything>[number];

/** How far off an event is, in days: one under way is at hand. */
function awayOf(t: Tournament, now: number): number {
  const from = (Date.parse(t.start) - now) / DAY;
  const to = (now - Date.parse(t.end) - DAY) / DAY;
  // One long over is further than one as long ahead: what is coming is looked for more.
  return Math.max(from, to * 2, 0);
}

/** What sorts a thing among those that answer equally well. */
function weighed(atlas: Atlas, { kind, id }: Follow) {
  const team = kind === "team" ? atlas.team(id) : undefined;
  // A chess player of note is matched by every name they go by ("bobby fischer", "michail tal"),
  // and the better known comes first.
  const known = kind === "player" ? notableOf(id) : undefined;
  return {
    team,
    aka: known?.aka ?? [],
    fame: known?.fame ?? 0,
    // A club's first team comes before its youth and its academy.
    second: team && SECOND.test(team.name) ? 1 : 0,
  };
}

/** The short and full names a thing is that thing by, before any name that merely begins so:
    a team's ("navi", "hle"), a game's ("lol"). */
function namesOf(atlas: Atlas, { kind, id }: Follow): string[] {
  if (kind === "discipline") {
    const game = atlas.world.disciplines.find((d) => d.id === id);
    return game ? [game.id, game.short, game.name] : [];
  }
  const team = kind === "team" ? atlas.team(id) : undefined;
  return team ? [team.short] : [];
}

/**
 * All that answers what was typed, best first. A name that starts with it comes before one with a
 * word that does, then one that only contains it, then one a letter away from it (a typo, a
 * missing accent).
 */
function hitsOf(atlas: Atlas, typed: string, now: number) {
  const hits = everything(atlas)
    .map((x) => {
      const { aka, fame, second } = weighed(atlas, x.follow);
      const t = x.follow.kind === "tournament" ? atlas.tournament(x.follow.id) : undefined;
      const rank = namesOf(atlas, x.follow).some((n) => fold(n) === typed)
        ? -1
        : Math.min(
            rankOf(fold(x.words), typed, fold(x.game ?? "")),
            ...aka.map((name) => rankOf(fold(name), typed)),
          );
      return { ...x, rank, second, fame, away: t ? awayOf(t, now) : 0 };
    })
    .filter((x) => x.rank < 4)
    .sort((a, b) => a.rank - b.rank || a.second - b.second || b.fame - a.fame || a.away - b.away);
  // Where a word of a name starts with what was typed, the letters somewhere inside another
  // ("iem" in Yemelin) and a slip of a finger are noise beside it.
  const best = hits[0]?.rank ?? 4;
  return { best, hits: best <= 1 ? hits.filter((x) => x.rank <= 1) : hits };
}

/** Who goes by one of two names typed together. */
function namedOf(atlas: Atlas, name: string): Follow[] {
  const rank = (x: Thing, team: { name: string; short: string } | undefined) =>
    // Two letters are a name only where they are all of it ("t1").
    name.length > 2 || [team?.name, team?.short].some((n) => n && fold(n) === name)
      ? rankOf(fold(x.words), name)
      : 4;
  return everything(atlas)
    .filter((x) => x.follow.kind !== "tournament")
    .map((x) => {
      const { team, fame, second } = weighed(atlas, x.follow);
      const near = atlas.matchesFor(x.follow.id).length ? 0 : 1;
      return { follow: x.follow, second, near, fame, rank: rank(x, team) };
    })
    .filter((x) => x.rank < 2)
    .sort((a, b) => a.second - b.second || b.fame - a.fame || a.near - b.near || a.rank - b.rank)
    .slice(0, 4)
    .map((x) => x.follow);
}

/** What answers what was typed, by kind. */
export function foundFor(
  /** What was typed, folded as names are for comparing. */
  typed: string,
  {
    board,
    found,
    pair,
    fide,
    isWide,
  }: {
    board: Board;
    /** The world with everything in it that the store found by this name. */
    found: Atlas;
    /** Two names typed together, where nothing answers to both. */
    pair: string[];
    fide: FidePlayer[];
    /** Whether all of a group were asked for. */
    isWide: (label: string) => boolean;
  },
): Group[] {
  const { best, hits } = hitsOf(found, typed, board.now);
  const out: Group[] = [];
  // Of two names each has a group of its own, before whatever else answers.
  for (const name of pair) {
    const entries = entriesOf(board, namedOf(found, name), found);
    if (entries.length) out.push({ label: `Named “${name}”`, entries });
  }
  const events = EVENT_WORDS.test(typed);
  // The kind of what fits best comes first ("vit": the organisation Team Vitality before
  // players whose name merely starts so); among equals, the usual order of kinds.
  const top = (label: string) =>
    events && label === "Events" ? -1 : (hits.find((h) => h.group === label)?.rank ?? 9);
  const order = [...GROUPS].sort(
    (x, y) => top(x) - top(y) || GROUPS.indexOf(x) - GROUPS.indexOf(y),
  );
  for (const label of order) {
    const all = hits.filter((h) => h.group === label);
    const listed = all.slice(0, isWide(label) ? MOST : SHOWN).map((h) => h.follow);
    const entries = entriesOf(board, listed, found);
    if (entries.length) out.push({ label, entries, all: Math.min(all.length, MOST) });
  }
  const seasons = SEASONS.filter((s) => rankOf(fold(s.name), typed) <= 1).slice(0, SHOWN);
  if (seasons.length)
    out[events ? "unshift" : "push"]({ label: "Seasons", entries: seasons.map(seasonEntry) });
  // Chess players who are in no event Kiming has. A group of their own, under what Kiming
  // follows: names off FIDE's list are many, and a stranger's namesake should not stand before
  // the team that was meant.
  const others = (pair.length ? [] : fide)
    .filter((p) => !found.player(p.id) && (best > 1 || rankOf(fold(p.name), typed) <= 1))
    .slice(0, SHOWN);
  if (others.length)
    out.push({ label: "Other chess players, from FIDE's list", entries: others.map(fideEntry) });
  // Who runs events: Kiming's own list (`organizers.ts`), by brand and company name.
  const hosts = ORGANIZERS.map((o) => ({
    o,
    rank: Math.min(rankOf(fold(o.name), typed), rankOf(fold(o.full ?? ""), typed)),
  }))
    .filter((x) => x.rank < 4)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, SHOWN);
  const [host] = hosts;
  // An organiser whose name is what was typed ("pgl") comes first, before its events.
  if (host)
    out[host.rank === 0 && fold(host.o.name) === typed ? "unshift" : "push"]({
      label: "Organisers",
      entries: hosts.map(({ o }) => organizerEntry(o)),
    });
  return out;
}
