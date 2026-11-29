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
  readEvent,
  routeOf,
  tournamentStatus,
} from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import {
  Building2,
  CalendarDays,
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
} from "lucide-react";
import { type CSSProperties, Fragment, type ReactNode, useMemo, useRef, useState } from "react";
import { scoreLine } from "../lib/view";
import { useFollow } from "../lib/world";
import { type Board, useBoard, useWide } from "./board";
import { AddToCalendar, calendarPath } from "./calendar";
import { leadOf } from "./front";
import { Back, Go, useVisit } from "./links";
import { Source } from "./match";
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
import { LaterFor } from "./later";
import { Disc, EventMark, Flag, Later, Ping, Problem, TopCard, Waiting, revealed } from "./ui";
import { Way } from "./way";

const DAY = 86_400_000;
/** How many of a large field are shown before the rest is asked for, on a phone and wide. */
const ENTRANTS = 16;
const ENTRANTS_WIDE = 40;
/** How many places a long list of places shows before the rest is asked for. */
const PLACES = 8;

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
  const line = [view.where, detail, others ? `${others} more live` : ""]
    .filter(Boolean)
    .join(" · ");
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
            <Later />
          ) : (
            <b {...revealed(match.id)}>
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
        <span>{view.solo ? view.subs.filter(Boolean).join(" · ") || line : line}</span>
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

/** Everyone in an event, each a way to their own page; whoever is out steps back. */
function Entrants({
  ids,
  board,
  event,
  wide,
  over,
}: {
  ids: string[];
  board: Board;
  event: EventRead | undefined;
  wide: boolean;
  /** The event is over. */
  over: boolean;
}) {
  const { atlas } = board;
  const [all, setAll] = useState(false);
  const fates = new Map(ids.map((id) => [id, fateOf(event, id)]));
  // Whoever the viewer follows first, then the winner, then whoever is still in it, then the
  // rest by the place they finished in. Once the event is over, nobody is still in it: whoever
  // has a place comes before whoever has none. Players alike stand by their rating, as an open
  // lists them.
  const order = (id: string) => {
    const fate = fates.get(id);
    const mine = atlas.followsCompetitor(id) ? 0 : 10;
    const place = fate?.place ? Number.parseInt(fate.place, 10) / 1000 : undefined;
    if (fate?.state === "won") return mine;
    if (fate?.state !== "out" && !over) return mine + 1;
    return mine + 2 + (place ?? 1);
  };
  const rating = (id: string) => atlas.player(id)?.rating?.value ?? 0;
  const sorted = [...ids].sort((x, y) => order(x) - order(y) || rating(y) - rating(x));
  // A field of a hundred is a wall of names: the first few, and the rest at a press.
  const first = wide ? ENTRANTS_WIDE : ENTRANTS;
  const long = sorted.length > first + 6;
  return (
    <div className="bx-e-ents">
      {(long && !all ? sorted.slice(0, first) : sorted).map((id) => {
        const c = atlas.competitor(id);
        if (!c) return null;
        const fate = fates.get(id);
        return (
          <Go
            key={id}
            to={{ kind: c.kind, id }}
            className="bx-e-ent"
            data-k={fate?.state === "out" ? "out" : fate?.state === "won" ? "won" : undefined}
          >
            <Disc side={sideOf(atlas, id)} size={26} />
            <b>{plainName(atlas, id)}</b>
            {c.kind === "player" ? <Flag country={c.country} /> : null}
            {fate?.place ? <small>{fate.place}</small> : null}
          </Go>
        );
      })}
      {long ? <ShowAll open={all} onChange={setAll} count={sorted.length} /> : null}
    </div>
  );
}

/** A competitor's way through the stages so far, in a line: "Stage 1 3–1 · Stage 2 2–0". */
function wayOf(event: EventRead | undefined, id: string): string {
  if (!event || event.steps.length < 2) return "";
  return routeOf(event, id)
    .filter((leg) => leg.said)
    .map((leg) => `${leg.step.name} ${leg.said}`)
    .join(" · ");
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
          const sub = live
            ? `Against ${against(live)} now`
            : next
              ? `${against(next) || "Next"} · ${times.day(next.scheduledAt, now)}, ${times.clock(next.scheduledAt)}`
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
                sub={[sub, way].filter(Boolean).join(" · ")}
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
  const [allPlaces, setAllPlaces] = useState(false);
  const stageArea = useRef<HTMLDivElement>(null);
  const colour = useEventColour(t);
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
  const live = matches
    .filter((m) => m.status === "live")
    .sort((x, y) => Number(atlas.isFollowed(y)) - Number(atlas.isFollowed(x)));
  const next = matches
    .filter((m) => m.status === "scheduled")
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .slice(0, 4);
  // The stage to open on: the part that was asked for, or the one still being played.
  const playing = steps.findIndex((s) => s.state !== "done");
  const opening = whole ? (event?.at ?? 0) : playing < 0 ? steps.length - 1 : playing;
  const picked = steps.findIndex((s) => s.key === chosen);
  const at = picked >= 0 ? picked : opening;
  const step = steps[at];
  const places = placesOf(t, event);
  // A field of dozens (a Trackmania knockout) lists its first places, and the rest at a press.
  const shownPlaces = places.length > PLACES + 4 && !allPlaces ? places.slice(0, PLACES) : places;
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
      <>
        <b>
          Day {today} of {days}
        </b>{" "}
        · {d.name}
      </>
    ) : status === "completed" && winner ? (
      <>
        <b>Won by {plainName(atlas, winner)}</b> · {d.name}
      </>
    ) : (
      d.name
    );
  const facts = [
    dateRange(start, end),
    place ? (
      <span key="p" className="bx-e-where">
        <Flag country={t.location?.country} />
        {place}
      </span>
    ) : null,
    t.organizer || null,
    t.prize ? money(t.prize.amount, t.prize.currency) : null,
  ].filter(Boolean);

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
      ? [`${step.pools.length} groups`, hows.length === 1 ? hows[0] : ""]
          .filter(Boolean)
          .join(" · ")
      : (hows[0] ?? "");
  // The source's own words on how it is played, where they say more than the drawing does.
  const note = team ? "" : (step?.pools[0]?.stage.explainer ?? "");

  // A grid, a bracket or several groups take the page's whole width; a single table or a list
  // of rounds reads better in the main column, with the event's facts beside it.
  const broad =
    !!step &&
    (step.pools.length > 1 || ["records", "tree", "heats"].includes(step.pools[0]?.shape ?? ""));
  // Someone picked on another event is not followed here.
  const focus = followed && pools.some((p) => p.field.includes(followed)) ? followed : undefined;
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
          <small>{how}</small>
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
                    <EventMark image={t.image} size={52} />
                  </span>
                ) : null}
                {name}
              </h1>
              <p className="bx-e-facts">
                {facts.map((f, i) => (
                  <Fragment key={i}>
                    {i ? " " : null}
                    <span>{f}</span>
                  </Fragment>
                ))}
              </p>
            </div>
            <div className="bx-eh-acts" {...light(colour, 420, 0.6)}>
              <FollowEvent id={t.id} name={name} />
              <AddToCalendar
                path={calendarPath("event", t.id)}
                what={name}
                line="Every match and the event's days in your calendar. Times only, no results."
              />
              <LaterFor kind="tournament" id={t.id} name={name} board={board} />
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

      {event && focus ? (
        <Way
          event={event}
          id={focus}
          at={at}
          onStep={choose}
          onClose={() => setFocus(undefined)}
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
          {entrants.length ? (
            <>
              <h2 className="bx-h2">
                Taking part
                <small>
                  {entrants.length} {team ? "teams" : "players"}
                </small>
              </h2>
              <Entrants
                ids={entrants}
                board={board}
                event={event}
                wide={wide}
                over={status === "completed"}
              />
            </>
          ) : null}
        </div>
        <div>
          {wide ? <Yours ids={entrants} board={board} matches={matches} event={event} /> : null}
          {places.some((p) => p.ids.length || p.prize) ? (
            <>
              <h2 className="bx-h2">{t.prize ? "Places and prize money" : "Places"}</h2>
              <div className="bx-panel">
                {shownPlaces.map((p) => (
                  <div
                    key={p.place}
                    className="bx-e-place"
                    data-first={p.rank === 1 ? "" : undefined}
                  >
                    <b>{p.place}</b>
                    <span>
                      {Array.from({ length: p.withheld ?? 0 }, (_, i) => (
                        <Later key={`kept${i}`} size="s" />
                      ))}
                      {p.ids.length ? (
                        p.ids.map((id) => {
                          const kind = atlas.competitor(id)?.kind ?? "team";
                          return (
                            <Go key={id} to={{ kind, id }}>
                              <Disc side={sideOf(atlas, id)} size={20} />
                              <b>{plainName(atlas, id)}</b>
                            </Go>
                          );
                        })
                      ) : p.withheld ? null : (
                        <small>Not decided yet</small>
                      )}
                      {p.leadsTo ? <small className="bx-e-leads">{p.leadsTo}</small> : null}
                    </span>
                    <em>{p.prize && t.prize ? money(p.prize, t.prize.currency) : ""}</em>
                  </div>
                ))}
                {places.length > PLACES + 4 ? (
                  <ShowAll
                    open={allPlaces}
                    onChange={setAllPlaces}
                    count={places.length}
                    what="places"
                  />
                ) : null}
              </div>
            </>
          ) : null}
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
                title={t.location.venue ?? t.location.city}
                sub={
                  <span className="bx-e-where">
                    <Flag country={t.location.country} />
                    {place}
                  </span>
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
            {t.organizer ? (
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
