import "./event.css";

import { Link, useLocation, useNavigate, useSearch } from "@tanstack/react-router";
import {
  Building2,
  CalendarDays,
  Clock3,
  Flag as Flag2,
  Globe,
  LayoutGrid,
  ListOrdered,
  MapPin,
  ScrollText,
  Trophy,
  Tv,
} from "lucide-react";
import { type CSSProperties, type ReactNode, useMemo, useRef } from "react";
import {
  champion,
  countryName,
  dateRange,
  type Match,
  money,
  readEvent,
  tournamentStatus,
} from "@bearing/domain";
import { Back } from "~/parts/back";
import { Go } from "~/parts/go";
import { EventMark } from "~/parts/marks/event";
import { Flag } from "~/parts/marks/flag";
import { MatchRow } from "~/parts/rows/match-row";
import { RoundLine } from "~/parts/rows/round-line";
import { ShowResults } from "~/parts/score/show-results";
import { EventLeads, SeasonOfEvent, useCarried, useEventStep } from "~/parts/seasons/of-event";
import { Source } from "~/parts/source";
import { EventParts, EventPath } from "~/parts/stages/event-path";
import { LeadsOfPlace } from "~/parts/stages/leads";
import { PoolDrawing } from "~/parts/stages/pool";
import { TeamTable } from "~/parts/stages/team-table";
import { fact, type FactIn, Meta } from "~/ui/facts";
import { useFold } from "~/ui/kept";
import { Ping } from "~/ui/ping";
import { Problem } from "~/ui/problem";
import { ShowAll } from "~/ui/show-all";
import { CardSky, light } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { Waiting } from "~/ui/waiting";
import { useWide } from "~/ui/wide";
import { useBoard } from "~/view/board";
import { boardOf } from "~/view/live";
import { keepsResults } from "~/view/match";
import { plainName } from "~/view/side";
import { until } from "~/view/time";
import { timeControlOf } from "~/view/time-control";
import { useVisit } from "~/viewer/visit";
import { FollowEvent } from "./follow-event";
import { hostIds, hostOf, Hosts } from "./hosts";
import { NowStrip } from "./now-strip";
import { byWeek, DAY, Past } from "./past";
import { Field, Places, placesOf } from "./places";
import { useEventColour } from "./tint";
import { Way } from "./way";
import { fateOf, Line, Yours } from "./yours";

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
