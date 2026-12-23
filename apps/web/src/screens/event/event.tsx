import {
  type EventRead,
  type Fate,
  type Match,
  type Tournament,
  champion,
  countryName,
  dateRange,
  money,
  ordinal,
  readEvent,
  routeOf,
  tournamentStatus,
} from "@bearing/domain";
import { Link, useLocation, useNavigate, useSearch } from "@tanstack/react-router";
import {
  Building2,
  CalendarDays,
  ChevronRight,
  Clock3,
  Eye,
  EyeOff,
  Flag as Flag2,
  Globe,
  ListOrdered,
  MapPin,
  ScrollText,
  Play,
  Star,
  Trophy,
  Tv,
  LayoutGrid,
} from "lucide-react";
import { type CSSProperties, Fragment, type ReactNode, useMemo, useRef } from "react";
import { hostsOf, organizerById } from "@bearing/domain/organizers";
import { boardOf, scoreLine } from "~/view/live";
import { useToggleFollow } from "~/viewer/account/follows";
import { isFollowing } from "~/viewer/follows";
import { useFollow } from "~/data/world/atlas";
import { useWorld } from "~/data/world/world";
import { type Board, useBoard } from "~/view/board";
import { useWide } from "~/ui/wide";
import { leadOf } from "~/parts/front/lead";
import { Back } from "~/parts/back";
import { Go } from "~/parts/go";
import { useVisit } from "~/viewer/visit";
import { Source, timeControlOf } from "~/screens/match/match";
import { usePrefs } from "~/viewer/prefs";
import { useHideAgain, useMarks, useReveal } from "~/data/world/atlas";
import { keepsResults, type MatchView } from "~/view/match";
import { plainName, sideOf } from "~/view/side";
import { LeadsOfPlace } from "~/parts/stages/leads";
import { EventParts, EventPath } from "~/parts/stages/event-path";
import { ShowAll } from "~/ui/show-all";
import { PoolDrawing } from "~/parts/stages/pool";
import { MatchRow } from "~/parts/rows/match-row";
import { RoundLine } from "~/parts/rows/round-line";
import { useFold } from "~/ui/kept";
import { CardSky, light } from "~/ui/sky/sky";
import { EventLeads, SeasonOfEvent, useCarried, useEventStep } from "~/screens/season/season";
import { TeamTable } from "~/parts/stages/team-table";
import { boardsMissing } from "~/parts/stages/standings";
import { until } from "~/view/time";
import { useEventColour } from "./tint";
import { broadcastOf, platformOf } from "~/parts/streams/stream";
import { Disc } from "~/parts/marks/disc";
import { EventMark } from "~/parts/marks/event";
import { fact, type FactIn, Meta } from "~/ui/facts";
import { Flag } from "~/parts/marks/flag";
import { Later, revealed } from "~/parts/score/score";
import { Ping } from "~/ui/ping";
import { Problem } from "~/ui/problem";
import { TopCard } from "~/ui/sky/top-card";
import { Waiting } from "~/ui/waiting";
import { Way } from "./way";

const DAY = 86_400_000;
/** How many of a large field are shown before the rest is asked for, on a phone and wide. */
const ENTRANTS = 16;
const ENTRANTS_WIDE = 40;

/**
 * Follow the event, or stop: a button in the top card, with Sunrise's star when on. Under the
 * name of several competitions it is all of them (`parts`), as the name over it says.
 */
function FollowEvent({ id, name, parts }: { id: string; name: string; parts: string[] }) {
  const [on, toggleOne] = useFollow({ kind: "tournament", id });
  const world = useWorld();
  const flip = useToggleFollow();
  const toggle = () => {
    toggleOne();
    for (const part of parts) {
      const f = { kind: "tournament", id: part } as const;
      if (part !== id && isFollowing(world.follows, f) === on) flip(f);
    }
  };
  return (
    <button
      type="button"
      className="bx-btn"
      data-k="quiet"
      aria-pressed={on}
      aria-label={on ? `Stop following ${name}` : `Follow ${name}`}
      onClick={toggle}
    >
      <Star size={17} aria-hidden />
      {on ? "Following" : "Follow"}
    </button>
  );
}

/**
 * The match of the event being played now, as a strip of glass in the top card. The event has no
 * colour of its own: the card's sky takes the colours of whoever is playing.
 */
function NowStrip({ view, others }: { view: MatchView; others: number }) {
  const { match } = view;
  const [a, b] = view.sides;
  const stream = broadcastOf(match);
  const detail = view.status.replace(/^Live(?: · )?/, "");
  // The score in the card is the series'. What the game being played stands at is said beside
  // it with its name ("Map 2", "9–7"): a bare "round 17" tells nobody which count it is.
  const at = view.game ? match.games.indexOf(view.game) : -1;
  const scores = view.veiled ? undefined : view.game?.scores;
  const unit = view.discipline.unit.one;
  const inGame =
    match.bestOf > 1 && at >= 0 && scores?.length === 2 && /^round \d+$/.test(detail)
      ? [fact.live(`${unit.charAt(0).toUpperCase()}${unit.slice(1)} ${at + 1}`), scores.join("–")]
      : [fact.live(detail)];
  const line = [fact.lead(view.where), ...inGame, others ? `${others} more live` : ""];
  const lead = leadOf(view);
  const duo =
    view.solo || !a || !b ? (
      <span className="bx-e-duo">
        <span>{view.where}</span>
      </span>
    ) : !a.id && !b.id ? (
      // Who plays is hidden too: said in one line that breaks where it has to.
      <span className="bx-e-duo" data-open="">
        <span>{`${a.name} vs ${b.name}`}</span>
        {view.veiled ? <Later id={match.id} /> : null}
      </span>
    ) : (
      <>
        <span {...light(a.color, 340, lead >= 0 ? 0.8 : 0.65)}>
          <Disc side={a} size={30} />
        </span>
        <span
          className="bx-e-duo"
          // One long word ("Praggnanandhaa") has no place to break in half a phone's width.
          data-long={
            [a, b].some((s) => s.label.split(/\s+/).some((w) => w.length > 11)) ? "" : undefined
          }
        >
          <span>
            <i>{a.name}</i>
            <i>{a.label}</i>
          </span>
          {view.veiled ? (
            <Later id={match.id} />
          ) : (
            // A single game of chess has no score while it is played; its move stands beside.
            <b
              data-words={match.bestOf > 1 || view.headline.length > 1 ? undefined : ""}
              {...revealed(match.id)}
            >
              {match.bestOf > 1
                ? scoreLine(match)
                : view.headline.length > 1
                  ? view.headline.join("–")
                  : "vs"}
            </b>
          )}
          <span>
            <i>{b.name}</i>
            <i>{b.label}</i>
          </span>
        </span>
        <span {...light(b.color, 340, lead >= 0 ? 0.65 : 0.8)}>
          <Disc side={b} size={30} />
        </span>
      </>
    );
  return (
    <div className="bx-enow bx-e-now" data-solo={view.solo ? "" : undefined}>
      <span className="bx-tag">
        <Ping />
        Live
      </span>
      <Link
        to="/match/$matchId"
        params={{ matchId: match.id }}
        className="bx-e-duos"
        aria-label={view.solo ? view.where : `${a?.name ?? ""} against ${b?.name ?? ""}`}
      >
        {duo}
      </Link>
      <div className="bx-enow-t">
        {/* A heat is named by its round already; with its result hidden there is no more to say. */}
        <Meta
          facts={view.solo ? (view.subs.some(Boolean) && !view.veiled ? view.subs : []) : line}
        />
      </div>
      {stream ? (
        <div className="bx-enow-acts">
          <a href={stream.url} target="_blank" rel="noreferrer" className="bx-btn" data-k="main">
            <Play size={15} data-fill="" aria-hidden />
            Watch on {platformOf(stream)}
          </a>
        </div>
      ) : null}
      <ChevronRight size={20} className="bx-enow-go" aria-hidden />
    </div>
  );
}

