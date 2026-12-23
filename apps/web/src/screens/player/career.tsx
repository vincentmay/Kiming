import { ChevronDown, ChevronRight, Trophy } from "lucide-react";
import { type Atlas, type CareerEvent, type CareerSpan, lastDayOf } from "@bearing/domain";
import type { LeagueCareer } from "~/data/careers";
import { useHistory } from "~/data/meetings";
import { Go } from "~/parts/go";
import { Role } from "~/parts/marks/champion";
import { Disc } from "~/parts/marks/disc";
import { EventResults } from "~/parts/record/event-results";
import { Later } from "~/parts/score/score";
import { fact, Meta } from "~/ui/facts";
import { useFold } from "~/ui/kept";
import { More } from "~/ui/more";
import type { Board } from "~/view/board";
import { eventsOf } from "~/view/past-events";
import { sideOf } from "~/view/side";
import { teamSide as namedSide } from "~/view/team-side";
import { careerSeasons, leading, short, spanOf, type CareerSeason } from "./career-seasons";
import { SEASON_EVENTS } from "./career-seasons";

const MON = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });

const noon = (day: string) => new Date(`${day.slice(0, 10)}T12:00:00Z`);

const STANDING: Record<string, string> = { sub: "Sub", loan: "On loan", inactive: "Inactive" };

/** One team of a career's season: its mark and name, the role, and how the stretch began or ended that year. */
function CareerTeam({
  atlas,
  team,
  span,
  year,
  role,
}: {
  atlas: Atlas;
  team: { team?: string; teamName: string };
  span?: CareerSpan;
  year: string;
  role?: string;
}) {
  const known = team.team && atlas.team(team.team) ? team.team : undefined;
  const side = known ? sideOf(atlas, known) : namedSide(atlas, undefined, team.teamName)!;
  const marks: string[] = [];
  if (span?.from?.startsWith(year)) marks.push(`Joined ${MON.format(noon(span.from))}`);
  if (span?.to?.startsWith(year)) marks.push(`Left ${MON.format(noon(span.to))}`);
  if (span?.status && STANDING[span.status]) marks.push(STANDING[span.status]!);
  // A team renamed while the player was in it: the name it had then, and the one it took.
  if (span && span.teamName !== team.teamName) marks.push(`later ${span.teamName}`);
  else if (span?.names?.length) marks.push(`was ${span.names.at(-1)}`);
  const body = (
    <>
      <Disc side={side} size={30} />
      <span>
        <b>{known ? side.name : team.teamName}</b>
        {role || marks.length ? (
          <span className="bx-pp-meta">
            {role ? <Role role={role} /> : null}
            {marks.map((m) => (
              <small key={m}>{m}</small>
            ))}
          </span>
        ) : null}
      </span>
    </>
  );
  return known ? (
    <Go to={{ kind: "team", id: known }} className="bx-ss-who">
      {body}
      <ChevronRight size={16} aria-hidden />
    </Go>
  ) : (
    <div className="bx-ss-who" data-flat="">
      {body}
      <span />
    </div>
  );
}

/** One event of a career: the team's place, the event, and what the player did there. */
function CareerEventRow({
  e,
  atlas,
  kept,
  named,
}: {
  e: CareerEvent;
  atlas: Atlas;
  kept: boolean;
  /** The season had more than one team: each event says which. */
  named: boolean;
}) {
  const kda =
    e.games && e.kills !== undefined
      ? ((e.kills + (e.assists ?? 0)) / Math.max(1, e.deaths ?? 0)).toFixed(1)
      : undefined;
  const body = (
    <>
      <span
        className="bx-cr-pl"
        data-k={kept ? "later" : e.rank === 1 ? "won" : e.rank && e.rank <= 4 ? "top" : undefined}
      >
        {kept ? (
          <Later size="s" />
        ) : e.place ? (
          <>
            {e.rank === 1 ? <Trophy size={13} aria-hidden /> : null}
            {/* A shared place is its numbers alone: "5–8". */}
            {e.place.includes("–") ? e.place.replace(/(\d+)(st|nd|rd|th)/g, "$1") : e.place}
          </>
        ) : (
          "–"
        )}
      </span>
      <span>
        <b>{e.name}</b>
        {named ? <small>{e.teamName}</small> : null}
      </span>
      <span className="bx-cr-n">
        {kept ? null : kda ? (
          <>
            <b>{kda}</b>
            <small>
              <Meta facts={[fact.tag("KDA"), `${e.games} ${e.games === 1 ? "game" : "games"}`]} />
            </small>
          </>
        ) : (
          <small>No games</small>
        )}
      </span>
    </>
  );
  const event = e.event && atlas.tournament(e.event) ? e.event : undefined;
  const label = kept ? `${e.name}, kept back` : e.place ? `${e.name}, ${e.place}` : e.name;
  return event ? (
    <Go to={{ kind: "tournament", id: event }} className="bx-cr-ev" aria-label={label}>
      {body}
    </Go>
  ) : (
    <div className="bx-cr-ev" aria-label={label}>
      {body}
    </div>
  );
}

