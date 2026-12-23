import {
  type Atlas,
  type Player,
  type Tournament,
  champion,
  dateRange,
  money,
} from "@bearing/domain";
import {
  type Board as SlotBoard,
  type ClubLine,
  type FilledSlot,
  type Lead,
  type Season,
  type SeasonRead,
  type Status,
  type StepRead,
  type StepRule,
  CIRCUIT_STANDINGS,
  CLUB_ORGS,
  bandOf,
  boardsOf,
  carriedInto,
  clubKey,
  clubTable,
  cutOf,
  earned,
  leadsOf,
  orgOfPlayer,
  ordinalOf,
  readBoard,
  readSeason,
  seasonById,
  stepByRef,
} from "@bearing/domain/seasons";
import { Link, Navigate, useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  CircleHelp,
  Globe,
  ListOrdered,
  Milestone,
  ScrollText,
  Trophy,
  X,
} from "lucide-react";
import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRatings } from "~/data/ratings";
import { type SeasonRow, chancesOf, seasonOfTeam, useSeasonBook, useSeasons } from "~/data/seasons";
import { MatchRow } from "~/parts/rows/match-row";
import { useFold } from "~/ui/kept";
import { type Board, useBoard } from "~/view/board";
import { useWide } from "~/ui/wide";
import { Back } from "~/parts/back";
import { Go } from "~/parts/go";
import { Nudges, useEdges } from "~/ui/edges";
import { plainName, sideOf, standIn } from "~/view/side";
import { orgById, orgIdOfName } from "~/view/orgs";
import { PoolDrawing } from "~/parts/stages/pool";
import { ShowResults } from "~/screens/event/event";
import { CardSky, light } from "~/ui/sky/sky";
import { Disc } from "~/parts/marks/disc";
import { EventFace } from "~/parts/marks/event";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import { Problem } from "~/ui/problem";
import { TopCard } from "~/ui/sky/top-card";
import { Waiting, WaitingList } from "~/ui/waiting";

/**
 * A season and what it leads to: the steps in order with the one being played lit, its table
 * with what each place earns and where each team stands, and every region's slots at the
 * events it feeds. On a team's page, the team's own way through it; on an event's page, where
 * the event sits in it.
 */