/** The event's organisers, by Kiming's rules; worked out here too for an event written before them. */
function hostIds(t: Tournament): string[] {
  return t.hosts ?? hostsOf(t);
}

/** Who runs the event, each a link to their page; what the source said where no rule knows. */
function Hosts({ t }: { t: Tournament }) {
  const ids = hostIds(t);
  if (!ids.length) return <>{t.organizer}</>;
  return (
    <>
      {ids.map((id, i) => (
        <Fragment key={id}>
          {i ? ", " : ""}
          <Link to="/organizer/$organizerId" params={{ organizerId: id }} className="bx-e-host">
            {organizerById(id)?.name ?? id}
          </Link>
        </Fragment>
      ))}
    </>
  );
}

/** One line of a panel: an icon or a mark, two lines of words, and something at the end. */
function Line({
  icon,
  title,
  sub,
  end,
}: {
  icon: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  end?: ReactNode;
}) {
  return (
    <div className="bx-e-li">
      {icon}
      <div>
        <b>{title}</b>
        {sub ? <span>{sub}</span> : null}
      </div>
      {end ?? <span />}
    </div>
  );
}

/** What has become of someone in the event by now: the last thing its stages say about them. */
function fateOf(event: EventRead | undefined, id: string): Fate | undefined {
  return event ? routeOf(event, id).at(-1)?.fate : undefined;
}

/** A competitor's way through the stages so far, a fact a stage: "Stage 1 3–1", "Stage 2 2–0". */
function wayOf(event: EventRead | undefined, id: string): FactIn[] {
  if (!event || event.steps.length < 2) return [];
  return routeOf(event, id)
    .filter((leg) => leg.said)
    .map((leg) => (
      <>
        {leg.step.name} <b>{leg.said}</b>
      </>
    ));
}

/** What the viewer follows in this event: how each one stands, and what it is doing now. */
function Yours({
  ids: all,
  board,
  matches,
  event,
}: {
  ids: string[];
  board: Board;
  matches: Match[];
  event: EventRead | undefined;
}) {
  const { atlas, times } = board;
  const playing = (id: string) =>
    matches.some(
      (m) =>
        (m.status === "live" || m.status === "scheduled") &&
        m.sides.some((s) => s.competitorId === id),
    );
  // Only those with a match on or to come: how the others finished is in the list of the field,
  // and a line here would say it a second time.
  const ids = all.filter((id) => atlas.followsCompetitor(id) && playing(id)).slice(0, 6);
  if (!ids.length) return null;
  return (
    <>
      <h2 className="bx-h2">Yours here</h2>
      <div className="bx-panel">
        {ids.map((id) => {
          const kind = atlas.competitor(id)?.kind ?? "team";
          const theirs = matches.filter((m) => m.sides.some((s) => s.competitorId === id));
          const live = theirs.find((m) => m.status === "live");
          const next = theirs
            .filter((m) => m.status === "scheduled")
            .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt))[0];
          const against = (m: Match) =>
            plainName(atlas, m.sides.find((s) => s.competitorId !== id)?.competitorId);
          const way = wayOf(event, id);
          const sub: FactIn[] | string = live
            ? [fact.live(`Against ${against(live)} now`)]
            : next
              ? [
                  fact.lead(against(next) || "Next"),
                  // The day as the list of matches beside it writes it.
                  `${times.weekday(next.scheduledAt)} ${times.dayOfMonth(next.scheduledAt)}, ${times.clock(next.scheduledAt)}`,
                ]
              : "";
          return (
            <Go key={id} to={{ kind, id }} className="bx-e-lgo">
              <Line
                icon={<Disc side={sideOf(atlas, id)} size={30} />}
                title={plainName(atlas, id)}
                sub={<Meta wrap facts={[...(Array.isArray(sub) ? sub : [sub]), ...way]} />}
                end={
                  live ? (
                    <em className="bx-e-live">
                      <Ping />
                      {live.veiled ? <Later size="s" /> : scoreLine(live)}
                    </em>
                  ) : undefined
                }
              />
            </Go>
          );
        })}
      </div>
    </>
  );
}

interface Place {
  place: string;
  rank: number;
  ids: string[];
  prize?: number;
  leadsTo?: string;
  /** How many in the place are kept from the viewer, who has a result of theirs to watch. */
  withheld?: number;
}

/**
 * The final places: what the source lists (with the prize money), filled in and carried on by
 * what the last stage's matches say. A source often names only the winner; a bracket knows who
 * lost the final, who lost the semifinals and so on down.
 */
function placesOf(t: Tournament, event: EventRead | undefined): Place[] {
  const rows = new Map<number, Place>();
  for (const p of t.placements ?? [])
    rows.set(p.rank, {
      place: p.place,
      rank: p.rank,
      ids: [...p.competitorIds],
      prize: p.prize,
      leadsTo: p.leadsTo,
      withheld: p.withheld,
    });
  // An open of which only some boards were broadcast: who finished where cannot be told from them.
  if (event?.steps.some((s) => s.pools.some(boardsMissing)))
    return [...rows.values()].sort((x, y) => x.rank - y.rank);
  const last = event?.steps.at(-1);
  // An open over, whose organiser published its final table: every place is the organiser's.
  const final = last?.pools.length === 1 ? last.pools[0] : undefined;
  if (final?.table?.official && final.state === "done" && !t.placements?.length) {
    for (const row of final.table.rows) {
      const place = rows.get(row.rank) ?? { place: ordinal(row.rank), rank: row.rank, ids: [] };
      place.ids.push(row.competitorId);
      rows.set(row.rank, place);
    }
    return [...rows.values()].sort((x, y) => x.rank - y.rank);
  }
  for (const pool of last?.pools ?? []) {
    for (const [id, fate] of Object.entries(pool.fates)) {
      if (!fate.place) continue;
      const rank = Number.parseInt(fate.place, 10);
      const row = rows.get(rank) ?? { place: fate.place, rank, ids: [] };
      if (!row.ids.includes(id)) row.ids.push(id);
      rows.set(rank, row);
    }
  }
  // Whoever never reached the last stage comes after everyone who did, in the order of the
  // stages: those left behind in one share the places it decides, or have its table's order.
  const had = new Set([...rows.values()].flatMap((r) => r.ids));
  // Not where the source goes further itself, or knows a place that nobody is named for.
  const whole = had.size > 0 && [...rows.keys()].every((rank) => rank <= had.size);
  if (whole && event?.steps.every((s) => s.state === "done")) {
    for (const step of event.steps.slice(0, -1).reverse()) {
      const left = [...new Set(step.pools.flatMap((p) => p.field))].filter((id) => !had.has(id));
      if (!left.length) continue;
      const order = step.pools.length === 1 ? step.pools[0]!.table?.rows : undefined;
      const ranked = order?.filter((r) => left.includes(r.competitorId)) ?? [];
      const from = had.size + 1;
      if (ranked.length === left.length)
        for (const [i, row] of ranked.entries())
          rows.set(from + i, { place: ordinal(from + i), rank: from + i, ids: [row.competitorId] });
      else {
        const to = had.size + left.length;
        const place = to > from ? `${ordinal(from)}–${ordinal(to)}` : ordinal(from);
        rows.set(from, { place, rank: from, ids: left });
      }
      for (const id of left) had.add(id);
    }
  }
  return [...rows.values()].sort((x, y) => x.rank - y.rank);
}

