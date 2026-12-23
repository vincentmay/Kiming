import { type Atlas, type Follow, type Match, prominence, type Tournament } from "@bearing/domain";
import { factsOf } from "~/ui/facts";
import type { Board } from "~/view/board";
import { families, undated } from "~/view/events";
import {
  bundle,
  byWeight,
  closeness,
  forYou,
  gamesOf,
  type Listed,
  soonWeight,
  type Upcoming,
} from "~/view/live";
import { type MatchView, sidesKnown } from "~/view/match";
import { orgById } from "~/view/orgs";
import { plainName } from "~/view/side";
import { capital } from "~/view/words";
import { DAY, HOUR } from "@bearing/domain/days";

/*
 * Live answers three questions, in this order: what is on now, what is next, and what just
 * happened. On top, one match on the sky card; under it every other match being played, as a
 * row of tiles that put their match on the card. Then the matches still to come, a day at a
 * time, with the latest results beside them.
 */

export const matchesOf = (item: Listed): Match[] =>
  item.kind === "match" ? [item.match] : item.matches;

export const timeOf = (item: Listed): string => matchesOf(item)[0]!.scheduledAt;

/** Why a match is in front, in a few words, and whether the reason is the viewer's own. */
export function reason(atlas: Atlas, match: Match, game?: string): { why?: string; mine: boolean } {
  const followed = match.sides
    .map((s) => s.competitorId)
    .find((id) => id && atlas.followsCompetitor(id));
  const mine = atlas.isFollowed(match);
  if (match.status === "finished") return { why: "Latest result", mine: false };
  if (match.status === "live") {
    if (followed) return { why: `You follow ${plainName(atlas, followed)}`, mine: true };
    if (mine) {
      const event = atlas.tournamentOf(match);
      const own = atlas.world.follows.some((f) => f.kind === "tournament" && f.id === event.id);
      // Where who came through is hidden, it may be them.
      const who = atlas.world.follows.find(
        (f) => f.kind !== "tournament" && atlas.touches(match, f),
      );
      const name = who && nameOf(atlas, who);
      return {
        why: own ? `You follow ${event.short}` : name ? `${name} may be playing` : undefined,
        mine: true,
      };
    }
    const live = atlas.live();
    // The only one being played is not the biggest of anything.
    if (live.length < 2) return { why: undefined, mine: false };
    const short = game && atlas.discipline(atlas.tournamentOf(match).discipline).short;
    return {
      why:
        biggest(atlas, match, live) ?? (short ? `Biggest in ${short} now` : "Biggest match on now"),
      mine: false,
    };
  }
  if (mine) return { why: "Your next match", mine: true };
  return { why: "Biggest match coming up", mine: false };
}

/**
 * "Biggest in LoL": why a match leads that is not the biggest of all being played, but of a game
 * the viewer cares for. Said for what it is, and nothing where it is the biggest after all.
 */
function biggest(atlas: Atlas, match: Match, among: Match[]): string | undefined {
  const order = byWeight(atlas);
  if (!among.some((m) => order(m, match) < 0)) return undefined;
  const game = atlas.tournamentOf(match).discipline;
  const own = atlas.world.follows.some((f) => f.kind === "discipline" && f.id === game);
  return `Biggest in ${atlas.discipline(game).short}${own ? ", one of your games" : ""}`;
}

/** Names that say nothing beside the event's own: "Matches", "Rounds", "Round robin". */
function plain(name: string | undefined, t: Tournament): boolean {
  return (
    !name ||
    /^(matches|games|main|main event|rounds?|round robin|swiss)$/i.test(name.trim()) ||
    name === t.name
  );
}

/** Where in its event a match is: "Round 9", "Stage 2, Round 3", "Playoffs". */
export function partOf(atlas: Atlas, match: Match): string | undefined {
  const t = atlas.tournamentOf(match);
  const stage = atlas.stageOf(match);
  const round = atlas.roundOf(match);
  const stageName = plain(stage.name, t) ? undefined : stage.name;
  if (round && !plain(round.name, t)) {
    // "Round 3" alone does not say which part of a Major it is in.
    if (stageName && t.stages.length > 1 && /^round\b/i.test(round.name))
      return `${stageName}, ${round.name}`;
    return round.name;
  }
  return stageName;
}

/** What is happening in a match being played, in the fewest words: "Map 2", "move 34", "Break". */
export function nowIn(view: MatchView): string {
  // A hidden score hides which map is on too: the third map would say it stands 1–1.
  if (view.veiled) return "Live";
  // The same words in every game: which map or game is on, or the move of a single game.
  const { match, game } = view;
  if (game && match.bestOf > 1) {
    const unit = view.discipline.unit.one;
    return `${capital(unit)} ${match.games.indexOf(game) + 1}`;
  }
  if (game?.chess) return `Move ${game.chess.move ?? 1}`;
  if (view.solo) {
    const last = factsOf(view.status.replace(/^Live(?: · )?/, "")).at(-1) ?? "";
    // Who leads is said by the tile itself.
    return !last || / leads?$/.test(last) ? "Live" : last;
  }
  if (game) return factsOf(view.status.replace(/^Live(?: · )?/, "")).at(-1) ?? "";
  // Between two games there is no room for who took the last one: the score says.
  return "Break";
}