const MONTH = new Intl.DateTimeFormat(undefined, {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const DAY = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
const at = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00Z`);

/** A step's days: exact where they are known, the month where they are only planned. */
function whenOf(step: StepRead): string {
  if (step.rule.roughly && !step.events.length) {
    const [a, b] = [MONTH.format(at(step.start)), MONTH.format(at(step.end))];
    return a === b ? a : `${a} – ${b}`;
  }
  return step.start === step.end ? DAY.format(at(step.start)) : dateRange(step.start, step.end);
}

/** What a place leads to, in the words of a tag: "MSI", "Worlds" with a quieter "Play-In". */
export function leadWords(lead: Lead): ReactNode {
  return lead.note && lead.note.length <= 14 ? (
    <>
      {lead.label} <i className="bx-hush">{lead.note}</i>
    </>
  ) : (
    lead.label
  );
}

/** A team's name, whether Kiming has the team or only its name from a source. */
function Who({
  atlas,
  id,
  size = 22,
  tight = false,
}: {
  atlas: Atlas;
  id: string;
  size?: number;
  /** Little room: a long name by its short tag. */
  tight?: boolean;
}) {
  const c = atlas.competitor(id);
  if (!c)
    return (
      <span className="bx-se-who">
        <Disc side={standIn({ name: id, image: undefined, person: false })} size={size} />
        <b>{id}</b>
      </span>
    );
  const side = sideOf(atlas, id);
  return (
    <Go to={{ kind: c.kind, id }} className="bx-se-who">
      <Disc side={side} size={size} />
      <b>{tight ? side.label : plainName(atlas, id)}</b>
    </Go>
  );
}

/**
 * Where a team stands against its table's cut, in one vocabulary everywhere: Qualified, In as it
 * stands, Out as it stands, Out; and, where it can still change, what it needs.
 */
function standingOf(
  status: Status | undefined,
  /** Where whoever misses the cut goes on to, where the season is not over for them. */
  others?: string,
): { k: string; words: string; needs?: string } | undefined {
  if (!status) return undefined;
  const s = status.standing;
  if (s.kind === "qualified") return { k: "go", words: "Qualified" };
  if (s.kind === "out")
    return others ? { k: "on", words: `On to ${others}` } : { k: "stop", words: "Out" };
  const wins = (n: number) => `${n} win${n === 1 ? "" : "s"}`;
  const needs = status.needs !== undefined ? `${wins(status.needs)} to qualify` : undefined;
  if (s.kind === "in") return { k: "in", words: "In as it stands", needs };
  return {
    k: "chase",
    words: others ? `${others} as it stands` : "Out as it stands",
    needs: needs ?? (s.behind ? `${wins(s.behind)} behind` : "Level with the cut"),
  };
}

/**
 * Kiming's chance as a share: never "100%" beside a team that can still miss out, nor "0%" beside
 * one that can still make it.
 */
function chanceWords(chance: number, status: Status | undefined): string {
  const kind = status?.standing.kind;
  const pc = Math.round(chance * 100);
  if (kind === "qualified") return "100%";
  if (kind === "out") return "0%";
  if (pc >= 100) return ">99%";
  if (pc <= 0) return "<1%";
  return `${pc}%`;
}

function StatusMark({ k }: { k: string }) {
  if (k === "go")
    return (
      <i className="bx-fate" data-k="go" aria-hidden>
        <Check size={12} strokeWidth={3} />
      </i>
    );
  if (k === "stop")
    return (
      <i className="bx-fate" data-k="out" aria-hidden>
        <X size={12} strokeWidth={3} />
      </i>
    );
  return <i className="bx-se-dot" data-k={k} aria-hidden />;
}

/** The bands of a step and what each leads to, as a row of chips. */
function LeadChips({ step }: { step: Pick<StepRead, "rule"> }) {
  const leads = step.rule.leads;
  if (!leads.length) return null;
  return (
    <div className="bx-se-leads">
      {leads.map((lead, i) => (
        <span
          key={i}
          className="bx-se-chip"
          data-k="go"
          data-long={lead.uncertain ? "" : undefined}
        >
          <b>{bandOf(lead)}</b>
          <ArrowRight size={12} aria-hidden />
          {leadWords(lead)}
          {/* What is not settled about a place is said, not kept behind a sign. */}
          {lead.uncertain ? <i className="bx-hush">{lead.uncertain}</i> : null}
        </span>
      ))}
    </div>
  );
}

/** A step's table: place, team, record, what the place leads to, where the team stands. */
function SeasonTable({ step, board }: { step: StepRead; board: Board }) {
  const table = step.table!;
  const { atlas, now } = board;
  const wide = useWide();
  const ids = useMemo(() => table.lines.map((l) => l.id), [table]);
  const ratings = useRatings(ids);
  const chances = useMemo(
    () => chancesOf(step, ratings, now, (id) => atlas.match(id)?.bestOf),
    [step, ratings, now, atlas],
  );
  const cut = cutOf(step.rule);
  const through = (id: string) => (table.statuses.get(id)?.standing.kind === "qualified" ? 0 : 1);
  // Before its first result a table has nobody in or out of anything: it is who takes part.
  const begun = table.lines.some((l) => l.wins + l.losses > 0);
  const rows = [...table.lines].sort((x, y) =>
    begun
      ? (table.ranks.get(x.id) ?? 99) - (table.ranks.get(y.id) ?? 99) ||
        through(x.id) - through(y.id)
      : plainName(atlas, x.id).localeCompare(plainName(atlas, y.id)),
  );
  // What the cut leads to is said once, in the chips over the table, not on every row.
  return (
    <div className="bx-se-t" data-chance={chances ? "" : undefined}>
      <div className="bx-se-row bx-se-head">
        <span />
        <span>Team</span>
        <span>W–L</span>
        <span>{begun ? "Where they stand" : ""}</span>
        {chances ? (
          <span title={cut ? `To finish in the top ${cut}, from Kiming's ratings` : undefined}>
            Chance<i> to qualify</i>
          </span>
        ) : null}
      </div>
      {rows.map((line, i) => {
        const rank = table.ranks.get(line.id) ?? i + 1;
        const status = begun ? table.statuses.get(line.id) : undefined;
        const said = standingOf(status, step.rule.others);
        const chance = chances?.get(line.id);
        return (
          <div
            key={line.id}
            className="bx-se-row"
            data-k={said?.k}
            data-cut={begun && i + 1 === cut && i + 1 < rows.length ? "" : undefined}
          >
            <span className="bx-se-n">{begun ? rank : ""}</span>
            <Who atlas={atlas} id={line.id} tight={!wide} />
            <span className="bx-se-wl bx-num">
              {line.wins}–{line.losses}
            </span>
            <span className="bx-se-st" data-k={said?.k}>
              {said && said.k !== "on" ? <StatusMark k={said.k} /> : null}
              <span>
                {said?.words}
                {said?.needs ? <small>{said.needs}</small> : null}
              </span>
            </span>
            {chances ? (
              <span className="bx-se-pc bx-num">
                {chance === undefined ? "" : chanceWords(chance, status)}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/**
 * The places a step has decided, where it has no table of its own to show. A place between two
 * known ones that Kiming has no result for is a line that says so, not a gap ("1st", "4th").
 */
function PlaceList({
  step,
  atlas,
  points,
}: {
  step: StepRead;
  atlas: Atlas;
  /** Club points for 1st, 2nd and so on, where the places earn them. */
  points?: number[];
}) {
  const bands = new Map<string, { from: number; ids: string[] }>();
  for (const [id, b] of step.places) {
    const key = `${b.from}-${b.to}`;
    const band = bands.get(key) ?? { from: b.from, ids: [] };
    band.ids.push(id);
    bands.set(key, band);
  }
  const covered = new Set(
    [...step.places.values()].flatMap((b) =>
      Array.from({ length: b.to - b.from + 1 }, (_, i) => b.from + i),
    ),
  );
  const top = Math.max(0, ...covered);
  for (let r = 1; r <= top; r++) {
    if (covered.has(r)) continue;
    let end = r;
    while (end + 1 <= top && !covered.has(end + 1)) end++;
    bands.set(`${r}-${end}`, { from: r, ids: [] });
    r = end;
  }
  const list = [...bands.entries()].sort((x, y) => x[1].from - y[1].from);
  return (
    <div className="bx-panel bx-se-places">
      {list.map(([key, { from, ids }]) => {
        const [a, b] = key.split("-").map(Number) as [number, number];
        const leads = ids.length ? leadsOf(step.rule, from).filter((l) => l.to >= b) : [];
        return (
          <div key={key} className="bx-se-place" data-k={leads.length ? "go" : undefined}>
            <b className="bx-num">{bandOf({ from: a, to: b })}</b>
            <span>
              {ids.length ? (
                ids.map((id) => <Who key={id} atlas={atlas} id={id} size={20} />)
              ) : (
                <span className="bx-se-off">
                  <CircleDashed size={15} aria-hidden />
                  Kiming has no result for {a === b ? "this place" : "these places"}
                </span>
              )}
            </span>
            <span className="bx-se-to">
              {leads.map((l, i) => (
                <span key={i} className="bx-se-chip">
                  {/* Club points as the number each place earns, not as the bare word. */}
                  {points && l.label === "Club points" && points[from - 1]
                    ? `${points[from - 1]} club points`
                    : leadWords(l)}
                </span>
              ))}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** One step of the season, drawn as it is played: its table, its bracket, or its places. */
/** Events of one step that each have a winner of their own: every league's qualifier. */
function separate(step: StepRead): Tournament[] {
  return step.events.filter((t) => champion(t)).length > 1 ? step.events : [];
}

/** The events of such a step, each with who won it. */
function EventsWon({ events, atlas, kept }: { events: Tournament[]; atlas: Atlas; kept: boolean }) {
  return (
    <div className="bx-panel bx-se-won">
      {events.map((t) => {
        const won = kept ? undefined : champion(t);
        return (
          <div key={t.id}>
            <Go to={{ kind: "tournament", id: t.id }}>
              <EventFace image={t.image} game={t.discipline} size={24} />
              <b>{t.name}</b>
            </Go>
            {won ? (
              <span>
                <Trophy size={13} aria-label="Won by" />
                <Who atlas={atlas} id={won} size={20} />
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function StepView({
  season,
  index,
  known,
  base,
  kept: hiding,
  atlas,
}: {
  /** Where every event of the season is on hand, not only the one the step draws. */
  atlas: Atlas;
  season: Season;
  index: number;
  known: SeasonRow["places"];
  base: SeasonRead;
  /** Results are kept hidden: no standings and no places. */
  kept: boolean;
}) {
  const first = base.steps[index]!;
  const board = useBoard(undefined, first.events[0] ? { event: first.events[0].id } : undefined);
  const wide = useWide();
  const [, setFocus] = useState<string>();
  const several = separate(first);
  // Shown again at one press, as on an event's own page: the matches of this step at hand.
  const held = first.events.flatMap((t) => board.atlas.matchesOf(t.id));
  const kept =
    hiding &&
    !(
      held.some((m) => m.status === "finished") &&
      !held.some((m) => m.veiled && m.status !== "scheduled")
    );
  const step = useMemo(
    () => readSeason(board.atlas, season, board.now, known).steps[index] ?? first,
    [board.atlas, board.now, season, known, index, first],
  );
  const game = step.rule.game ?? (season.game === "multi" ? undefined : season.game);
  // A qualifier with nothing to show still says what it is for: the next step of its game.
  const qualifies = /qualif/i.test(step.rule.name)
    ? base.steps.slice(index + 1).find((s) => game && (s.rule.game ?? season.game) === game)?.rule
        .name
    : undefined;
  const next = step.events
    .flatMap((t) => board.atlas.matchesOf(t.id))
    .filter((m) => m.status !== "finished" && !m.withdrawn && !m.lapsed)
    .filter((m) => !step.pool || step.pool.matches.some((x) => x.id === m.id))
    .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt))
    .slice(0, NEXT);
  const body = several.length ? (
    <EventsWon events={several} atlas={atlas} kept={kept} />
  ) : kept && step.places.size && !step.pool?.matches.length ? (
    <p className="bx-e-empty">
      The places are hidden with the scores. Settings turns Hide scores off.
    </p>
  ) : kept && step.table && !step.pool?.matches.length ? (
    <p className="bx-e-empty">The standings are hidden with the scores.</p>
  ) : step.table && !kept ? (
    <SeasonTable step={step} board={board} />
  ) : step.pool && step.pool.matches.length ? (
    <PoolDrawing pool={step.pool} last board={board} wide={wide} onFocus={setFocus} />
  ) : step.places.size ? (
    <PlaceList step={step} atlas={board.atlas} points={season.clubs?.points} />
  ) : board.loading ? (
    <WaitingList />
  ) : kept && step.state === "done" ? (
    <p className="bx-e-empty">The places are hidden with the scores.</p>
  ) : (
    <div className="bx-se-empty">
      <CircleDashed size={22} aria-hidden />
      <b>
        {step.state === "later"
          ? "Still to be played"
          : game === "trackmania"
            ? "Kiming has no source for this game's results"
            : step.events.length
              ? "Not drawn yet"
              : `Kiming has no results for ${step.rule.name}`}
      </b>
      {qualifies ? <span>Where the teams for {qualifies} are decided</span> : null}
      <span>{whenOf(step)}</span>
    </div>
  );
  return (
    <section className="bx-view bx-se-step" key={step.ref}>
      <h2 className="bx-h2">
        {/* A step played as one event is named by the way to it; several are listed under it. */}
        {step.events.length === 1 && !several.length ? (
          <Link
            to="/tournament/$tournamentId"
            params={{ tournamentId: step.events[0]!.id }}
            // The step may be one stage of a longer event: it opens there.
            hash={(step.table?.pool ?? step.pool)?.stage.id}
            className="bx-h2-go"
          >
            {step.rule.name}
            <ChevronRight size={18} aria-hidden />
          </Link>
        ) : (
          step.rule.name
        )}
        <small>{whenOf(step)}</small>
      </h2>
      {hiding ? (
        <div className="bx-se-show">
          <ShowResults matches={held} />
        </div>
      ) : null}
      <LeadChips step={step} />
      {step.events.length > 1 && !several.length ? (
        <div className="bx-se-evs">
          {step.events.map((t) => (
            <Link
              key={t.id}
              to="/tournament/$tournamentId"
              params={{ tournamentId: t.id }}
              className="bx-se-ev"
            >
              {t.name}
              <ChevronRight size={15} aria-hidden />
            </Link>
          ))}
        </div>
      ) : null}
      {body}
      {/* A table says how things stand, not what is on next. */}
      {step.state === "now" && step.table && next.length ? (
        <>
          <h2 className="bx-h2">Next</h2>
          <div className="bx-rows">
            {next.map((m) => (
              <MatchRow key={m.id} match={m} board={board} day inEvent />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}

/** Matches of the step being played that are listed under its table. */
const NEXT = 4;

/** The words under a step on the path: who won it, or how it is played. */
function stepLine(step: StepRead, atlas: Atlas, kept: boolean): string {
  const several = separate(step).length;
  if (several) return `${several} events`;
  if (!kept && step.winner && step.state === "done")
    return atlas.competitor(step.winner) ? plainName(atlas, step.winner) : step.winner;
  if (!kept && step.state === "done" && !step.events.length && !step.places.size)
    return "No results";
  if (step.rule.size) return `${step.rule.size} ${step.rule.format === "cut" ? "ranked" : "teams"}`;
  return "";
}

/** The season's steps in order, international ones marked, the one being played lit. */
function SeasonPath({
  read,
  chosen,
  onChoose,
  atlas,
  kept,
}: {
  read: SeasonRead;
  chosen: number;
  onChoose: (i: number) => void;
  atlas: Atlas;
  kept: boolean;
}) {
  const shown = read.steps.map((s, i) => ({ s, i })).filter(({ s }) => !s.rule.hidden);
  const strip = useRef<HTMLElement>(null);
  const edges = useEdges(strip);
  // The words of a step may come after it (who won it): the path is wider then.
  const words = shown.map(({ s }) => stepLine(s, atlas, kept)).join();
  // On a narrow screen the path is pushed along so that the step being looked at is in view.
  useLayoutEffect(() => {
    const box = strip.current;
    const on = box?.querySelector<HTMLElement>("[aria-pressed='true']");
    if (!box || !on || box.scrollWidth <= box.clientWidth) return;
    const [inner, outer] = [on.getBoundingClientRect(), box.getBoundingClientRect()];
    box.scrollLeft += inner.left - outer.left - outer.width / 2 + inner.width / 2;
  }, [chosen, words]);
  return (
    <div className="bx-se-pathbox">
      <nav
        className="bx-path bx-se-path"
        aria-label="The steps of the season"
        ref={strip}
        data-edges={edges}
      >
        {shown.map(({ s, i }, n) => (
          <Fragment key={s.ref}>
            {/* The games of a festival are played side by side: none leads to the next. */}
            {n && read.season.game !== "multi" ? (
              <span
                className="bx-path-go"
                data-done={shown[n - 1]!.s.state === "done" ? "" : undefined}
              >
                <ArrowRight size={15} aria-hidden />
              </span>
            ) : null}
            <button
              type="button"
              aria-pressed={i === chosen}
              data-state={s.state}
              data-intl={s.rule.international ? "" : undefined}
              onClick={() => onChoose(i)}
            >
              <small>
                {s.state === "now" ? (
                  <Ping />
                ) : s.rule.international ? (
                  <Globe size={12} aria-hidden />
                ) : null}
                {s.state === "done" ? "Finished" : s.state === "now" ? "Now" : whenOf(s)}
              </small>
              {s.rule.name}
              <i>{stepLine(s, atlas, kept)}</i>
            </button>
          </Fragment>
        ))}
      </nav>
      <Nudges of={strip} edges={edges} />
    </div>
  );
}

/** A region's share of a board: its slots, filled with a tick or open with what fills them. */
function BoardView({
  filled,
  board,
  atlas,
  home,
}: {
  filled: FilledSlot[];
  board: SlotBoard;
  atlas: Atlas;
  home?: string;
}) {
  const regions = board.regions.filter((r) => filled.some((f) => f.slot.region === r.key));
  return (
    <div className="bx-se-board">
      {regions.map((region) => {
        const slots = filled.filter((f) => f.slot.region === region.key);
        const done = slots.filter((f) => f.team).length;
        return (
          <section
            key={region.key}
            className="bx-se-region"
            data-home={region.key === home ? "" : undefined}
          >
            <h3>
              {region.name}
              <small className="bx-num">
                {slots.some((f) => f.slot.count)
                  ? slots.reduce((n, f) => n + (f.slot.count ?? 1), 0)
                  : done
                    ? `${done}/${slots.length}`
                    : `${slots.length} slot${slots.length === 1 ? "" : "s"}`}
              </small>
            </h3>
            {slots.length > 6 ? <Grouped slots={slots} atlas={atlas} /> : null}
            {(slots.length > 6 ? [] : slots).map((f, i) => (
              <div
                key={i}
                className="bx-se-slot"
                data-k={f.confirmed ? "go" : f.team ? "set" : "open"}
                title={f.slot.uncertain}
              >
                {f.team ? (
                  <Who atlas={atlas} id={f.team} size={20} />
                ) : (
                  <span className="bx-se-open">
                    <CircleDashed size={16} aria-hidden />
                    {f.slot.count ? <b className="bx-num">{f.slot.count}</b> : null}
                    {f.open}
                  </span>
                )}
                {f.slot.stage ? <small>{f.slot.stage}</small> : null}
                {f.confirmed ? (
                  <i className="bx-fate" data-k="go" aria-label="Confirmed">
                    <Check size={11} strokeWidth={3} aria-hidden />
                  </i>
                ) : null}
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}

/**
 * A region with many slots (a Major's invitations): its slots by stage, the teams that have
 * them as small marks and the open ones as one dashed line of the places that fill them.
 */
function Grouped({ slots, atlas }: { slots: FilledSlot[]; atlas: Atlas }) {
  const stages = [...new Set(slots.map((f) => f.slot.stage ?? ""))];
  return (
    <>
      {stages.map((stage) => {
        const here = slots.filter((f) => (f.slot.stage ?? "") === stage);
        const open = here.filter((f) => !f.team);
        const places = open.flatMap((f) => ("place" in f.slot.fill ? [f.slot.fill.place] : []));
        return (
          <div key={stage} className="bx-se-group">
            <small>
              {stage}
              <span className="bx-num">{here.length}</span>
            </small>
            <div>
              {here
                .filter((f) => f.team)
                .map((f) => (
                  <span key={f.team} className="bx-se-tick" data-k={f.confirmed ? "go" : "set"}>
                    <Who atlas={atlas} id={f.team!} size={18} />
                    {f.confirmed ? (
                      <Check size={11} strokeWidth={3} aria-label="Confirmed" />
                    ) : null}
                  </span>
                ))}
              {open.length ? (
                <span className="bx-se-open bx-se-tick" data-k="open">
                  <CircleDashed size={14} aria-hidden />
                  {places.length
                    ? `VRS ${places[0]}${places.length > 1 ? `–${places.at(-1)}` : ""}`
                    : `${open.length} open`}
                </span>
              ) : null}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** The region a team plays in, as a board names it, from what Kiming knows of the team. */
function regionOf(
  atlas: Atlas,
  id: string,
  board: SlotBoard,
  reads: readonly SeasonRead[],
  rows: readonly SeasonRow[],
): string | undefined {
  const keys = new Set(board.regions.map((r) => r.key));
  const team = atlas.team(id);
  if (team && keys.has(team.region)) return team.region;
  // Listed for one of its region's slots at another event of the year (Worlds, for MSI).
  const listed = rows.flatMap((r) => r.listed).find((l) => l.team === id && l.region);
  if (listed?.region && keys.has(listed.region)) return listed.region;
  for (const read of reads) {
    const region = read.season.region;
    if (
      region &&
      keys.has(region) &&
      // Abroad every region plays: only a step of its own league says where a team is from.
      read.steps.some(
        (s) => !s.rule.international && s.events.some((t) => t.participantIds.includes(id)),
      )
    )
      return region;
    for (const step of read.steps) {
      const key = step.rule.key.replace(/^vrs-/, "");
      if (step.rule.key.startsWith("vrs-") && keys.has(key) && step.places.has(id)) return key;
    }
  }
  return undefined;
}

/** The teams listed at a board's event, by region: the event itself, the job's rows, the rules. */
function listedOf(
  board: SlotBoard,
  reads: readonly SeasonRead[],
  rows: readonly SeasonRow[],
  atlas: Atlas,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (region: string | undefined, team: string) => {
    if (!region) return;
    const list = out.get(region) ?? [];
    if (!list.includes(team)) list.push(team);
    out.set(region, list);
  };
  for (const row of rows)
    for (const l of row.listed) if (l.step === board.step) add(l.region, l.team ?? l.name);
  const step = reads.flatMap((r) => r.steps).find((s) => s.ref === board.step);
  for (const t of step?.events ?? [])
    for (const id of t.participantIds) add(regionOf(atlas, id, board, reads, rows), id);
  for (const e of board.entrants ?? []) {
    const known = atlas.world.competitors.find(
      (c) => c.kind === "team" && c.name.toLowerCase() === e.name.toLowerCase(),
    );
    add(e.region, known?.id ?? e.name);
  }
  return out;
}

/** Clubs shown before the rest. */
const CLUBS = 10;

/** The clubs' table: Kiming's count from the games it follows, next to the official order. */
function ClubTable({ read, atlas, kept }: { read: SeasonRead; atlas: Atlas; kept: boolean }) {
  const rules = read.season.clubs!;
  const lines: ClubLine[] = useMemo(() => clubTable(read, atlas), [read, atlas]);
  // In the official order once there is one, every club in it, with Kiming's points beside
  // those it has results for: a table in Kiming's partial order next to the official place
  // would read as two rankings in one.
  const rows = useMemo(() => {
    const final = rules.final ?? [];
    if (!final.length)
      return lines.map((line) => ({
        key: line.key,
        rank: line.final?.rank,
        prize: line.final?.prize,
        name: line.name,
        line,
      }));
    return [...final]
      .sort((a, b) => a.rank - b.rank)
      .map((f) => {
        const key = clubKey(f.club);
        const line = lines.find((l) => l.key === key || clubKey(l.name) === key);
        return {
          key: f.club,
          rank: f.rank as number | undefined,
          prize: f.prize as number | undefined,
          name: line?.name ?? f.club,
          line,
        };
      });
  }, [rules.final, lines]);
  const counted = rules.events.filter((e) => e.game && e.game !== "trackmania");
  const missing = rules.events.length - counted.length;
  const [all, setAll] = useFold("clubTable");
  // Once the organiser has its final order, that order is the table, and Kiming's partial points
  // are left out: two orders side by side read as one that disagrees with itself.
  const official = !!rules.final?.length;
  return (
    <>
      <h2 className="bx-h2">
        Club Championship
        {official ? null : (
          <small>
            Kiming's points from {counted.length} of {rules.events.length} events
          </small>
        )}
        <a href={rules.standings} target="_blank" rel="noreferrer" className="bx-sq-src">
          Official standings
          <ArrowUpRight size={14} aria-hidden />
        </a>
      </h2>
      {kept ? <p className="bx-e-empty">The places are hidden with the scores.</p> : null}
      <div className="bx-panel bx-se-clubs" data-official={official ? "" : undefined} hidden={kept}>
        <div className="bx-se-club bx-se-head">
          <span className="bx-se-n">Place</span>
          <b>Club</b>
          <span className="bx-se-pts">{official ? "Prize" : "Points"}</span>
        </div>
        {(all ? rows : rows.slice(0, CLUBS)).map(({ key, rank, prize, name, line }) => {
          const id = orgIdOfName(atlas, name);
          const body = (
            <>
              <span className="bx-se-n">{rank ? ordinalOf(rank) : "–"}</span>
              <b>{name}</b>
              <span className="bx-se-games">
                {(line?.results ?? []).map((r) => (
                  <span
                    key={r.step}
                    className="bx-se-chip"
                    data-k={r.place === 1 ? "won" : undefined}
                  >
                    {atlas.discipline(r.game).short} {ordinalOf(r.place)}
                  </span>
                ))}
              </span>
              <span className="bx-se-pts bx-num">
                {official ? (prize ? money(prize, "USD") : "") : line?.points || "–"}
              </span>
            </>
          );
          return orgById(atlas, id) ? (
            <Go key={key} to={{ kind: "organization", id }} className="bx-se-club">
              {body}
            </Go>
          ) : (
            <div key={key} className="bx-se-club">
              {body}
            </div>
          );
        })}
        {rows.length > CLUBS ? (
          <button type="button" className="bx-rec-more" onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `All ${rows.length} clubs`}
            <ChevronDown size={15} data-open={all ? "" : undefined} aria-hidden />
          </button>
        ) : null}
        {official ? null : (
          <div className="bx-se-club" data-k="rest">
            <span className="bx-se-n" />
            <span className="bx-se-off">
              <CircleDashed size={15} aria-hidden />
              {`Kiming has no results for the other ${missing} events: their points are not counted`}
            </span>
          </div>
        )}
      </div>
    </>
  );
}

/** What Kiming cannot know about the season, and where its rules are. */
function Facts({ season }: { season: Season }) {
  const circuit = season.id.startsWith("chess-");
  if (!season.unknown?.length && !season.rules) return null;
  return (
    <>
      {/* One link needs no heading over it. */}
      {season.unknown?.length ? <h2 className="bx-h2">About</h2> : null}
      <div className="bx-panel bx-se-facts">
        {season.unknown?.map((line) => (
          <div key={line} className="bx-se-fact" data-k="unknown">
            <CircleHelp size={15} aria-hidden />
            <span>{line}</span>
          </div>
        ))}
        {circuit ? (
          <a href={CIRCUIT_STANDINGS} target="_blank" rel="noreferrer" className="bx-se-fact">
            <ListOrdered size={15} aria-hidden />
            <span>FIDE Circuit standings</span>
            <ArrowUpRight size={15} aria-hidden />
          </a>
        ) : null}
        {season.rules ? (
          <a href={season.rules} target="_blank" rel="noreferrer" className="bx-se-fact">
            <ScrollText size={15} aria-hidden />
            <span>Rules</span>
            <ArrowUpRight size={15} aria-hidden />
          </a>
        ) : null}
      </div>
    </>
  );
}

/** The seasons whose places fill these boards, besides the season itself. */
function feeding(season: Season, book: readonly Season[]): Season[] {
  const ids = new Set<string>();
  for (const { season: owner, board } of boardsOf(season, book)) {
    ids.add(owner.id);
    for (const slot of board.slots)
      if ("step" in slot.fill) ids.add(slot.fill.step.slice(0, slot.fill.step.lastIndexOf("/")));
  }
  ids.delete(season.id);
  return [...ids].flatMap((id) => seasonById(id, book) ?? []);
}

/** "Road to the MSI" is the slots at MSI: the panel is called for what it lists. */
function slotsTitle(title: string): string {
  return `Slots at ${title.replace(/^Road to (the )?/, "")}`;
}

/** The one event a short season is about, once it has begun. */
function soleEvent(steps: StepRead[]): string | undefined {
  const held = steps.filter((s) => s.events.length);
  const one = held[0];
  return steps.length <= 2 &&
    held.length === 1 &&
    one!.events.length === 1 &&
    one!.state !== "later"
    ? one!.events[0]!.id
    : undefined;
}

export function SeasonPage({
  seasonId,
  step: chosen,
}: {
  seasonId: string;
  /** The step being looked at, by its key: kept in the address. */
  step?: string;
}) {
  const base = useBoard();
  const navigate = useNavigate();
  const own = useSearch({ from: "/_app/season/$seasonId" });
  // What is looked at is put in the address in place of the one before: a reload and a shared
  // link show the same, the page stays where it is scrolled to, going back leads out.
  const look = (next: { step?: string }) =>
    void navigate({
      to: "/season/$seasonId",
      params: { seasonId },
      search: { ...own, ...next },
      replace: true,
      resetScroll: false,
    });
  const book = useSeasonBook();
  const season = book ? seasonById(seasonId, book) : undefined;
  const all = useMemo(
    () => (season && book ? [season, ...feeding(season, book)] : []),
    [season, book],
  );
  const { reads, rows, atlas, loading, kept } = useSeasons(base.atlas, all, base.now);
  const boards = useMemo(() => (season && book ? boardsOf(season, book) : []), [season, book]);
  const read = reads[0];
  const filled = useMemo(
    () =>
      boards.map(({ board }) =>
        readBoard(board, reads, listedOf(board, reads, rows, atlas), (ref) =>
          book ? (stepByRef(ref, book)?.step.name ?? ref) : ref,
        ),
      ),
    [boards, reads, rows, atlas, book],
  );
  if (!book) return <Waiting inner at="season" />;
  if (!season || !read)
    return (
      <>
        <Back />
        <Problem title="This season could not be found.">The link may be wrong.</Problem>
      </>
    );
  const index = read.steps.findIndex((s) => s.rule.key === chosen);
  // A season that is over opens on its own last step with results: a league's on its playoffs,
  // not on the World Championship its teams went on to.
  const known = (s: StepRead) => !s.rule.hidden && (s.places.size > 0 || s.events.length > 0);
  const ownLast =
    season.game === "multi"
      ? -1
      : read.steps.findLastIndex((s) => known(s) && !s.rule.international);
  const lastKnown = ownLast >= 0 ? ownLast : read.steps.findLastIndex(known);
  const over = read.steps.every((s) => s.rule.hidden || s.state === "done");
  const pick = index >= 0 ? index : over && lastKnown >= 0 ? lastKnown : read.at;
  const shown = read.steps.filter((s) => !s.rule.hidden);
  // The World Cup begins with its first game's event, not with the qualifiers of the spring.
  const first =
    (season.game === "multi" && shown.find((s) => !s.rule.key.endsWith("qualifiers"))) || shown[0];
  const last = shown.at(-1);
  const state = shown.every((s) => s.state === "done")
    ? "done"
    : shown.every((s) => s.state === "later")
      ? "later"
      : "now";
  const games =
    season.game === "multi"
      ? [...new Set(season.steps.flatMap((s) => (s.game ? [s.game] : [])))]
      : [season.game];
  // The slots shown are those of the event the step leads up to: the next one on the way.
  const ahead = boards.map(({ board }) =>
    read.steps.findIndex((s) => s.ref === board.step || s.rule.ref === board.step),
  );
  const toward = ahead.findIndex((i) => i >= pick);
  const shownBoard = toward >= 0 ? toward : boards.length - 1;
  const theBoard = boards[shownBoard];
  // A circuit that is one event and the way into it (a Major and its invitations): once the event
  // has begun its own page says all of it, and there are not two pages of one event.
  const sole = soleEvent(shown);
  if (sole)
    return <Navigate to="/tournament/$tournamentId" params={{ tournamentId: sole }} replace />;
  const tint = { "--event": "var(--accent)" } as CSSProperties;
  // Of a festival of games the club that won it all, else whoever won the last step of its own:
  // Worlds ends the LCK's year, but does not make a Chinese team the LCK's champion.
  const crown = shown.findLast((s) => !s.rule.international) ?? last;
  const winner = kept
    ? undefined
    : season.clubs
      ? season.clubs.final?.[0]?.club
      : crown?.state === "done"
        ? crown.winner
        : undefined;
  const ends = shown.map((s) => s.end).sort();
  return (
    <>
      <Back />
      <TopCard className="bx-stage bx-e-card bx-se-card" style={tint}>
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <div>
              <div className="bx-hrow">
                {state === "now" ? (
                  <span className="bx-tag" data-k="later">
                    <Ping />
                    Under way
                  </span>
                ) : (
                  <span className="bx-tag" data-k={state === "done" ? "done" : "later"}>
                    {state === "done" ? "Finished" : `From ${first ? whenOf(first) : ""}`}
                  </span>
                )}
                {/* Two games are named; more would run off the line, and the steps below name them. */}
                <span>
                  {games.length > 2
                    ? `${games.length} of its games on Kiming`
                    : games.map((g) => atlas.discipline(g).name).join(", ")}
                </span>
              </div>
              <h1 className="bx-e-name" {...light("var(--accent)", 560, 0.9)}>
                {season.name}
              </h1>
              <p className="bx-e-facts">
                <Meta
                  wrap
                  facts={[
                    first && last
                      ? fact.lead(
                          <>
                            <CalendarDays size={14} aria-hidden />
                            {dateRange(first.start, ends.at(-1)!)}
                          </>,
                        )
                      : null,
                    <>
                      <Milestone size={14} aria-hidden />
                      {season.game === "multi" ? `${shown.length} parts` : `${shown.length} steps`}
                    </>,
                    winner ? (
                      <span className="bx-se-crown">
                        <Trophy size={14} aria-hidden />
                        Won by {atlas.competitor(winner) ? plainName(atlas, winner) : winner}
                      </span>
                    ) : null,
                  ]}
                />
              </p>
            </div>
          </div>
          <SeasonPath
            read={read}
            chosen={pick}
            onChoose={(i) => look({ step: read.steps[i]?.rule.key })}
            atlas={atlas}
            kept={kept}
          />
        </div>
      </TopCard>

      <div className="bx-view bx-e-cols" data-loading={loading ? "" : undefined}>
        <div>
          <StepView
            key={read.steps[pick]!.ref}
            season={season}
            index={pick}
            known={rows.flatMap((r) => r.places)}
            base={read}
            kept={kept}
            atlas={atlas}
          />
        </div>
        <div>
          {season.clubs ? <ClubTable read={read} atlas={atlas} kept={kept} /> : null}
          {theBoard ? (
            <>
              <h2 className="bx-h2">
                {slotsTitle(theBoard.board.title)}
                {/* Before the event how many are settled; at it they all are. */}
                {kept ||
                (read.steps[ahead[shownBoard] ?? -1]?.state ?? "later") !== "later" ? null : (
                  <small>
                    {filled[shownBoard]!.filter((f) => f.confirmed).length} of{" "}
                    {filled[shownBoard]!.length} confirmed
                  </small>
                )}
              </h2>
              <BoardView
                filled={
                  // Who has a slot tells who won: with results hidden, what each is for only.
                  kept
                    ? filled[shownBoard]!.map((f) => ({ ...f, team: undefined, confirmed: false }))
                    : filled[shownBoard]!
                }
                board={theBoard.board}
                atlas={atlas}
                home={season.region}
              />
            </>
          ) : null}
          <Facts season={season} />
        </div>
      </div>
    </>
  );
}

/** Words for where a team is in a step being played: "4th · 2 ahead". */
function nowWords(step: StepRead, id: string): { place?: string; said?: string; k?: string } {
  const rank = step.table?.ranks.get(id);
  const said = standingOf(step.table?.statuses.get(id), step.rule.others);
  return {
    place: rank ? ordinalOf(rank) : undefined,
    said: said?.words,
    k: said?.k,
  };
}

/** Whether a team is in the events of a step, or listed for it: its place there is certain. */
function inStep(read: SeasonRead, ref: string | undefined, id: string, rows: readonly SeasonRow[]) {
  if (!ref) return false;
  const step = read.steps.find((s) => s.ref === ref || `${read.season.id}/${s.rule.key}` === ref);
  return (
    !!step?.events.some((t) => t.participantIds.includes(id)) ||
    rows.some((r) => r.listed.some((l) => l.step === ref && l.team === id))
  );
}

/** One step of a team's way through its season. */
interface StripCard {
  i: number;
  step: StepRead;
  /** Its place, large. */
  big: string;
  /** Its state, as the styles name it. */
  k?: string;
  /** What the place earned, or where the team stands. */
  sub: ReactNode;
  /** What it earned is confirmed by the event it leads to. */
  ok: boolean;
  live?: boolean;
}

/** A team's way through its season: its place at each step and what each earned. */
export function SeasonStrip({ teamId, board }: { teamId: string; board: Board }) {
  const book = useSeasonBook();
  const season = book ? seasonOfTeam(board.atlas, book, teamId) : undefined;
  const list = useMemo(() => (season ? [season] : []), [season]);
  const { reads, rows, kept } = useSeasons(board.atlas, list, board.now);
  const read = reads[0];
  // Every step says where the team finished: with results hidden there is nothing to show.
  if (!season || !read || kept) return null;
  const cards = read.steps.flatMap((step, i): StripCard[] => {
    if (step.rule.hidden) return [];
    const played =
      step.events.some((t) => t.participantIds.includes(teamId)) || step.places.has(teamId);
    const listed = rows.some((r) => r.listed.some((l) => l.step === step.ref && l.team === teamId));
    // Abroad, only the events the team plays at or has earned.
    if (step.rule.international && !played && !listed) return [];
    const won = earned(step, teamId);
    if (won) {
      const lead = won.leads[0];
      const ok = lead?.step
        ? inStep(
            read,
            lead.step.includes("/") ? lead.step : `${season.id}/${lead.step}`,
            teamId,
            rows,
          )
        : false;
      return [
        { i, step, big: won.place, k: lead ? "go" : "out", sub: lead ? leadWords(lead) : "", ok },
      ];
    }
    if (step.state === "now" && step.table) {
      const w = nowWords(step, teamId);
      const cut = cutOf(step.rule);
      const rank = step.table.ranks.get(teamId);
      const lead = rank ? leadsOf(step.rule, rank)[0] : undefined;
      // Earned for sure: what it leads to, ticked. Still open: where it stands, and the cut.
      const sub =
        w.k === "go" ? (
          (lead?.label ?? w.said ?? "")
        ) : w.k === "stop" ? (
          (w.said ?? "")
        ) : (
          <Meta facts={[fact.lead(w.said), cut ? `Needs top ${cut}` : ""]} />
        );
      return [{ i, step, big: w.place ?? "", k: w.k, sub, ok: w.k === "go", live: true }];
    }
    if (step.state === "done")
      return played ? [{ i, step, big: "", k: undefined, sub: "Played", ok: false }] : [];
    return [
      { i, step, big: "", k: "later", sub: whenOf(step), ok: false, live: step.state === "now" },
    ];
  });
  if (!cards.length) return null;
  return (
    <>
      <h2 className="bx-h2">
        {season.name}
        <small>step by step</small>
      </h2>
      <div className="bx-se-strip">
        {cards.map((c, n) => (
          <Fragment key={c.step.ref}>
            {n ? <ArrowRight size={14} className="bx-se-arrow" aria-hidden /> : null}
            <Link
              to="/season/$seasonId"
              params={{ seasonId: season.id }}
              search={{ step: c.step.rule.key }}
              className="bx-se-card2"
              data-k={c.k}
              data-intl={c.step.rule.international ? "" : undefined}
            >
              <small>
                {c.live ? (
                  <Ping />
                ) : c.step.rule.international ? (
                  <Globe size={12} aria-hidden />
                ) : null}
                {c.step.rule.name}
              </small>
              <b className="bx-num">{c.big || (c.k === "later" ? "" : "–")}</b>
              <span>
                {c.sub}
                {c.ok ? <Check size={13} strokeWidth={3} aria-label="confirmed" /> : null}
              </span>
            </Link>
          </Fragment>
        ))}
      </div>
    </>
  );
}

/**
 * Where an event sits in its season: the season's name, the step's place among the steps, and a
 * way to the season's page. Shown in the event's top card.
 */
export function SeasonOfEvent({ t, now }: { t: Tournament; now: number }) {
  const book = useSeasonBook();
  const mark = t.season;
  const season = mark && book ? seasonById(mark.id, book) : undefined;
  if (!season || !mark) return null;
  // An international event is shown in the season of the league that leads to it, where the
  // viewer came from one; otherwise in its own.
  const shown = season.steps.filter((s) => !s.hidden);
  // What more there is in it than this event: the international ones, by name.
  const abroad = shown.filter((s) => s.international && s.key !== mark.step).map((s) => s.name);
  // A season of this event alone has no page of its own once the event has begun (`soleEvent`).
  if (shown.length <= 2 && Date.parse(`${t.start}T00:00:00Z`) <= now) return null;
  return (
    <Link to="/season/$seasonId" params={{ seasonId: season.id }} className="bx-se-of">
      <span>
        {/* A league's one event of the year goes by the season's own name. */}
        <Meta
          wrap
          facts={[
            fact.lead(
              season.name.replace(" season", "") === t.name ? "The whole season" : season.name,
            ),
            abroad.length && abroad.length < 5
              ? `with ${new Intl.ListFormat("en-GB").format(abroad)}`
              : "",
          ]}
        />
      </span>
      <ChevronRight size={16} aria-hidden />
    </Link>
  );
}

/**
 * The step of a season an event's stage is, where the event is one: what its places lead to,
 * for its standings and over its brackets.
 */
export function useEventStep(
  t: Tournament | undefined,
): (stageId: string | undefined) => StepRule | undefined {
  const book = useSeasonBook();
  return (stageId) => {
    const mark = t?.season;
    if (!mark || !book) return undefined;
    const key = mark.stages?.find((s) => s.stage === stageId)?.step ?? mark.step;
    return stepByRef(`${mark.id}/${key}`, book)?.step;
  };
}

/** Which of an event's stages count on in another's table, as its season says. */
export function useCarried(t: Tournament | undefined) {
  const book = useSeasonBook();
  return useMemo(
    () => (t?.season && book ? carriedInto(t, seasonById(t.season.id, book)) : undefined),
    [t, book],
  );
}

/** The bands of an event's step as chips, over the drawing of the stage. */
export function EventLeads({ rule }: { rule: StepRule | undefined }) {
  if (!rule?.leads.length) return null;
  return <LeadChips step={{ rule }} />;
}

/**
 * The organisation a chess player plays for, as a chip on the player's page: the one the store
 * has on the player, or Kiming's own list of who played for whom at the Esports World Cup.
 */
export function ClubChip({ player, atlas }: { player: Player; atlas: Atlas }) {
  const orgId = orgOfPlayer(player);
  if (!orgId) return null;
  const org =
    atlas.world.organizations.find((o) => o.id === orgId) ?? CLUB_ORGS.find((o) => o.id === orgId);
  return (
    <span
      className="bx-se-org"
      style={{ "--c": org?.colors.primary ?? "var(--ink)" } as CSSProperties}
    >
      <i aria-hidden />
      {org?.name ?? orgId}
    </span>
  );
}