/** A group of the field: a place with its prize, or those still in it, or the rest. */
interface Group {
  key: string;
  label: string;
  ids: string[];
  prize?: string;
  leadsTo?: string;
  withheld?: number;
  first?: boolean;
}

/**
 * Everyone in the event, as one list. While it runs, by who is still in it and who is out; once
 * it is over, by the place they finished in, with its prize money. Each says how far they went.
 * What the viewer follows is marked.
 */
function Field({
  ids,
  board,
  event,
  places,
  t,
  status,
  wide,
}: {
  ids: string[];
  board: Board;
  event: EventRead | undefined;
  places: Place[];
  t: Tournament;
  status: "upcoming" | "live" | "completed";
  wide: boolean;
}) {
  const { atlas } = board;
  const [all, setAll] = useFold("field");
  // Results kept hidden: who is out, how each did and what place they took would tell them.
  const hiding = keepsResults(atlas.matchesOf(t.id));
  const over = status === "completed" && !hiding;
  const team = atlas.discipline(t.discipline).competitor === "team";
  const fates = new Map(ids.map((id) => [id, fateOf(event, id)]));
  const rating = (id: string) => atlas.player(id)?.rating?.value ?? 0;
  // In a league of teams, which one each player sits for.
  const teamOf = new Map(
    (t.teams ?? []).flatMap((one) => one.playerIds.map((id) => [id, one.name] as const)),
  );
  const rankOf = new Map(places.flatMap((p) => p.ids.map((id) => [id, p.rank] as const)));
  // Whoever the viewer follows first; then by how far they got, players by their rating, as an
  // open lists them.
  const sorted = (list: string[]) =>
    [...list].sort(
      (x, y) =>
        Number(atlas.followsCompetitor(y)) - Number(atlas.followsCompetitor(x)) ||
        (rankOf.get(x) ?? 999) - (rankOf.get(y) ?? 999) ||
        rating(y) - rating(x),
    );
  const placed = new Set(places.flatMap((p) => p.ids));
  // Listed by the source, but in no match once the first step is over: a withdrawal or a team
  // replaced, never still in.
  const drawn = new Set(event?.steps.flatMap((s) => s.pools.flatMap((p) => p.field)));
  const begun = drawn.size > 0 && event?.steps[0]?.state === "done";
  const absent = begun ? ids.filter((id) => !placed.has(id) && !drawn.has(id)) : [];
  const gone = (id: string) => fates.get(id)?.state === "out";
  // An event that puts people out (a bracket, a Swiss by record, heats) has those still in it;
  // a league or an open keeps everyone to the end.
  const sifts =
    ids.some(gone) ||
    !!event?.steps.some((s) => s.pools.some((p) => ["tree", "records", "heats"].includes(p.shape)));
  let groups: Group[];
  if (over) {
    const rest = ids.filter((id) => !placed.has(id) && !absent.includes(id));
    groups = [
      ...places
        .filter((p) => p.ids.length || p.withheld || p.prize)
        .map((p) => ({
          key: p.place,
          label: p.place,
          ids: p.ids,
          prize: p.prize && t.prize ? money(p.prize, t.prize.currency) : undefined,
          leadsTo: p.leadsTo,
          withheld: p.withheld,
          first: p.rank === 1,
        })),
      ...(rest.length
        ? [{ key: "rest", label: places.length ? "Also took part" : "", ids: sorted(rest) }]
        : []),
    ];
  } else {
    // A place already settled (the losers of the semifinals) is one who is out; the prize of
    // each place is in the table of prizes, once, not a heading for every place here.
    const here = ids.filter((id) => !absent.includes(id));
    const out =
      status === "upcoming" || hiding ? [] : here.filter((id) => gone(id) || placed.has(id));
    const still = here.filter((id) => !out.includes(id));
    groups = [
      ...(still.length
        ? [
            {
              key: "in",
              label: sifts && status !== "upcoming" && !hiding ? "Still in" : "Taking part",
              ids: sorted(still),
            },
          ]
        : []),
      ...(out.length ? [{ key: "out", label: "Out", ids: sorted(out) }] : []),
    ];
  }
  if (absent.length) groups.push({ key: "absent", label: "Did not play", ids: sorted(absent) });
  // A field of a hundred is a wall of names: the first few, and the rest at a press.
  const first = wide ? ENTRANTS_WIDE : ENTRANTS;
  const count = groups.reduce((n, g) => n + g.ids.length, 0);
  const long = count > first + 6;
  let left = long && !all ? first : Number.POSITIVE_INFINITY;
  return (
    <div className="bx-panel bx-e-field">
      {groups.map((g) => {
        if (left <= 0) return null;
        const shown = g.ids.slice(0, left);
        left -= shown.length;
        return (
          <section
            key={g.key}
            className="bx-e-fg"
            data-first={g.first ? "" : undefined}
            // A place of one, with nothing more to say of it, is a line: the place beside them.
            data-one={
              g.ids.length === 1 && !g.prize && !g.leadsTo && !g.withheld && placed.has(g.ids[0]!)
                ? ""
                : undefined
            }
          >
            {/* One group of everyone needs no name over it. */}
            {g.label ? (
              <div className="bx-e-fgh">
                <b>{g.label}</b>
                {g.leadsTo ? <small>{g.leadsTo}</small> : null}
                <em>{g.prize ?? ""}</em>
              </div>
            ) : null}
            <div className="bx-e-fgl">
              {Array.from({ length: g.withheld ?? 0 }, (_, i) => (
                <span key={`kept${i}`} className="bx-e-fr">
                  <Later size="s" />
                </span>
              ))}
              {shown.map((id) => {
                const c = atlas.competitor(id);
                if (!c) return null;
                const fate = fates.get(id);
                // Before the first match there is no way to tell of: sixteen times "0–0" says
                // nothing.
                const way = status === "upcoming" || hiding ? [] : wayOf(event, id);
                const said: FactIn[] = way.length
                  ? way
                  : [
                      teamOf.get(id),
                      hiding
                        ? ""
                        : fate?.place && !over
                          ? fate.place
                          : fate?.state === "through"
                            ? `Through${fate.to ? ` to ${fate.to}` : ""}`
                            : "",
                    ];
                const mine = atlas.followsCompetitor(id);
                return (
                  <Go
                    key={id}
                    to={{ kind: c.kind, id }}
                    className="bx-e-fr"
                    data-k={g.key === "out" ? "out" : g.first ? "won" : undefined}
                  >
                    <Disc side={sideOf(atlas, id)} size={34} />
                    <span className="bx-e-frt">
                      <b>
                        <span>{plainName(atlas, id)}</span>
                        {c.kind === "player" ? <Flag country={c.country} /> : null}
                        {mine ? (
                          <Star size={13} className="bx-e-mine" aria-label="You follow" />
                        ) : null}
                      </b>
                      {said.some(Boolean) ? (
                        <small>
                          <Meta wrap facts={said} />
                        </small>
                      ) : null}
                    </span>
                    {c.kind === "player" && rating(id) ? <em>{rating(id)}</em> : null}
                  </Go>
                );
              })}
            </div>
          </section>
        );
      })}
      {long ? (
        <ShowAll open={all} onChange={setAll} count={count} what={team ? "teams" : "players"} />
      ) : null}
    </div>
  );
}

