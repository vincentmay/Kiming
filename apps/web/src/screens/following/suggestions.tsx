import { type Atlas, type Follow, tournamentStatus } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, Plus, Star } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { useFollow } from "~/data/world/atlas";
import type { Board } from "~/view/board";
import { dayOf } from "~/view/events";
import { Go } from "~/parts/links";
import { plainName, sideOf } from "~/view/side";
import { useKept } from "~/parts/rows/match-row";
import { rankingLabel } from "~/view/ranking-systems";
import { Disc } from "~/parts/marks/disc";
import { EventFace } from "~/parts/marks/event";
import { fact, type FactIn, Meta } from "~/ui/facts";

const DAY = 24 * 60 * 60 * 1000;

interface Pick {
  follow: Follow;
  name: string;
  line: FactIn[];
  mark: ReactNode;
  game: string;
}

/** One thing to follow, as a card: a tap follows it, another lets it go again. */
function PickCard({ pick }: { pick: Pick }) {
  const [on, toggle] = useFollow(pick.follow);
  return (
    <div className="bx-pk" data-on={on ? "" : undefined}>
      <Go
        to={{ kind: pick.follow.kind, id: pick.follow.id }}
        className="bx-stretch"
        aria-label={pick.name}
      />
      {pick.mark}
      <button
        type="button"
        className="bx-pk-tg"
        aria-pressed={on}
        aria-label={on ? `Stop following ${pick.name}` : `Follow ${pick.name}`}
        onClick={toggle}
      >
        {on ? <Star size={14} aria-hidden /> : <Plus size={15} strokeWidth={2.6} aria-hidden />}
        {on ? "Following" : "Follow"}
      </button>
      <span>
        <b>{pick.name}</b>
        <small>
          <Meta facts={pick.line} />
        </small>
      </span>
    </div>
  );
}

const tier = { S: 0, A: 1, B: 2, C: 3, D: 4 } as const;

interface Standing {
  /** Lower is better; only compared within one game. */
  order: number;
  /** What it rests on, in a few words: "#3 Valve", "GM 2839", an event's name. */
  says: string;
}

/**
 * Who matters most in each game, best first. A game with a ranking uses it (Valve's for
 * Counter-Strike); one whose players carry a rating uses that (FIDE's for chess); for the rest
 * it is whoever plays in the biggest events Kiming knows of.
 */
function standings(atlas: Atlas): Map<string, { id: string; standing: Standing }[]> {
  const out = new Map<string, { id: string; standing: Standing }[]>();
  for (const d of atlas.world.disciplines) {
    const ranking = atlas.world.rankings.find((r) => r.discipline === d.id);
    // Named by who keeps it, as everywhere: "Valve #1" is not Kiming's own order.
    const keeper =
      d.id === "chess" ? "FIDE" : ranking ? rankingLabel(atlas, d.id).replace(/ ranking$/, "") : "";
    const ranked = (ranking?.entries ?? [])
      .map((e, i) => ({
        id: e.competitorId,
        standing: {
          order: i,
          says: `#${e.rank ?? i + 1} ${keeper === d.name ? "" : keeper}`.trim(),
        },
      }))
      .filter((e) => atlas.competitor(e.id)?.kind === d.competitor);
    if (ranked.length) {
      out.set(d.id, ranked);
      continue;
    }
    const rated = atlas.world.competitors
      .filter((c) => c.kind === "player" && c.discipline === d.id && c.rating)
      .map((c) => {
        const p = c as Extract<typeof c, { kind: "player" }>;
        const value = p.rating?.value ?? 0;
        return {
          id: p.id,
          standing: { order: -value, says: `FIDE ${value}` },
        };
      })
      .sort((a, b) => a.standing.order - b.standing.order);
    if (d.competitor === "player" && rated.length) {
      out.set(d.id, rated);
      continue;
    }
    // No ranking and no rating: the biggest event each one plays in, then how much they play.
    const seen = new Map<string, { best: number; games: number }>();
    for (const match of atlas.world.matches) {
      const t = atlas.tournamentOf(match);
      if (t.discipline !== d.id) continue;
      for (const side of match.sides) {
        const id = side.competitorId;
        if (!id || atlas.competitor(id)?.kind !== d.competitor) continue;
        const was = seen.get(id);
        const best = tier[t.tier];
        if (!was) seen.set(id, { best, games: 1 });
        else {
          was.games++;
          was.best = Math.min(was.best, best);
        }
      }
    }
    const playing = [...seen]
      .sort((a, b) => a[1].best - b[1].best || b[1].games - a[1].games)
      .map(([id], i) => ({ id, standing: { order: i, says: "" } }));
    if (playing.length) out.set(d.id, playing);
  }
  return out;
}

/** The first of each list, then the second of each, and so on: no one game fills the grid. */
function inTurn<T>(lists: T[][], most: number): T[] {
  const out: T[] = [];
  for (let i = 0; out.length < most && lists.some((l) => i < l.length); i++) {
    for (const list of lists) {
      const entry = list[i];
      if (entry !== undefined && out.length < most) out.push(entry);
    }
  }
  return out;
}

/** How many people are offered to someone who follows nothing yet, and to someone who does. */
const PEOPLE = 12;
const MORE = 4;
const EVENTS = 4;

