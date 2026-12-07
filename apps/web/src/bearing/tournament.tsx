import "./pages-event.css";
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
import { Link, useLocation } from "@tanstack/react-router";
import {
  Building2,
  CalendarDays,
  ChevronRight,
  Clock3,
  Flag as Flag2,
  Globe,
  ListOrdered,
  MapPin,
  ScrollText,
  Play,
  Rows3,
  Star,
  Trophy,
  Tv,
  Users,
  Gauge,
  LayoutGrid,
} from "lucide-react";
import { type CSSProperties, Fragment, type ReactNode, useMemo, useRef, useState } from "react";
import { hostsOf, organizerById } from "@bearing/domain/organizers";
import { scoreLine } from "../lib/view";
import { useDetailed, useFollow } from "../lib/world";
import { type Board, useBoard, useWide } from "./board";
import { leadOf } from "./front";
import { Back, Go, useVisit } from "./links";
import { Source, fielded, timeControlOf } from "./match";
import { type MatchView, plainName, sideOf } from "./model";
import { LeadsOfPlace } from "./leads";
import { EventPath } from "./path";
import { ShowAll } from "./stages";
import { PoolDrawing } from "./pool";
import { MatchRow, RoundLine } from "./rows";
import { CardSky, light } from "./sky";
import { EventLeads, SeasonOfEvent, useEventStep } from "./season";
import { TeamTable } from "./table";
import { until } from "./time";
import { useEventColour } from "./tint";
import {
  Disc,
  EventMark,
  type FactIn,
  Flag,
  Later,
  Meta,
  Ping,
  Problem,
  TopCard,
  Waiting,
  fact,
  revealed,
} from "./ui";
import { Way } from "./way";
import { FieldStrength } from "./strength";

const DAY = 86_400_000;
/** How many of a large field are shown before the rest is asked for, on a phone and wide. */
const ENTRANTS = 16;
const ENTRANTS_WIDE = 40;