/** Places listed before the rest is asked for. */
const PLACES = 12;

/** Rounds played that are listed before the rest is asked for. */
const PAST = 5;

/** A round its source gives for a whole season ("Opening", 90 matches over two months), by week. */
function byWeek(matches: Match[], now: number): Match[][] {
  const at = (m: Match) => Date.parse(m.scheduledAt);
  const sorted = [...matches].sort((a, b) => at(a) - at(b));
  if (sorted.length < 2 || at(sorted.at(-1)!) - at(sorted[0]!) < 8 * DAY) return [matches];
  const weeks = new Map<string, Match[]>();
  for (const m of sorted) {
    const key = isoWeek(at(m));
    weeks.set(key, [...(weeks.get(key) ?? []), m]);
  }
  return [...weeks.values()].filter((ms) => at(ms[0]!) <= now);
}

/** The Monday of a day's week. */
function isoWeek(at: number): string {
  const day = new Date(at);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** The rounds that are played, a line each, which opens to its games. */
function Past({ rounds, board }: { rounds: { matches: Match[]; name?: string }[]; board: Board }) {
  const [all, setAll] = useFold("past");
  const long = rounds.length > PAST + 2;
  // One round its source gives for a whole stage, taken week by week.
  const of = rounds.map((r) => board.atlas.roundOf(r.matches[0]!)?.name);
  const weekly = rounds.length > 1 && !rounds[0]!.name && new Set(of).size === 1;
  return (
    <>
      <h2 className="bx-h2">{weekly ? "Matches played" : "Rounds played"}</h2>
      <div className="bx-rows">
        {(long && !all ? rounds.slice(0, PAST) : rounds).map(({ matches: ms, name }, i) => (
          <RoundLine
            key={ms[0]!.id}
            matches={ms}
            board={board}
            inEvent
            day
            name={weekly ? `Week ${rounds.length - i}` : name}
          />
        ))}
      </div>
      {long ? (
        <ShowAll
          open={all}
          onChange={setAll}
          count={rounds.length}
          what={weekly ? "weeks" : "rounds"}
        />
      ) : null}
    </>
  );
}

/**
 * The places of the event, a line each, with who finished there and what it pays: while it
 * runs, the places that are paid, filled in as teams go out; once it is over, all of them.
 */
function Places({
  places,
  t,
  board,
  over,
  of,
}: {
  /** The event's name, where the page shows a part of it these are not the places of. */
  of?: string;
  places: Place[];
  t: Tournament;
  board: Board;
  over: boolean;
}) {
  const { atlas } = board;
  const [all, setAll] = useFold("places");
  // A place kept back with its result says nothing without a prize or something it leads to.
  const rows = places.filter((p) => p.prize || (over && p.ids.length));
  if (!rows.length) return null;
  return (
    <>
      <h2 className="bx-h2">
        {over ? "Final places" : "Prize money"}
        {/* Beside a stage that is not the last: whose places these are. */}
        {over && of ? <small>{of}</small> : null}
      </h2>
      <div className="bx-panel bx-e-pz">
        {(all || rows.length <= PLACES + 2 ? rows : rows.slice(0, PLACES)).map((p) => (
          <div key={p.place} className="bx-e-pzr" data-first={p.rank === 1 ? "" : undefined}>
            <b>{p.place}</b>
            <span>
              {p.ids.map((id) => (
                <Go key={id} to={{ kind: atlas.competitor(id)?.kind ?? "team", id }}>
                  <Disc side={sideOf(atlas, id)} size={20} />
                  {plainName(atlas, id)}
                </Go>
              ))}
              {p.leadsTo ? <small>{p.leadsTo}</small> : null}
            </span>
            <em className="bx-num">
              {p.prize && t.prize ? money(p.prize, t.prize.currency) : null}
              {p.prize && /[–-]/.test(p.place) ? <small> each</small> : null}
            </em>
          </div>
        ))}
        {rows.length > PLACES + 2 ? (
          <ShowAll open={all} onChange={setAll} count={rows.length} what="places" />
        ) : null}
      </div>
    </>
  );
}

/** "Group Stage: A" under the heading "Group Stage" is "Group A". */
function groupName(name: string, step: string): string {
  const rest = name.startsWith(step) ? name.slice(step.length).replace(/^[\s:|–-]+/, "") : name;
  return rest && rest.length <= 2 ? `Group ${rest}` : rest || name;
}

/** "PGL Cluj-Napoca: Closed Qualifier 2027" is a way into "PGL Cluj-Napoca 2027". */
function qualifierFor(name: string): string | undefined {
  const m =
    /^(.*?)[\s:|–-]*\b(?:(?:open|closed|regional|online|last chance)\s+)*qualifiers?\b[\s:|–-]*(.*)$/i.exec(
      name,
    );
  const target = m ? `${m[1]} ${m[2]}`.replace(/\s+/g, " ").trim() : "";
  return target || undefined;
}

/** How many matches to come are listed before the rest is asked for. */
const NEXT = 4;

/** An event of more days than this is a season of weekends, whose days nobody counts. */
const LONG = 24;

/** The most results shown again at one press: an account keeps a mark for each. */
const REVEALED = 200;

/** Every hidden result of an event at one press, in place of one press for each; and back. */
export function ShowResults({ matches }: { matches: Match[] }) {
  const reveal = useReveal();
  const hide = useHideAgain();
  const marks = useMarks();
  const { scores } = usePrefs();
  // The one being played too: its score stands in the same drawing.
  const ids = matches.filter((m) => m.veiled && m.status !== "scheduled").map((m) => m.id);
  const here = new Set(matches.map((m) => m.id));
  const shown = marks.filter((m) => m.kind === "match" && m.watched && here.has(m.id));
  if (!ids.length && scores !== "off" && shown.length)
    return (
      <button
        type="button"
        className="bx-btn"
        data-k="quiet"
        onClick={() => hide(shown.map((m) => m.id))}
      >
        <EyeOff size={17} aria-hidden />
        Hide results
      </button>
    );
  if (!ids.length || ids.length > REVEALED) return null;
  return (
    <button type="button" className="bx-btn" data-k="quiet" onClick={() => reveal(ids)}>
      <Eye size={17} aria-hidden />
      Show results
    </button>
  );
}

export function TournamentPage({
  tournamentId,
  stage: chosen,
  route: followed,
}: {
  tournamentId: string;
  /** The stage being looked at, by its key: kept in the address. */
  stage?: string;
  /** The competitor being followed through the event's stages, if one was picked. */
  route?: string;
}) {
  const board = useBoard(undefined, { event: tournamentId, official: true });
  const wide = useWide();
  const { atlas, now, times } = board;
  const t = atlas.tournament(tournamentId);
  const navigate = useNavigate();
  const own = useSearch({ from: "/_app/tournament/$tournamentId" });
  // What is being looked at is part of the address, put in place of the one before: a reload and
  // a shared link show the same, the page stays where it is scrolled to, and going back leads
  // out of the event.
  const look = (next: { stage?: string; route?: string }) =>
    void navigate({
      to: "/tournament/$tournamentId",
      params: { tournamentId },
      search: { ...own, ...next },
      replace: true,
      resetScroll: false,
    });
  const setFocus = (id: string | undefined) => look({ route: id });
  const [allNext, setAllNext] = useFold("next");
  const stageArea = useRef<HTMLDivElement>(null);
  const colour = useEventColour(t);
  const hash = useLocation({ select: (l) => l.hash });
  // The event read whole: its stages in order, each in the shape it is played in.
  const carried = useCarried(t);
  const read = useMemo(
    () => (t ? readEvent(atlas, t.id, now, carried) : undefined),
    [atlas, t, now, carried],
  );
  // Where the event is a step of a season: what each place of it leads to.
  const seasonStep = useEventStep(t);
  // An event that is a whole season calls its parts what the season calls them ("Rounds 3–4").
  const names = (read?.steps ?? []).map((s) => seasonStep(s.pools[0]?.stage.id)?.name ?? "");
  const event =
    read && read.steps.length > 1 && names.every(Boolean) && new Set(names).size === names.length
      ? { ...read, steps: read.steps.map((s, i) => ({ ...s, name: names[i]! })) }
      : read;
  useVisit("tournament", tournamentId, !!t);
  if (!t) {
    // One from before the weeks the screens read at once arrives a moment after the page.
    if (board.loading) return <Waiting inner at="tournament" />;
    return (
      <>
        <Back />
        <Problem title="This event could not be found.">
          It may have been removed, or the link is wrong.
        </Problem>
      </>
    );
  }
  const d = atlas.discipline(t.discipline);
  const team = d.competitor === "team";
  const steps = event?.steps ?? [];
  const pools = steps.flatMap((s) => s.pools);
  // An event its source keeps in several parts is one event here: its name, its dates, its field.
  const parts = new Set(pools.map((p) => p.tournament.id));
  const whole = parts.size > 1;
  // Several competitions side by side: the event's own name over them, each part's on its pick.
  const sections = event && event.sections.length > 1 ? event.sections : [];
  const name = sections.length ? (t.series ?? t.name) : whole && event ? event.name : t.name;
  const start = whole ? steps.map((s) => s.start).sort()[0]! : t.start;
  const end = whole
    ? steps
        .map((s) => s.end)
        .sort()
        .at(-1)!
    : t.end;
  const matches = whole
    ? [...new Map(pools.flatMap((p) => p.matches).map((m) => [m.id, m])).values()]
    : atlas.matchesOf(t.id);
  const status = !whole
    ? tournamentStatus(atlas, t, now)
    : steps.every((s) => s.state === "done")
      ? "completed"
      : steps.every((s) => s.state === "later")
        ? "upcoming"
        : "live";
  // An event that is over has nothing on now or next: a game its source still calls "being
  // played" or "to come" then is one whose end it never told. Its stages say so, as they know
  // of a game moved past the last day; its days only where it has no stage read.
  const over = steps.length ? steps.every((s) => s.state === "done") : status === "completed";
  // Once it is over, the viewer's own day of the last match: a source may give the day after.
  const played = over ? matches.filter((m) => m.status === "finished") : [];
  const lastDay = played.length
    ? [
        end,
        played
          .map((m) => times.dayKey(m.scheduledAt))
          .sort()
          .at(-1)!,
      ].sort()[0]!
    : end;
  const live = matches
    .filter((m) => m.status === "live" && !over)
    .sort(
      (x, y) =>
        Number(atlas.isFollowed(y)) - Number(atlas.isFollowed(x)) ||
        // Of a round of many boards the first one leads.
        (t.discipline === "chess" ? boardOf(atlas, x) - boardOf(atlas, y) : 0),
    );
  const next = matches
    .filter((m) => m.status === "scheduled" && !m.withdrawn && !m.lapsed && !over)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  // Before the event the whole first round is to come, and is offered whole; while it runs, what
  // comes next. A round of many boards (an open) is one line whatever its length, and whole.
  const firstRound = next[0] ? atlas.roundOf(next[0])?.id : undefined;
  const opener = firstRound ? next.filter((m) => atlas.roundOf(m)?.id === firstRound) : [];
  const coming = status === "upcoming" || opener.length > 6 ? opener : next.slice(0, NEXT);
  // The stage to open on: the part that was asked for, or the one still being played.
  const playing = steps.findIndex((s) => s.state !== "done");
  const opening = whole ? (event?.at ?? 0) : playing < 0 ? steps.length - 1 : playing;
  const picked = steps.findIndex((s) => s.key === chosen);
  // A match's page leads here to the part it is played in, named after the hash.
  const asked = hash
    ? steps.findIndex((s) => s.pools.some((p) => p.stage.id === hash && p.tournament.id === t.id))
    : -1;
  const at = picked >= 0 ? picked : asked >= 0 ? asked : opening;
  const step = steps[at];
  const places = placesOf(t, event);
  const winner = champion(t) ?? places.find((p) => p.rank === 1 && p.ids.length === 1)?.ids[0];
  const entrants = (whole ? [...new Set(pools.flatMap((p) => p.field))] : t.participantIds).filter(
    (id) => atlas.competitor(id),
  );
  const place = t.location
    ? [t.location.city, countryName(t.location.country)].filter(Boolean).join(", ")
    : // No place is on record. That may mean online, but nothing says so.
      undefined;
  const startAt = Date.parse(`${start}T00:00:00Z`);
  const days = Math.round((Date.parse(`${end}T00:00:00Z`) - startAt) / DAY) + 1;
  const today = Math.floor((Date.parse(`${times.dayKey(now)}T00:00:00Z`) - startAt) / DAY) + 1;
  const stream = matches.find((m) => m.stream && m.stream.url !== "#")?.stream;
  const lead = live[0];
  const leadsTo = qualifierFor(t.name);
  const target = leadsTo
    ? atlas.world.tournaments.find((x) => x.name === leadsTo && x.discipline === t.discipline)
    : undefined;

  const tag =
    status === "live" ? (
      live.length ? (
        <span className="bx-tag">
          <Ping />
          Live
        </span>
      ) : (
        <span className="bx-tag" data-k="later">
          Under way
        </span>
      )
    ) : status === "upcoming" ? (
      <span
        className="bx-tag"
        data-k={Date.parse(`${start}T12:00:00Z`) - now < DAY ? "soon" : "later"}
      >
        Starts {until(`${start}T12:00:00Z`, now)}
      </span>
    ) : (
      <span className="bx-tag" data-k="done">
        Finished
      </span>
    );
  // A season of weekends between two of them: when it goes on, where that is known.
  const pause =
    status === "live" && !live.length && days > LONG
      ? next[0]
        ? `Next ${times.date(next[0].scheduledAt)}, ${times.clock(next[0].scheduledAt)}`
        : "Next round not announced"
      : undefined;
  const said = pause ? (
    <Meta facts={[fact.lead(pause), d.name]} />
  ) : status === "live" && days > 1 && days <= LONG && today >= 1 && today <= days ? (
    <Meta facts={[fact.lead(`Day ${today} of ${days}`), d.name]} />
  ) : status === "completed" && winner ? (
    <Meta facts={[fact.lead(`Won by ${plainName(atlas, winner)}`), d.name]} />
  ) : status === "completed" && matches.some((m) => board.view(m).unplaced) ? (
    // The source stopped before the last were placed: said, rather than left to be guessed.
    <Meta facts={[fact.lead("Winner not known yet"), d.name]} />
  ) : status === "upcoming" && next[0] ? (
    <Meta
      facts={[
        fact.lead(
          `First match ${times.date(next[0].scheduledAt)}, ${times.clock(next[0].scheduledAt)}`,
        ),
        d.name,
      ]}
    />
  ) : (
    <Meta facts={[d.name]} />
  );
  // Each fact with the sign that says what it is: the dates, the place (its flag), who runs
  // it, the prize, the clock.
  // Under the name of several competitions their days are the whole event's; each has its own
  // on its pick, where its clock ("Rapid") is said by its name.
  const facts: FactIn[] = [
    {
      k: "lead",
      v: (
        <>
          <CalendarDays size={14} aria-hidden />
          {sections.length
            ? dateRange(
                sections.map((s) => s.start).sort()[0]!,
                sections
                  .map((s) => s.end)
                  .sort()
                  .at(-1)!,
              )
            : dateRange(start, lastDay)}
        </>
      ),
    },
    place ? (
      <span className="bx-e-where">
        <Flag country={t.location?.country} />
        {place}
      </span>
    ) : null,
    t.organizer || hostIds(t).length ? (
      <>
        <Building2 size={14} aria-hidden />
        <Hosts t={t} />
      </>
    ) : null,
    t.prize ? (
      <>
        <Trophy size={14} aria-hidden />
        {money(t.prize.amount, t.prize.currency)}
      </>
    ) : null,
    timeControlOf(t) && !sections.length
      ? {
          title: t.timeControl?.text,
          v: (
            <>
              <Clock3 size={14} aria-hidden />
              {timeControlOf(t)}
            </>
          ),
        }
      : null,
  ];

  // Competitions side by side under one name (Masters, Challengers) each have their own
  // address; choosing another changes what the page shows. Nothing is left and nothing is
  // entered, the page stays where it is scrolled to, and going back leads out of the event.
  const sectionPicks = sections.length ? (
    <EventParts of={t.series ?? t.name} parts={sections} />
  ) : null;

  // Whoever stands in a drawing or a table of the event is named there, and in the row of the
  // field over it: they are not listed once more.
  const only = steps.length === 1 && steps[0]!.pools.length === 1 ? steps[0]!.pools[0] : undefined;
  const shown = new Set(pools.flatMap((p) => (p.matches.length || p.table ? p.field : [])));
  // One race everybody is in says all the places itself.
  const race =
    steps.at(-1)?.pools[0]?.shape === "heats" && steps.at(-1)!.pools[0]!.matches.length === 1;
  const table = only?.shape === "table" && (only.table?.rows.length ?? 0) >= entrants.length;
  const named = entrants.length > 0 && entrants.every((id) => shown.has(id));
  // With results kept hidden the drawings leave out who got how far: everyone is listed once.
  const kept = keepsResults(matches);
  const listed = entrants.length > 0 && (!named || kept);
  // The match on the top card is not listed again under it, nor one with its time in the
  // drawing over the list.
  const drawn = new Set(
    (step?.pools ?? [])
      // With results kept hidden a table and its rounds stand as the rounds alone.
      .filter((p) => kept || ["tree", "records", "heats"].includes(p.shape))
      .flatMap((p) => p.matches.map((m) => m.id)),
  );
  const open = [...live, ...coming].filter((m) => !drawn.has(m.id));
  const roundMates = (m: Match) => {
    const id = atlas.roundOf(m)?.id;
    return id ? open.filter((o) => atlas.roundOf(o)?.id === id).length : 0;
  };
  // A round of many boards is one line, which counts and opens to all of them, the one above too.
  const soon = open.filter((m) => m.id !== lead?.id || roundMates(m) > 2);
  const liveBelow = live.filter((m) => m.id !== lead?.id).length;
  // The round of a table that is being played stands whole: the table shows no pairings, and
  // its games already over would be in no list.
  const tables =
    !kept && step?.pools.length && step.pools.every((p) => p.shape === "table") ? step.pools : [];
  const roundsNow = tables.flatMap((p) =>
    p.stage.rounds.filter((r) => live.some((m) => r.matchIds.includes(m.id))),
  );
  const onNow = tables.length === 1 ? roundsNow[0] : undefined;
  soon.unshift(
    ...[...new Set(roundsNow.flatMap((r) => r.matchIds))]
      .flatMap((id) => atlas.match(id) ?? [])
      .filter((m) => !soon.some((s) => s.id === m.id)),
  );
  // What is over in it stands under what is still played.
  if (roundsNow.length)
    soon.sort((x, y) => Number(x.status === "finished") - Number(y.status === "finished"));
  // A round of many boards is one line here; its pairings are in the drawing above.
  const rounds = new Map<string, Match[]>();
  for (const m of soon) {
    const key = atlas.roundOf(m)?.id ?? m.id;
    rounds.set(key, [...(rounds.get(key) ?? []), m]);
  }
  const lines = [...rounds.values()];
  // Between two rounds of a Swiss the next is known by its number alone.
  const unpaired =
    status === "live" && !over && !live.length && !next.length && step?.pools[0]?.matches.length
      ? step?.pools[0]?.stage.rounds.find((r) => !r.matchIds.length)
      : undefined;
  // A first round of eight is shown as its first few until the rest is asked for.
  const folded = lines.length > NEXT + 2 && !allNext ? lines.slice(0, NEXT) : lines;
  // A table's rounds that are played, latest first: the table shows results, not the pairings.
  // Of groups, each round of each: they are named with their group.
  const past = tables
    .flatMap((p) =>
      p.stage.rounds
        .map((r) => ({ r, ms: r.matchIds.flatMap((id) => atlas.match(id) ?? []) }))
        .flatMap(({ r, ms }) =>
          byWeek(ms, now).map((matches) => ({
            matches,
            name: tables.length > 1 ? `${p.name}, ${r.name.toLowerCase()}` : undefined,
          })),
        ),
    )
    .filter((x, i, all) => all.findIndex((y) => y.matches[0]?.id === x.matches[0]?.id) === i)
    .filter(({ matches: ms }) => ms.length > 1 && !ms.some((m) => m.status === "live"))
    .filter(({ matches: ms }) => ms.some((m) => m.status === "finished"))
    .reverse()
    .sort((x, y) =>
      tables.length > 1 ? y.matches[0]!.scheduledAt.localeCompare(x.matches[0]!.scheduledAt) : 0,
    );
  const hows = [...new Set(step?.pools.map((p) => p.how))];
  const size = step?.size ?? (step === steps[0] ? entrants.length : 0);
  // In a team league the boards know only those who have played, the field everyone named: two
  // counts of the players on one page would not agree, so the rounds give none.
  const fewer = !team && !!step && !!size && size !== entrants.length && steps.length === 1;
  const partial = step && at < steps.length - 1 ? name : undefined;
  // How many play it is said on the stage's own pick, where there are several.
  const sizeSaid = steps.length > 1;
  const bare = (x: string) => x.replace(/^\d+ (players|teams)(, )?/, "");
  const how =
    step && step.pools.length > 1
      ? [`${step.pools.length} groups`, hows.length === 1 ? (hows[0] ?? "") : ""]
      : [hows[0] ?? ""];
  // Everyone who set a time is in the words under it; the list has the fastest of them only.
  const timed = step?.pools[0]?.kind === "Time attack";
  // The source's own words on how it is played, where they say more than the drawing does: they
  // stand over the drawing, in place of the few words beside its name.
  const note = team ? "" : (step?.pools[0]?.stage.explainer ?? "");

  // A grid, a bracket or several groups take the page's whole width; a single table or a list
  // of rounds reads better in the main column, with the event's facts beside it.
  const broad =
    !!step &&
    (step.pools.length > 1 || ["records", "tree", "heats"].includes(step.pools[0]?.shape ?? ""));
  // Someone picked on another event is not followed here.
  const focus = followed && pools.some((p) => p.field.includes(followed)) ? followed : undefined;
  // A part they do not play in is drawn as it is: marking nobody would only dim everybody.
  const marked = focus && step?.pools.some((p) => p.field.includes(focus)) ? focus : undefined;
  // Whose way through the event can be shown: a field that fits a row of marks. In an open of
  // two hundred the table's own rows pick one.
  // A single table is its own list of them, and says all their results.
  // The order they finished in, as far as it is known; whoever is still in comes first.
  const ranks = new Map(places.flatMap((p) => p.ids.map((id) => [id, p.rank] as const)));
  const rankOf = (id: string) => (over ? (ranks.get(id) ?? 999) : 0);
  const offered =
    entrants.length > 40 || table || kept
      ? []
      : [...entrants].sort(
          (x, y) =>
            Number(atlas.followsCompetitor(y)) - Number(atlas.followsCompetitor(x)) ||
            rankOf(x) - rankOf(y) ||
            Number(fateOf(event, x)?.state === "out") - Number(fateOf(event, y)?.state === "out"),
        );
  // How the viewer's own stand is said apart only where the field is too large to see it.
  const crowd = entrants.length > 16;
  const tint = colour ? ({ "--event": colour } as CSSProperties) : undefined;
  // A stage picked in the card is shown below it. Where what it shows begins out of sight, under
  // the fold of a phone, the page goes down to it: a press that changes nothing seen does nothing.
  const choose = (i: number) => {
    look({ stage: steps[i]?.key });
    requestAnimationFrame(() => {
      const area = stageArea.current;
      // With someone picked, their way through the event stands above it and has changed too.
      if (!area || focus || area.getBoundingClientRect().top < innerHeight - 96) return;
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      area.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
    });
  };
  const stepRule = seasonStep(step?.pools[0]?.stage.id);
  // An event that is one table and one step of a season is called what the season calls it
  // ("Rounds 1–2"), not what the source files its only stage under ("Regular Season").
  const stageName = !step
    ? ""
    : steps.length === 1 && stepRule && step.pools[0]?.shape === "table"
      ? stepRule.name
      : // A stage its source calls "Rounds" or "Matches" is named for the way it is played.
        /^(rounds|matches)$/i.test(step.name) || (sections.length > 0 && steps.length === 1)
        ? step.pools[0]?.kind || step.name
        : step.name;
  const leadsAt = stepRule ? (place: number) => leadsOfRule(stepRule.leads, place) : null;
  const stage = step ? (
    <LeadsOfPlace.Provider key={step.key} value={leadsAt}>
      <div key={step.key} ref={stageArea} className="bx-view bx-e-stagearea" style={tint}>
        <h2 className="bx-h2">
          {stageName}
          <small>
            <Meta
              facts={
                note
                  ? [
                      size && !fewer && !timed && !sizeSaid
                        ? `${size} ${team ? "teams" : "players"}`
                        : "",
                    ]
                  : fewer || sizeSaid
                    ? how.map(bare)
                    : how
              }
            />
          </small>
        </h2>
        {note ? <p className="bx-e-note">{note}</p> : null}
        <EventLeads rule={stepRule} />
        {step.pools.length > 1 ? (
          <div className="bx-pools" data-shape={step.pools[0]?.shape}>
            {step.pools.map((pool) => (
              <section key={pool.key}>
                {pool.name ? (
                  <h3 className="bx-pool-h">{groupName(pool.name, step.name)}</h3>
                ) : null}
                <PoolDrawing
                  pool={pool}
                  last={at === steps.length - 1}
                  board={board}
                  wide={false}
                  focus={marked}
                  onFocus={setFocus}
                />
              </section>
            ))}
          </div>
        ) : step.pools[0] ? (
          <PoolDrawing
            pool={step.pools[0]}
            last={at === steps.length - 1}
            board={board}
            wide={wide}
            focus={marked}
            onFocus={setFocus}
          />
        ) : null}
      </div>
    </LeadsOfPlace.Provider>
  ) : null;

  return (
    <>
      <Back />
      <TopCard className="bx-stage bx-e-card" data-live={lead ? "" : undefined} style={tint}>
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <div>
              <div className="bx-hrow">
                {tag}
                <span>{said}</span>
              </div>
              <h1 className="bx-e-name" {...light(colour, 560, 0.9)}>
                {t.image ? (
                  <span className="bx-e-mark">
                    <EventMark image={t.image} size={52} game={t.discipline} />
                  </span>
                ) : null}
                {/* A day in a name ("Cup of the Day 2026-11-28 #1") is said under it already. */}
                <span>{name.replace(/\s*\b\d{4}-\d{2}-\d{2}\b/, "")}</span>
              </h1>
              <p className="bx-e-facts">
                <Meta wrap facts={facts} />
              </p>
            </div>
            <div className="bx-eh-acts" {...light(colour, 420, 0.6)}>
              {live.length > 1 ? (
                <Link to="/watch" search={{ e: t.id }} className="bx-btn" data-k="quiet">
                  <LayoutGrid size={15} aria-hidden />
                  Multi-view
                </Link>
              ) : null}
              <ShowResults matches={matches} />
              <FollowEvent id={t.id} name={name} parts={sections.map((s) => s.tournamentId)} />
            </div>
          </div>
          {lead ? <NowStrip view={board.view(lead)} others={live.length - 1} /> : null}
          {sectionPicks}
          <SeasonOfEvent t={t} now={now} />
          {event && steps.length > 1 ? (
            <EventPath event={event} chosen={at} onChoose={choose} board={board} team={team} />
          ) : null}
        </div>
      </TopCard>

      {event && offered.length > 2 ? (
        <Way event={event} ids={offered} id={focus} onPick={setFocus} board={board} />
      ) : null}
      {/* On a phone there is no column beside: what the viewer follows here leads the page. */}
      {wide || !crowd ? null : (
        <Yours ids={entrants} board={board} matches={matches} event={event} />
      )}
      {broad ? stage : null}

      <div key={t.id} className="bx-view bx-e-cols">
        <div>
          {t.teams?.length ? (
            <>
              <h2 className="bx-h2">
                Teams
                <small>{t.teams.length}</small>
              </h2>
              <TeamTable tournament={t} board={board} />
            </>
          ) : null}
          {broad ? null : stage}
          {lines.length ? (
            <>
              <h2 className="bx-h2">
                {/* A round folded into one line says its own name there. */}
                {onNow && lines.length === 1
                  ? lines[0]!.length > 6
                    ? "On now"
                    : onNow.name
                  : liveBelow
                    ? "On now and next"
                    : "Next"}
              </h2>
              <div className="bx-rows">
                {folded.map((ms) =>
                  ms.length > 6 ? (
                    <RoundLine key={ms[0]!.id} matches={ms} board={board} inEvent day />
                  ) : (
                    ms.map((m) => <MatchRow key={m.id} match={m} board={board} day inEvent />)
                  ),
                )}
              </div>
              {lines.length > NEXT + 2 ? (
                <ShowAll open={allNext} onChange={setAllNext} count={lines.length} what="matches" />
              ) : null}
            </>
          ) : null}
          {!lines.length && unpaired ? (
            <>
              <h2 className="bx-h2">Next</h2>
              <p className="bx-e-empty">
                {/* The last round is played on the last day; of the others no time is known. */}
                {unpaired.id === step?.pools[0]?.stage.rounds.at(-1)?.id
                  ? `${unpaired.name}, ${times.day(`${end}T12:00:00Z`, now)}`
                  : unpaired.name}
                : the pairings are not out yet.
              </p>
            </>
          ) : null}
          {past.length ? <Past rounds={past} board={board} /> : null}
          {/* Under a bracket the main column is free for the places. */}
          {broad && !(race && !places.some((p) => p.prize || p.leadsTo)) ? (
            <Places places={places} t={t} board={board} over={over} of={partial} />
          ) : null}
          {listed ? (
            <>
              <h2 className="bx-h2">
                {team ? "Teams" : "Players"}
                <small>{entrants.length}</small>
              </h2>
              <Field
                ids={entrants}
                board={board}
                event={event}
                places={places}
                t={t}
                status={over ? "completed" : status}
                wide={wide}
              />
            </>
          ) : null}
        </div>
        <div>
          {wide && crowd ? (
            <Yours ids={entrants} board={board} matches={matches} event={event} />
          ) : null}
          {/* A single table says every place itself: here only what the places pay or lead to. */}
          {broad || (table && !places.some((p) => p.prize || p.leadsTo)) ? null : (
            <Places places={places} t={t} board={board} over={over} of={partial} />
          )}
          <About>
            {/* Not twice what the note over the drawing says, nor a result that is kept hidden. */}
            {t.blurb && !note && !kept ? <p className="bx-e-blurb">{t.blurb}</p> : null}
            {leadsTo ? (
              <Go
                to={{ kind: target ? "tournament" : "discipline", id: target?.id ?? "" }}
                className="bx-e-lgo"
              >
                <Line
                  icon={
                    <span className="bx-e-ico">
                      <Flag2 size={15} aria-hidden />
                    </span>
                  }
                  title={leadsTo}
                  sub="What this qualifier leads to"
                />
              </Go>
            ) : null}
            {/* The city is on the top card: here the hall it is played in, where one is known. */}
            {t.location?.venue ? (
              <Line
                icon={
                  <span className="bx-e-ico">
                    <MapPin size={15} aria-hidden />
                  </span>
                }
                title={t.location.venue}
                sub="Venue"
              />
            ) : null}
            {t.links?.standings ? (
              <a href={t.links.standings} target="_blank" rel="noreferrer" className="bx-e-lgo">
                <Line
                  icon={
                    <span className="bx-e-ico">
                      <ListOrdered size={15} aria-hidden />
                    </span>
                  }
                  title="Official standings"
                  sub={hostOf(t.links.standings)}
                />
              </a>
            ) : null}
            {t.links?.website ? (
              <a href={t.links.website} target="_blank" rel="noreferrer" className="bx-e-lgo">
                <Line
                  icon={
                    <span className="bx-e-ico">
                      <Globe size={15} aria-hidden />
                    </span>
                  }
                  title={hostOf(t.links.website)}
                  sub="The organiser's site"
                />
              </a>
            ) : null}
            {t.links?.regulations ? (
              <a href={t.links.regulations} target="_blank" rel="noreferrer" className="bx-e-lgo">
                <Line
                  icon={
                    <span className="bx-e-ico">
                      <ScrollText size={15} aria-hidden />
                    </span>
                  }
                  title="Rules"
                  sub={hostOf(t.links.regulations)}
                />
              </a>
            ) : null}
            {/* While it is played the top card has the broadcast; after it there is none. */}
            {stream && !lead && status !== "completed" ? (
              <a href={stream.url} target="_blank" rel="noreferrer" className="bx-e-lgo">
                <Line
                  icon={
                    <span className="bx-e-ico">
                      <Tv size={15} aria-hidden />
                    </span>
                  }
                  title={stream.label}
                  sub="Where to watch"
                />
              </a>
            ) : null}
          </About>
        </div>
      </div>

      <Source
        provenance={t.provenance}
        now={now}
        times={times}
        pending={status === "live"}
        grid={board.grid}
      />
    </>
  );
}

/**
 * What else there is to know of the event: nothing its top card says already (its days, its
 * place, who runs it, the prize money), and no panel where there is nothing.
 */
function About({ children }: { children: ReactNode }) {
  return (
    <section className="bx-e-about">
      <h2 className="bx-h2">About</h2>
      <div className="bx-panel">{children}</div>
    </section>
  );
}

/** What one place leads to, of a step's bands. */
function leadsOfRule<T extends { from: number; to: number }>(leads: T[], place: number): T[] {
  return leads.filter((lead) => place >= lead.from && place <= lead.to);
}

/** "schaakbond.nl" out of "https://www.schaakbond.nl/competitie/". */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