/**
 * Things to follow, a tap each, at the end of Following: the names most people come for (the top
 * of each of My games, or of every game in turn) and the events on now; anyone else is a search
 * away. What is followed already is left out; `before` is what was when the page opened, so that
 * a card tapped here stays where it is, lit.
 */
export function useSuggestions(board: Board, before: Atlas) {
  const { atlas, now, times } = board;
  const had = (follow: Follow) =>
    follow.kind === "tournament"
      ? before.world.follows.some((f) => f.kind === "tournament" && f.id === follow.id)
      : before.followsCompetitor(follow.id);

  const best = useMemo(() => standings(atlas), [atlas]);
  const events = useMemo(() => {
    const on = new Set(atlas.live().map((m) => m.tournamentId));
    const days = (t: { start: string; end: string }) =>
      Math.round((Date.parse(`${t.end}T00:00:00Z`) - Date.parse(`${t.start}T00:00:00Z`)) / DAY) + 1;
    // The biggest first; among those, what is being played right now, and a week's event
    // before a league that runs for most of a year. The sections of one festival are one event.
    const whole = new Set<string>();
    return atlas.world.tournaments
      .filter((t) => tournamentStatus(atlas, t, now) === "live")
      .sort(
        (a, b) =>
          tier[a.tier] - tier[b.tier] ||
          Number(on.has(b.id)) - Number(on.has(a.id)) ||
          days(a) - days(b) ||
          a.start.localeCompare(b.start),
      )
      .filter((t) => {
        const key = t.series ?? t.name.split(/\s+/).slice(0, 4).join(" ");
        return whole.has(key) ? false : !!whole.add(key);
      })
      .map((t): Pick => {
        return {
          follow: { kind: "tournament", id: t.id },
          name: t.name,
          line: [
            fact.tag(atlas.discipline(t.discipline).short),
            dayOf(t, times.dayKey(now), times) ?? "",
          ],
          mark: <EventFace image={t.image} game={t.discipline} size={44} />,
          game: t.discipline,
        };
      })
      .filter((pick) => !had(pick.follow));
    // `had` follows from `before`, which does not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atlas, now]);

  const mine = before.world.follows.flatMap((f) => (f.kind === "discipline" ? [f.id] : []));
  const games = atlas.world.disciplines
    .map((d) => d.id as string)
    .filter((id) => best.has(id) || events.some((e) => e.game === id))
    .filter((id) => !mine.length || mine.includes(id));
  // Each game takes its turn: the first of each, then the second of each.
  const people = useMemo(() => {
    const lists = games.map((id) =>
      (best.get(id) ?? []).filter(
        (entry) => !had({ kind: atlas.competitor(entry.id)?.kind ?? "team", id: entry.id }),
      ),
    );
    return inTurn(lists, PEOPLE).map((entry) => entry.id);
    // `games` follows from `atlas` and `best`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atlas, best]);
  const picks: Pick[] = people.flatMap((id) => {
    const c = atlas.competitor(id);
    if (!c) return [];
    const discipline = atlas.discipline(c.discipline);
    const says = best.get(c.discipline)?.find((e) => e.id === id)?.standing.says;
    const live = atlas.world.matches.some(
      (m) => m.status === "live" && m.sides.some((s) => s.competitorId === id),
    );
    return [
      {
        follow: { kind: c.kind, id },
        name: plainName(atlas, id),
        // Where they stand, always in the same place; then that they play now.
        line: [fact.tag(discipline.short), says, live ? fact.live("Live") : undefined],
        mark: <Disc side={sideOf(atlas, id)} size={44} />,
        game: c.discipline,
      },
    ];
  });
  const on = inTurn(
    games.map((id) => events.filter((e) => e.game === id)),
    EVENTS,
  );
  // With games of their own chosen, only those are suggested from, and the heading says so.
  const of = mine.length
    ? games.length === 1
      ? atlas.discipline(games[0] as never).name
      : "my games"
    : undefined;
  return { people: picks, events: on, of };
}

/** The suggestions as cards; `few` is a row of them, with the rest at a press. */
export function Suggestions({
  picks,
  few,
}: {
  picks: ReturnType<typeof useSuggestions>;
  few: boolean;
}) {
  const [all, setAll] = useKept("suggestions");
  const people = few && !all ? picks.people.slice(0, MORE) : picks.people;
  return (
    <>
      {people.length ? (
        <>
          <h2 className="bx-h2">
            {picks.of ? `Popular in ${picks.of}` : "Popular teams and players"}
            <Link to="/search">
              Find others
              <ChevronRight size={15} aria-hidden />
            </Link>
          </h2>
          <div className="bx-pks">
            {people.map((p) => (
              <PickCard key={p.follow.id} pick={p} />
            ))}
          </div>
          {few && picks.people.length > MORE ? (
            <button
              type="button"
              className="lv-tiles-all"
              aria-expanded={all}
              onClick={() => setAll(!all)}
            >
              {all ? "Show fewer" : `Show ${picks.people.length - MORE} more`}
              <ChevronDown size={16} aria-hidden data-open={all ? "" : undefined} />
            </button>
          ) : null}
        </>
      ) : null}
      {picks.events.length ? (
        <>
          <h2 className="bx-h2">{picks.of ? `Events on now in ${picks.of}` : "Events on now"}</h2>
          <div className="bx-pks">
            {picks.events.map((p) => (
              <PickCard key={p.follow.id} pick={p} />
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}