/** Rows of one event that a list holds at most, so that one tournament does not fill it. */
const OF_ONE = 4;

/** Rows of the viewer's own, and of the rest: each has its room, so that neither hides the other. */
const OWN = 6;

const REST = 6;

/** So many of those about to begin are never left out for one that matters more. */
const SOONEST = 3;

/** Rows where nothing is followed and there is one list. */
const ALL = 8;

/** The few that matter most of a list, by `weigh`, then in the order `order` puts them. */
function topOf(
  items: Listed[],
  own: ((item: Listed) => boolean) | undefined,
  weigh: (item: Listed) => number,
  order: (a: Listed, b: Listed) => number,
  /** What stands whatever else there is. */
  sure: (item: Listed) => boolean = () => false,
) {
  const had = new Map<string, number>();
  const best = [...items]
    .sort((a, b) => Number(sure(b)) - Number(sure(a)) || weigh(b) - weigh(a))
    .filter((item) => {
      const event = matchesOf(item)[0]!.tournamentId;
      had.set(event, (had.get(event) ?? 0) + 1);
      return had.get(event)! <= OF_ONE;
    });
  if (!own) return best.slice(0, ALL).sort(order);
  const ours = best.filter(own).slice(0, OWN);
  return [...ours, ...best.filter((item) => !own(item)).slice(0, REST)].sort(order);
}

/**
 * The matches as rows, without the one on the card above. Its round is folded with it, so that a
 * round of three boards says three, and is left out only where the card already shows all of it.
 */
const rest = (atlas: Atlas, matches: Match[], skip: string | undefined): Listed[] =>
  bundle(atlas, matches).filter((item) => matchesOf(item).some((m) => m.id !== skip));

/**
 * The matches still to come: the next day and a half, the viewer's own within the week, the ones
 * that matter most where there are many (a round of forty boards as one row). With nothing in the
 * day and a half, the next day that has something.
 */
export function nextOf(
  board: Pick<Board, "atlas" | "now" | "times">,
  mine: Upcoming[],
  skip: string | undefined,
  own: ((item: Listed) => boolean) | undefined,
): Listed[] {
  const { atlas, now } = board;
  const games = gamesOf(atlas);
  const iffy = new Set(mine.filter((u) => u.conditional).map((u) => u.match.id));
  // One whose sides a hidden result decides is known all the same: it is tomorrow's final.
  const known = (m: Match) =>
    sidesKnown(atlas, m) ||
    m.sides.some((s) => s.maybe?.length) ||
    atlas.isFollowed(m) ||
    iffy.has(m.id);
  const coming = atlas.world.matches.filter((m) => m.status === "scheduled");
  // One of My games with nothing in the day and a half: its next match, however far off.
  const later = atlas.world.follows.flatMap((f) =>
    f.kind === "discipline"
      ? (coming
          .filter((m) => atlas.tournamentOf(m).discipline === f.id && known(m))
          .filter((m) => Date.parse(m.scheduledAt) > now)
          .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0] ?? [])
      : [],
  );
  // A board that begins late in a round being played belongs to that round, which is live.
  const playing = new Set(atlas.live().map((m) => m.tournamentId));
  let near = coming.filter((m) => {
    const at = Date.parse(m.scheduledAt);
    if (at < now - 3 * HOUR || (at < now && playing.has(m.tournamentId))) return false;
    if (at <= now + 36 * HOUR) return known(m);
    return at <= now + 7 * DAY && (atlas.isFollowed(m) || iffy.has(m.id));
  });
  if (!near.some((m) => Date.parse(m.scheduledAt) <= now + 36 * HOUR)) {
    const after = coming
      .filter((m) => Date.parse(m.scheduledAt) > now && known(m))
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    const day = after[0] ? board.times.dayKey(after[0].scheduledAt) : undefined;
    near = [...near, ...after.filter((m) => board.times.dayKey(m.scheduledAt) === day)];
  }
  near = [...new Set([...near, ...later])].sort((a, b) =>
    a.scheduledAt.localeCompare(b.scheduledAt),
  );
  const weigh = (item: Listed) =>
    Math.max(
      ...matchesOf(item).map(
        (m) =>
          soonWeight(atlas, m, now) +
          (atlas.isFollowed(m) || iffy.has(m.id) ? 100_000 : 0) +
          (forYou(atlas, m, games) ? 50_000 : 0) -
          (closeness(atlas, m, games) < 4 ? 0 : 50_000),
      ),
    );
  // The very next to begin are always there: a list that opens on 21:30 says nothing is on at 20:00.
  const first = near.filter((m) => Date.parse(m.scheduledAt) <= now + 2 * HOUR).slice(0, SOONEST);
  return topOf(
    rest(atlas, near, skip),
    own,
    weigh,
    (a, b) => timeOf(a).localeCompare(timeOf(b)),
    (item) => matchesOf(item).some((m) => first.includes(m)),
  );
}

