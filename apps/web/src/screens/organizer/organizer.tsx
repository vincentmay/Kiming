import { type Atlas, countryName, dateRange, lastDayOf, money } from "@bearing/domain";
import {
  type HostedEvent,
  type Organizer,
  lettersOf,
  organizerById,
} from "@bearing/domain/organizers";
import { ArrowUpRight, ChevronDown, Trophy } from "lucide-react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";
import { useOrganizerEvents } from "~/data/organizers";
import { usePrefs } from "~/viewer/prefs";
import { useFold } from "~/ui/kept";
import { type Board, useBoard } from "~/view/board";
import { Back } from "~/parts/back";
import { Go } from "~/parts/go";
import { keepsResults } from "~/view/match";
import { sideOf, standIn } from "~/view/side";
import { More } from "~/ui/more";
import { CardSky } from "~/ui/sky/sky";
import { Facts } from "~/parts/people/facts";
import { Figures } from "~/parts/people/figures";
import { Disc } from "~/parts/marks/disc";
import { EventFace } from "~/parts/marks/event";
import { Flag } from "~/parts/marks/flag";
import { Ping } from "~/ui/ping";
import { Problem } from "~/ui/problem";
import { Segmented } from "~/ui/segmented";
import { TopCard } from "~/ui/sky/top-card";
import { WaitingList } from "~/ui/waiting";

/** Years open at first; the rest at the end of the list. */
const YEARS = 3;