/** Follow the event, or stop: a button in the top card, with Sunrise's star when on. */
function FollowEvent({ id, name }: { id: string; name: string }) {
  const [on, toggle] = useFollow({ kind: "tournament", id });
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
  const stream = match.stream && match.stream.url !== "#" ? match.stream : undefined;
  const detail = view.status.replace(/^Live(?: · )?/, "");
  const line = [fact.lead(view.where), fact.live(detail), others ? `${others} more live` : ""];
  const lead = leadOf(view);
  const duo =
    view.solo || !a || !b ? (
      <span className="bx-e-duo">
        <span>{view.where}</span>
      </span>
    ) : (
      <>
        <span {...light(a.color, 340, lead >= 0 ? 0.8 : 0.65)}>
          <Disc side={a} size={30} />
        </span>
        <span className="bx-e-duo">
          <span>
            <i>{a.name}</i>
            <i>{a.label}</i>
          </span>
          {view.veiled ? (
            <Later id={match.id} />
          ) : (
            // A single game of chess has no score while it is played: its move, said smaller.
            <b
              data-words={match.bestOf > 1 || view.headline.length > 1 ? undefined : ""}
              {...revealed(match.id)}
            >
              {match.bestOf > 1 ? scoreLine(match) : view.headline.join("–")}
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
    <div className="bx-enow bx-e-now">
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
        <Meta facts={view.solo && view.subs.some(Boolean) ? view.subs : line} />
      </div>
      <div className="bx-enow-acts">
        {stream ? (
          <a href={stream.url} target="_blank" rel="noreferrer" className="bx-btn" data-k="main">
            <Play size={15} data-fill="" aria-hidden />
            Watch on {stream.label.replace(/^.* on /, "")}
          </a>
        ) : (
          <Link
            to="/match/$matchId"
            params={{ matchId: match.id }}
            className="bx-btn"
            data-k="main"
          >
            <Rows3 size={15} aria-hidden />
            Follow it live
          </Link>
        )}
      </div>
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
  const { atlas, times, now } = board;
  const ids = all.filter((id) => atlas.followsCompetitor(id)).slice(0, 6);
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
          const fate = fateOf(event, id);
          const against = (m: Match) =>
            plainName(atlas, m.sides.find((s) => s.competitorId !== id)?.competitorId);
          const way = wayOf(event, id);
          const sub: FactIn[] | string = live
            ? [fact.live(`Against ${against(live)} now`)]
            : next
              ? [
                  fact.lead(against(next) || "Next"),
                  `${times.day(next.scheduledAt, now)}, ${times.clock(next.scheduledAt)}`,
                ]
              : fate?.place
                ? `Finished ${fate.place}`
                : fate?.state === "out"
                  ? "Out"
                  : fate?.state === "through"
                    ? `Through${fate.to ? ` to ${fate.to}` : ""}`
                    : "Taking part";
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
 * Everyone in the event, as one list: grouped by the place they finished in, with its prize
 * money, while it runs by who is still in it. Each says how far they went, and for a team who
 * played for it here: the players of the event's own games, never today's roster for a team of
 * long ago. What the viewer follows is marked.
 */
function Field({
  ids,
  board,
  event,
  matches,
  places,
  t,
  status,
  start,
  wide,
}: {
  ids: string[];
  board: Board;
  event: EventRead | undefined;
  matches: Match[];
  places: Place[];
  t: Tournament;
  status: "upcoming" | "live" | "completed";
  start: string;
  wide: boolean;
}) {
  const { now } = board;
  const [all, setAll] = useState(false);
  const over = status === "completed";
  const team = board.atlas.discipline(t.discipline).competitor === "team";
  // Who played for a team is in the players' lines of its games, which a list of matches does
  // not carry: each team's last match here is asked for whole, one match a team, and only
  // for a field small enough to be teams of five rather than an open.
  const last = useMemo(() => {
    if (!team || status === "upcoming" || ids.length > 40) return [];
    return ids.flatMap((id) => {
      const theirs = matches
        .filter((m) => m.status === "finished" && m.sides.some((s) => s.competitorId === id))
        .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt));
      return theirs.length ? [theirs.at(-1)!.id] : [];
    });
  }, [team, status, ids, matches]);
  const { atlas } = useDetailed(board.atlas, last);
  const played = last.flatMap((id) => atlas.match(id) ?? []);
  const fates = new Map(ids.map((id) => [id, fateOf(event, id)]));
  const rating = (id: string) => atlas.player(id)?.rating?.value ?? 0;
  // Whoever the viewer follows first; players by their rating, as an open lists them.
  const sorted = (list: string[]) =>
    [...list].sort(
      (x, y) =>
        Number(atlas.followsCompetitor(y)) - Number(atlas.followsCompetitor(x)) ||
        rating(y) - rating(x),
    );
  const placed = new Set(places.flatMap((p) => p.ids));
  // Listed by the source, but in no match once the first step is over: a withdrawal or a team
  // replaced, never still in.
  const drawn = new Set(event?.steps.flatMap((s) => s.pools.flatMap((p) => p.field)));
  const begun = drawn.size > 0 && event?.steps[0]?.state === "done";
  const absent = begun ? ids.filter((id) => !placed.has(id) && !drawn.has(id)) : [];
  const rest = ids.filter((id) => !placed.has(id) && !absent.includes(id));
  const out = rest.filter((id) => fates.get(id)?.state === "out");
  const still = over ? [] : rest.filter((id) => fates.get(id)?.state !== "out");
  const others = rest.filter((id) => !out.includes(id) && !still.includes(id));
  const groups: Group[] = [
    ...(still.length
      ? [
          {
            key: "in",
            // Still in, where a stage puts anyone out; an open of rounds keeps everyone in it.
            label: ids.some((id) => fates.get(id)?.state === "out") ? "Still in" : "Taking part",
            ids: sorted(still),
          },
        ]
      : []),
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
    ...(out.length ? [{ key: "out", label: "Out", ids: sorted(out) }] : []),
    ...(others.length
      ? [{ key: "rest", label: over ? "Also took part" : "Taking part", ids: sorted(others) }]
      : []),
    ...(absent.length ? [{ key: "absent", label: "Did not play", ids: sorted(absent) }] : []),
  ];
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
            <div className="bx-e-fgh">
              <b>{g.label}</b>
              {g.leadsTo ? <small>{g.leadsTo}</small> : null}
              <em>{g.prize ?? ""}</em>
            </div>
            <div className="bx-e-fgl">
              {Array.from({ length: g.withheld ?? 0 }, (_, i) => (
                <span key={`kept${i}`} className="bx-e-fr">
                  <Later size="s" />
                </span>
              ))}
              {!shown.length && !g.withheld ? (
                <span className="bx-e-fr bx-e-fr-none">Not decided yet</span>
              ) : null}
              {shown.map((id) => {
                const c = atlas.competitor(id);
                if (!c) return null;
                const fate = fates.get(id);
                const way = wayOf(event, id);
                const people =
                  team && c.kind === "team"
                    ? fielded(atlas, played, id, `${start}T00:00:00Z`, over, now)
                    : undefined;
                const said: FactIn[] = way.length
                  ? way
                  : [
                      fate?.state === "through"
                        ? `Through${fate.to ? ` to ${fate.to}` : ""}`
                        : fate?.state === "won"
                          ? "Won"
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
                      {people?.length ? (
                        <small className="bx-e-frp">
                          {people
                            .filter((p) => !p.bench)
                            .map((p) => p.handle)
                            .join(", ")}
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

export function TournamentPage({ tournamentId }: { tournamentId: string }) {
  const board = useBoard(undefined, { event: tournamentId, official: true });
  const wide = useWide();
  const { atlas, now, times } = board;
  const t = atlas.tournament(tournamentId);
  const [chosen, setChosen] = useState<string>();
  // The competitor being followed through the event's stages, if one was picked.
  const [followed, setFocus] = useState<string>();
  const stageArea = useRef<HTMLDivElement>(null);
  const colour = useEventColour(t);
  const hash = useLocation({ select: (l) => l.hash });
  // The event read whole: its stages in order, each in the shape it is played in.
  const event = useMemo(() => (t ? readEvent(atlas, t.id, now) : undefined), [atlas, t, now]);
  // Where the event is a step of a season: what each place of it leads to.
  const seasonStep = useEventStep(t);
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
  const name = whole && event ? event.name : t.name;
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
  const live = matches
    .filter((m) => m.status === "live" && !over)
    .sort((x, y) => Number(atlas.isFollowed(y)) - Number(atlas.isFollowed(x)));
  const next = matches
    .filter((m) => m.status === "scheduled" && !m.withdrawn && !m.lapsed && !over)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .slice(0, 4);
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
  const said =
    status === "live" && days > 1 && today >= 1 && today <= days ? (
      <Meta facts={[fact.lead(`Day ${today} of ${days}`), d.name]} />
    ) : status === "completed" && winner ? (
      <Meta facts={[fact.lead(`Won by ${plainName(atlas, winner)}`), d.name]} />
    ) : (
      <Meta facts={[d.name]} />
    );
  // Each fact with the sign that says what it is: the dates, the place (its flag), who runs
  // it, the prize, the clock.
  const facts: FactIn[] = [
    {
      k: "lead",
      v: (
        <>
          <CalendarDays size={14} aria-hidden />
          {dateRange(start, end)}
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
    timeControlOf(t)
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
  const sections = event && event.sections.length > 1 ? event.sections : [];
  const sectionPicks = sections.length ? (
    <nav className="bx-picks bx-e-picks" aria-label={`Parts of ${t.series ?? t.name}`}>
      {sections.map((section) => (
        <Link
          key={section.key}
          to="/tournament/$tournamentId"
          params={{ tournamentId: section.tournamentId }}
          replace
          resetScroll={false}
          aria-current={section.current ? "page" : undefined}
        >
          {section.name}
        </Link>
      ))}
    </nav>
  ) : null;

  // An event that is one table of everyone (an open, a round robin) lists its players there,
  // place by place: a list of them under it would only say the same again.
  const only = steps.length === 1 && steps[0]!.pools.length === 1 ? steps[0]!.pools[0] : undefined;
  const tabled =
    only?.shape === "table" && !t.prize && (only.table?.rows.length ?? 0) >= entrants.length;
  const soon = [...live, ...next];
  // A round of many boards is one line here; its pairings are in the drawing above.
  const rounds = new Map<string, Match[]>();
  for (const m of soon) {
    const key = atlas.roundOf(m)?.id ?? m.id;
    rounds.set(key, [...(rounds.get(key) ?? []), m]);
  }
  const lines = [...rounds.values()];
  const hows = [...new Set(step?.pools.map((p) => p.how))];
  const how =
    step && step.pools.length > 1
      ? [`${step.pools.length} groups`, hows.length === 1 ? (hows[0] ?? "") : ""]
      : [hows[0] ?? ""];
  // The source's own words on how it is played, where they say more than the drawing does.
  const note = team ? "" : (step?.pools[0]?.stage.explainer ?? "");

  // A grid, a bracket or several groups take the page's whole width; a single table or a list
  // of rounds reads better in the main column, with the event's facts beside it.
  const broad =
    !!step &&
    (step.pools.length > 1 || ["records", "tree", "heats"].includes(step.pools[0]?.shape ?? ""));
  // Someone picked on another event is not followed here.
  const focus = followed && pools.some((p) => p.field.includes(followed)) ? followed : undefined;
  // Whose way through the event can be shown: a field that fits a row of marks. In an open of
  // two hundred the table's own rows pick one.
  const offered = entrants.length <= 40 ? entrants : [];
  const tint = colour ? ({ "--event": colour } as CSSProperties) : undefined;
  // A stage picked in the card is shown below it. Where what it shows begins out of sight, under
  // the fold of a phone, the page goes down to it: a press that changes nothing seen does nothing.
  const choose = (i: number) => {
    setChosen(steps[i]?.key);
    requestAnimationFrame(() => {
      const area = stageArea.current;
      if (!area || area.getBoundingClientRect().top < innerHeight - 96) return;
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      area.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
    });
  };
  const stepRule = seasonStep(step?.pools[0]?.stage.id);
  const leadsAt = stepRule ? (place: number) => leadsOfRule(stepRule.leads, place) : null;
  const stage = step ? (
    <LeadsOfPlace.Provider key={step.key} value={leadsAt}>
      <div key={step.key} ref={stageArea} className="bx-view bx-e-stagearea" style={tint}>
        <h2 className="bx-h2">
          {/* A stage its source calls "Rounds" or "Matches" is named for the way it is played. */}
          {/^(rounds|matches)$/i.test(step.name) ? (step.pools[0]?.kind ?? step.name) : step.name}
          <small>
            <Meta facts={how} />
          </small>
        </h2>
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
                  focus={focus}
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
            focus={focus}
            onFocus={setFocus}
          />
        ) : null}
        {note ? <p className="bx-e-note">{note}</p> : null}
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
                {/* A day in a name ("Cup of the Week 2026-11-28") is never broken at its dashes. */}
                {name.split(/(\d{4}-\d{2}-\d{2})/).map((bit, k) =>
                  k % 2 ? (
                    <span key={k} className="bx-nobr">
                      {bit}
                    </span>
                  ) : (
                    bit
                  ),
                )}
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
              <FollowEvent id={t.id} name={name} />
            </div>
          </div>
          {lead ? <NowStrip view={board.view(lead)} others={live.length - 1} /> : null}
          {sectionPicks}
          <SeasonOfEvent t={t} />
          {event && steps.length > 1 ? (
            <EventPath event={event} chosen={at} onChoose={choose} board={board} team={team} />
          ) : null}
        </div>
      </TopCard>

      {event && offered.length > 2 ? (
        <Way
          event={event}
          ids={offered}
          id={focus}
          at={at}
          onStep={choose}
          onPick={setFocus}
          board={board}
        />
      ) : null}
      {/* On a phone there is no column beside: what the viewer follows here leads the page. */}
      {wide ? null : <Yours ids={entrants} board={board} matches={matches} event={event} />}
      {broad ? stage : null}

      <div key={t.id} className="bx-view bx-e-cols">
        <div>
          {t.teams?.length ? (
            <>
              <h2 className="bx-h2">
                Teams
                <small>{t.teams.length} teams</small>
              </h2>
              <TeamTable tournament={t} board={board} />
            </>
          ) : null}
          {broad ? null : stage}
          {lines.length ? (
            <>
              <h2 className="bx-h2">
                {live.length ? "On now and next" : "Next"}
                {live.length ? <small>live first</small> : null}
              </h2>
              <div className="bx-rows">
                {lines.map((ms) =>
                  ms.length > 6 ? (
                    <RoundLine key={ms[0]!.id} matches={ms} board={board} inEvent />
                  ) : (
                    ms.map((m) => <MatchRow key={m.id} match={m} board={board} day inEvent />)
                  ),
                )}
              </div>
            </>
          ) : null}
          {!tabled && (entrants.length || places.some((p) => p.ids.length || p.prize)) ? (
            <>
              <h2 className="bx-h2">
                {team ? "Teams" : "Players"}
                <small>
                  <Meta
                    facts={[
                      `${entrants.length} ${team ? "teams" : "players"}`,
                      t.prize ? money(t.prize.amount, t.prize.currency) : null,
                    ]}
                  />
                </small>
              </h2>
              <Field
                ids={entrants}
                board={board}
                event={event}
                matches={matches}
                places={places}
                t={t}
                status={status}
                start={start}
                wide={wide}
              />
            </>
          ) : null}
        </div>
        <div>
          {wide ? <Yours ids={entrants} board={board} matches={matches} event={event} /> : null}
          <h2 className="bx-h2">About</h2>
          <div className="bx-panel">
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
            {t.location ? (
              <Line
                icon={
                  <span className="bx-e-ico">
                    <MapPin size={15} aria-hidden />
                  </span>
                }
                // The venue over its city and country; with no venue, the city over its
                // country, never the city twice ("London", "London").
                title={
                  t.location.venue ?? (t.location.city || countryName(t.location.country) || place)
                }
                sub={
                  (
                    t.location.venue ? place : t.location.city && countryName(t.location.country)
                  ) ? (
                    <span className="bx-e-where">
                      <Flag country={t.location.country} />
                      {t.location.venue ? place : countryName(t.location.country)}
                    </span>
                  ) : undefined
                }
              />
            ) : null}
            <Line
              icon={
                <span className="bx-e-ico">
                  <CalendarDays size={15} aria-hidden />
                </span>
              }
              title={dateRange(start, end)}
              sub={days > 1 ? `${days} days` : "One day"}
            />
            {entrants.length ? (
              <Line
                icon={
                  <span className="bx-e-ico">
                    <Users size={15} aria-hidden />
                  </span>
                }
                title={`${entrants.length} ${team ? "teams" : "players"}`}
                sub={
                  step && steps.length > 1 && step.size
                    ? `${step.name}: ${step.size}`
                    : "Taking part"
                }
              />
            ) : null}
            {team ? (
              <FieldStrength
                ids={entrants}
                game={t.discipline}
                render={(title, sub) => (
                  <Line
                    icon={
                      <span className="bx-e-ico">
                        <Gauge size={15} aria-hidden />
                      </span>
                    }
                    title={title}
                    sub={<Meta facts={[sub]} />}
                  />
                )}
              />
            ) : null}
            {t.prize ? (
              <Line
                icon={
                  <span className="bx-e-ico">
                    <Trophy size={15} aria-hidden />
                  </span>
                }
                title={money(t.prize.amount, t.prize.currency)}
                sub="Prize money"
              />
            ) : null}
            {hostIds(t).length ? (
              hostIds(t).map((id) => (
                <Link
                  key={id}
                  to="/organizer/$organizerId"
                  params={{ organizerId: id }}
                  className="bx-e-lgo"
                >
                  <Line
                    icon={
                      <span className="bx-e-ico">
                        <Building2 size={15} aria-hidden />
                      </span>
                    }
                    title={organizerById(id)?.name ?? id}
                    sub="Organiser"
                    end={<ChevronRight size={16} aria-hidden className="bx-e-chev" />}
                  />
                </Link>
              ))
            ) : t.organizer ? (
              <Line
                icon={
                  <span className="bx-e-ico">
                    <Building2 size={15} aria-hidden />
                  </span>
                }
                title={t.organizer}
                sub="Organiser"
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
            {stream ? (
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
          </div>
          {t.blurb ? <p className="bx-panel bx-e-blurb">{t.blurb}</p> : null}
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