/**
 * The latest results: the last day and a half, the viewer's own of the week; on a quiet stretch
 * the latest there are. The viewer's own and those that mattered most, newest first.
 */
export function resultsOf(
  board: Pick<Board, "atlas" | "now">,
  skip: string | undefined,
  own: ((item: Listed) => boolean) | undefined,
): Listed[] {
  const { atlas, now } = board;
  const games = gamesOf(atlas);
  let done = atlas.world.matches.filter((m) => {
    if (m.status !== "finished") return false;
    const at = Date.parse(m.scheduledAt);
    return at <= now && (at >= now - 36 * HOUR || (at >= now - 7 * DAY && atlas.isFollowed(m)));
  });
  if (!done.length)
    done = atlas
      .recent(new Date(now).toISOString())
      .filter((m) => m.id !== skip)
      .slice(0, 24);
  // The latest of each game in My games and of whoever is followed, however long ago.
  const latest = atlas.world.follows.flatMap((f) => {
    if (f.kind === "tournament") return [];
    let last: Match | undefined;
    for (const m of atlas.world.matches)
      if (
        m.status === "finished" &&
        (!last || m.scheduledAt > last.scheduledAt) &&
        (f.kind === "discipline" ? atlas.tournamentOf(m).discipline === f.id : atlas.touches(m, f))
      )
        last = m;
    return last ?? [];
  });
  done = [...new Set([...done, ...latest])];
  done.sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
  const weigh = (item: Listed) =>
    Math.max(
      ...matchesOf(item).map(
        (m) =>
          prominence(atlas, atlas.tournamentOf(m)) -
          4 * ((now - Date.parse(m.scheduledAt)) / HOUR) +
          // Today's results first, the viewer's own of the last day and a half above all; the
          // viewer's older ones only where there is room.
          (now - Date.parse(m.scheduledAt) < 18 * HOUR ? 20_000 : 0) +
          (atlas.isFollowed(m)
            ? now - Date.parse(m.scheduledAt) < 36 * HOUR
              ? 100_000
              : 10_000
            : 0) -
          (closeness(atlas, m, games) < 4 ? 0 : 50_000),
      ),
    );
  return topOf(rest(atlas, done, skip), own, weigh, (a, b) => timeOf(b).localeCompare(timeOf(a)));
}

/**
 * With nothing within the day and a half: the events that begin before the next known match,
 * those that matter most, in the order they begin.
 */
export function beginningOf(
  { atlas, now, times }: Pick<Board, "atlas" | "now" | "times">,
  next: Listed[],
  game: string | undefined,
): Tournament[] {
  const first = next[0] ? timeOf(next[0]) : undefined;
  if (first && Date.parse(first) <= now + 36 * HOUR) return [];
  const [today, until] = [times.dayKey(now), first ? times.dayKey(first) : undefined];
  // Those whose first matches are listed right under them are not said twice.
  const listed = new Set(next.map((item) => matchesOf(item)[0]!.tournamentId));
  const begins = atlas.world.tournaments
    .filter((t) => (!game || t.discipline === game) && !listed.has(t.id))
    .filter((t) => t.start > today && (!until || t.start <= until))
    .filter((t) => Date.parse(t.start) <= now + 21 * DAY)
    .sort((x, y) => x.start.localeCompare(y.start))
    .filter((t, i, all) => all.findIndex((o) => undated(o.name) === undated(t.name)) === i);
  return families(begins, (t) => t)
    .map((group) => group[0]!)
    .sort((x, y) => prominence(atlas, y) - prominence(atlas, x))
    .slice(0, 5)
    .sort((x, y) => x.start.localeCompare(y.start));
}

/** What the viewer follows that has nothing on and nothing coming. */
export function idleOf(atlas: Atlas, now: number): Follow[] {
  const busy = (f: Follow) =>
    atlas.world.matches.some(
      (m) =>
        (m.status === "live" || (m.status === "scheduled" && Date.parse(m.scheduledAt) > now)) &&
        (f.kind === "discipline" ? atlas.tournamentOf(m).discipline === f.id : atlas.touches(m, f)),
    );
  return atlas.world.follows.filter((f) => f.kind !== "tournament" && !busy(f) && nameOf(atlas, f));
}

/** What a followed thing is called in a sentence; a game by its short name. */
export function nameOf(atlas: Atlas, f: Follow): string | undefined {
  if (f.kind === "discipline") return atlas.world.disciplines.find((d) => d.id === f.id)?.short;
  if (f.kind === "organization") return orgById(atlas, f.id)?.name;
  return atlas.competitor(f.id) ? plainName(atlas, f.id) : undefined;
}

/** The result to show where nothing is on: of the last day with any, the one that matters most. */
export function latestOf(atlas: Atlas, now: number): Match | undefined {
  const done = atlas.recent(new Date(now).toISOString());
  const last = done[0] ? Date.parse(done[0].scheduledAt) : 0;
  return done.filter((m) => last - Date.parse(m.scheduledAt) < DAY / 2).sort(byWeight(atlas))[0];
}