/** Today, as the events write their days. */
function today(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** The organiser's own mark: the one its namesake series carries, else its letters. */
function markOf(org: Organizer, events: HostedEvent[]) {
  const image = org.markSeries
    ? events.find((e) => e.image && e.series?.toLowerCase() === org.markSeries!.toLowerCase())
        ?.image
    : undefined;
  return standIn({
    name: org.name,
    short: lettersOf(org),
    image,
    person: false,
  });
}

/** Who won an event, as the row shows it: the mark and name of the first winner. */
function Winner({ atlas, ids }: { atlas: Atlas; ids: string[] }) {
  const id = ids[0]!;
  const known = atlas.competitor(id);
  if (!known) return null;
  const side = sideOf(atlas, id);
  return (
    <span className="bx-hz-win">
      <Trophy size={14} aria-hidden />
      <Disc side={side} size={22} />
      <b>{side.name}</b>
    </span>
  );
}

/** One event in the organiser's list: its mark, name, days, tier, and who won it or its state. */
function EventRow({
  e,
  board,
  games,
}: {
  e: HostedEvent;
  board: Board;
  /** The list has events of several games: each says its own. */
  games: boolean;
}) {
  const { atlas, now } = board;
  const day = today(now);
  const running = e.start <= day && day <= e.end;
  // "Live" only while one of its matches is played; between match days it is under way.
  const live = running && atlas.matchesOf(e.id).some((m) => m.status === "live");
  const soon = e.start > day;
  const place = [e.city, e.country && countryName(e.country)].filter(Boolean).join(", ");
  return (
    <Go to={{ kind: "tournament", id: e.id }} className="bx-pp-li bx-hz-ev">
      <EventFace image={e.image} game={e.discipline} size={34} />
      <span className="bx-hz-evt">
        <b>{e.name}</b>
        <span className="bx-pp-evd">
          {games ? <span>{atlas.discipline(e.discipline).short}</span> : null}
          <span>{dateRange(e.start, soon || running ? e.end : lastDayOf(atlas, e))}</span>
          {place ? (
            <span className="bx-hz-where">
              <Flag country={e.country} />
              <span>{place}</span>
            </span>
          ) : null}
          <em data-t={e.tier} title="Kiming's grade of the event, S the biggest, then A to D">
            {e.tier}-tier
          </em>
        </span>
      </span>
      <span className="bx-hz-out">
        {live ? (
          <span className="bx-hz-live">
            <Ping />
            Live
          </span>
        ) : running ? (
          <small>Under way</small>
        ) : !soon && e.winners?.length ? (
          <Winner atlas={atlas} ids={e.winners} />
        ) : null}
        {e.prize ? <small>{money(e.prize.amount, e.prize.currency)}</small> : null}
      </span>
    </Go>
  );
}

/** A way into an event is no title: whoever comes through a qualifier has won nothing yet. */
const isQualifier = (e: HostedEvent) => /\bqualif|\b(open|closed)\s+q\w*\b/i.test(e.name);

/** The teams and players who won more than one of the organiser's events, the most first. */
function mostWins(events: HostedEvent[], atlas: Atlas): [string, number][] {
  const wins = new Map<string, number>();
  for (const e of events)
    for (const w of e.winners ?? []) if (atlas.competitor(w)) wins.set(w, (wins.get(w) ?? 0) + 1);
  return [...wins.entries()]
    .filter(([, n]) => n > 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
}

function MostWins({
  top,
  events,
  main,
  atlas,
}: {
  top: [string, number][];
  events: HostedEvent[];
  /** Whether qualifiers were left out of the count. */
  main: boolean;
  atlas: Atlas;
}) {
  return (
    <>
      <h2 className="bx-h2">
        Most titles
        <small>
          of {events.filter((e) => e.winners?.length).length} {main ? "main events" : "events"} with
          a known winner
        </small>
      </h2>
      <div className="bx-hz-champs">
        {top.map(([id, n]) => {
          const side = sideOf(atlas, id);
          const c = atlas.competitor(id)!;
          return (
            <Go
              key={id}
              to={{ kind: c.kind === "team" ? "team" : "player", id }}
              className="bx-hz-champ"
            >
              <Disc side={side} size={40} />
              <span>
                <b>{side.name}</b>
                <small>{atlas.discipline(c.discipline).short}</small>
              </span>
              <span className="bx-hz-n">
                <b>{n}</b>
                <small>titles</small>
              </span>
            </Go>
          );
        })}
      </div>
    </>
  );
}

/** Events of a year shown before the rest. */
const PER_YEAR = 8;

/**
 * One year's events, the latest first: the ones that count, with the qualifiers and small
 * cups (C and D) behind "All" where there are many.
 */
function Year({
  year,
  list,
  board,
  games,
}: {
  year: string;
  list: HostedEvent[];
  board: Board;
  games: boolean;
}) {
  const [all, setAll] = useFold(year);
  const big = list.filter((e) => /^[SAB]$/.test(e.tier));
  const first = (list.length > PER_YEAR && big.length ? big : list).slice(0, PER_YEAR);
  return (
    <section>
      <h2 className="bx-h2">
        {year}
        {list.length > first.length ? (
          <More open={all} count={list.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-panel bx-hz-evs">
        {(all ? list : first).map((e) => (
          <EventRow key={e.id} e={e} board={board} games={games} />
        ))}
      </div>
    </section>
  );
}

/** The events year by year, the latest first; the first few years, then the rest. */
function ByYear({ events, board, games }: { events: HostedEvent[]; board: Board; games: boolean }) {
  const [all, setAll] = useFold("byYear");
  const years = useMemo(() => {
    const by = new Map<string, HostedEvent[]>();
    for (const e of events) {
      const y = e.start.slice(0, 4);
      by.set(y, [...(by.get(y) ?? []), e]);
    }
    return [...by.entries()];
  }, [events]);
  return (
    <>
      {(all ? years : years.slice(0, YEARS)).map(([year, list]) => (
        <Year key={year} year={year} list={list} board={board} games={games} />
      ))}
      {years.length > YEARS && !all ? (
        <button type="button" className="bx-rec-more bx-hz-more" onClick={() => setAll(true)}>
          {years.length - YEARS} earlier {years.length - YEARS === 1 ? "year" : "years"}
          <ChevronDown size={15} aria-hidden />
        </button>
      ) : null}
    </>
  );
}

export function OrganizerPage({ organizerId }: { organizerId: string }) {
  const own = useBoard();
  const org = organizerById(organizerId);
  const { events: hosted, atlas, loading } = useOrganizerEvents(own.atlas, organizerId);
  const { scores } = usePrefs();
  // Who won is a result like any other: not said where the viewer has results hidden.
  const events = useMemo(
    () =>
      hosted.map((e) =>
        scores === "all" ||
        (scores === "followed" &&
          (atlas.world.follows.some((f) => f.kind === "tournament" && f.id === e.id) ||
            keepsResults(atlas.matchesOf(e.id))))
          ? { ...e, winners: undefined }
          : e,
      ),
    [hosted, scores, atlas],
  );
  const board: Board = { ...own, atlas };
  // The game picked is kept in the address: back from one of its events, it is still picked.
  const navigate = useNavigate();
  const picked = useLocation({ select: (l) => (l.search as { game?: string }).game });
  const game = picked && events.some((e) => e.discipline === picked) ? picked : "all";
  const setGame = (next: string) =>
    void navigate({
      to: ".",
      search: { game: next === "all" ? undefined : next } as never,
      replace: true,
      resetScroll: false,
    });
  if (!org)
    return (
      <>
        <Back />
        <Problem title="This organiser could not be found.">
          It may have been removed, or the link is wrong.
        </Problem>
      </>
    );
  const games = [...new Set(events.map((e) => e.discipline))];
  const listed = game === "all" ? events : events.filter((e) => e.discipline === game);
  const day = today(own.now);
  const now = listed.filter((e) => e.end >= day).reverse();
  const past = listed.filter((e) => e.end < day);
  const mixed = game === "all" && games.length > 1;
  const decided = listed.filter((e) => !isQualifier(e));
  const top = mostWins(decided, atlas);
  const place = [org.city, org.country].filter(Boolean).join(", ");
  // The archive begins somewhere: the figures say from when they count.
  const since = events.map((e) => e.start.slice(0, 4)).sort()[0];
  const figs = events.length
    ? [{ value: events.length.toLocaleString("en"), label: `Events since ${since}` }]
    : [];
  return (
    <>
      <Back />
      <TopCard className="bx-stage" data-live={now.some((e) => e.start <= day) ? "" : undefined}>
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <span className="bx-pp-mark">
              <Disc side={markOf(org, events)} size={84} />
            </span>
            <div>
              <h1>{org.name}</h1>
              <Facts
                facts={[
                  games.length > 0 && {
                    label: games.length > 1 ? "Games" : "Game",
                    value: games.map((x) => atlas.discipline(x).name).join(", "),
                  },
                  !!place && {
                    label: "Based in",
                    value: (
                      <>
                        <Flag country={org.country} />
                        {place}
                      </>
                    ),
                  },
                  !!org.founded && { label: "Founded", value: String(org.founded) },
                  !!org.parent && { label: "Part of", value: org.parent },
                ]}
              />
            </div>
            <Figures figs={figs} />
            {org.site ? (
              <div className="bx-eh-acts">
                <a
                  href={org.site}
                  target="_blank"
                  rel="noreferrer"
                  className="bx-btn"
                  data-k="quiet"
                >
                  {new URL(org.site).hostname.replace(/^www\./, "")}
                  <ArrowUpRight size={16} aria-hidden />
                </a>
              </div>
            ) : null}
          </div>
        </div>
      </TopCard>

      <div className={top.length ? "bx-cols2 bx-hz-cols" : "bx-hz-cols"}>
        <div>
          {games.length > 1 ? (
            <div className="bx-hz-games">
              <Segmented
                label="Game"
                value={game}
                onChange={setGame}
                options={[
                  { value: "all", label: "All" },
                  ...games.map((g) => ({ value: g, label: atlas.discipline(g).short })),
                ]}
              />
            </div>
          ) : null}
          {now.length ? (
            <>
              <h2 className="bx-h2">{now.some((e) => e.start <= day) ? "Now and next" : "Next"}</h2>
              <div className="bx-panel bx-hz-evs">
                {now.map((e) => (
                  <EventRow key={e.id} e={e} board={board} games={mixed} />
                ))}
              </div>
            </>
          ) : null}
          {past.length ? (
            <ByYear events={past} board={board} games={mixed} />
          ) : loading ? (
            <WaitingList />
          ) : !now.length ? (
            <p className="bx-hz-none">No events of {org.name} yet.</p>
          ) : null}
        </div>
        {top.length ? (
          <div>
            <MostWins
              top={top}
              events={decided}
              main={decided.length < listed.length}
              atlas={atlas}
            />
          </div>
        ) : null}
      </div>
    </>
  );
}