/** One season of a career: its best place, its numbers, its teams and its events. */
function OneSeason({ s, career }: { s: CareerSeason; career: LeagueCareer }) {
  const [all, setAll] = useFold(`season-${s.year}`);
  const { atlas } = career;
  const cells = [
    { value: String(s.games), label: s.games === 1 ? "Game" : "Games" },
    s.kda !== undefined && { value: s.kda.toFixed(1), label: "KDA" },
    s.killShare !== undefined && {
      value: `${Math.round(s.killShare * 100)}%`,
      label: "Kill share",
    },
    s.csPerGame !== undefined && { value: short(s.csPerGame), label: "CS a game" },
    s.goldPerGame !== undefined && { value: short(s.goldPerGame), label: "Gold a game" },
    s.damagePerGame !== undefined && {
      value: short(s.damagePerGame),
      label: "Damage a game",
    },
  ].filter((c): c is { value: string; label: string } => !!c);
  const events = all ? s.events : leading(s.events, s.kept);
  return (
    <section className="bx-ss">
      <header>
        <b>{s.year}</b>
        {s.best ? (
          <span className="bx-cr-best" data-k={s.best.rank === 1 ? "won" : undefined}>
            {s.best.rank === 1 ? <Trophy size={14} aria-hidden /> : null}
            <b>{s.best.place}</b>
            <span>{s.best.name}</span>
          </span>
        ) : null}
      </header>
      {s.games ? (
        <div className="bx-cr-nums">
          {cells.map((c) => (
            <span key={c.label}>
              <b>{c.value}</b>
              {c.label}
            </span>
          ))}
        </div>
      ) : null}
      {s.teams.map((t) => {
        const roles = [
          ...new Set(
            s.events.filter((e) => e.teamName === t.teamName).flatMap((e) => e.role ?? []),
          ),
        ];
        return (
          <div key={t.teamName} className="bx-ss-team">
            <CareerTeam
              atlas={atlas}
              team={t}
              span={spanOf(career.spans, t, s.year)}
              year={s.year}
              role={roles.join(", ") || undefined}
            />
          </div>
        );
      })}
      <div className="bx-cr-evs">
        {events.map((e) => (
          <CareerEventRow
            key={e.key}
            e={e}
            atlas={atlas}
            kept={s.kept.has(e.key)}
            named={s.teams.length > 1}
          />
        ))}
      </div>
      {s.events.length > SEASON_EVENTS ? (
        <button
          type="button"
          className="bx-cr-more"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? "Fewer events" : `All ${s.events.length} events`}
          <ChevronDown
            size={15}
            aria-hidden
            className="bx-mv-more"
            data-open={all ? "" : undefined}
          />
        </button>
      ) : null}
    </section>
  );
}

/**
 * A League player's whole career from Leaguepedia, season by season: the teams with their days
 * and renames, the role, every event with the team's place and the player's numbers, and the
 * season's totals and best place.
 */
export function CareerSeasons({
  career,
  kept,
}: {
  career: LeagueCareer;
  kept: (e: CareerEvent) => boolean;
}) {
  const [all, setAll] = useFold("careerSeasons");
  // A show match is played for a side made up for the day: no part of a career.
  const seasons = careerSeasons(
    career.events.filter((e) => !/^show/i.test(e.level ?? "")),
    kept,
  );
  if (!seasons.length) return null;
  const shown = all ? seasons : seasons.slice(0, 3);
  return (
    <>
      <h2 className="bx-h2">
        Career
        <small>since {seasons.at(-1)!.year}</small>
        {seasons.length > 3 ? (
          <More open={all} count={seasons.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-ss-list">
        {shown.map((s) => (
          <OneSeason key={s.year} s={s} career={career} />
        ))}
      </div>
      <p className="bx-pp-src">
        <a
          href={`https://lol.fandom.com/wiki/${encodeURIComponent(career.page.replace(/ /g, "_"))}`}
          target="_blank"
          rel="noreferrer"
        >
          Career from Leaguepedia
        </a>
      </p>
    </>
  );
}

/** The events and results of a player's team, as its own page lists them. */
export function TeamBefore({
  board,
  team,
  since = "",
  hide,
}: {
  board: Board;
  team: NonNullable<ReturnType<Board["atlas"]["team"]>>;
  /** The day the player joined, where it is known: nothing before it is theirs. */
  since?: string;
  hide: boolean;
}) {
  const { atlas } = board;
  const older = useHistory(team.id)
    .filter((p) => !atlas.match(p.id) && p.at >= since)
    .sort((a, b) => b.at.localeCompare(a.at));
  const all = atlas.matchesFor(team.id).filter((m) => m.scheduledAt >= since);
  return (
    <EventResults
      board={board}
      lines={eventsOf(board, team.id, team.discipline, all, hide ? [] : older).filter(
        (line) => lastDayOf(atlas, line.t) >= since.slice(0, 10),
      )}
      done={all.filter((m) => m.status === "finished").reverse()}
      older={older}
      subject={team.id}
      hide={hide}
      title={`${team.name}'s events and results`}
    />
  );
}
