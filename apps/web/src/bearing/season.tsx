import "./pages-event.css";
import "./pages-season.css";
import { type Atlas, type Player, type Tournament, dateRange } from "@bearing/domain";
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
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CalendarDays,
  Check,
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
import { useRatings } from "../lib/ratings";
import { type SeasonRow, chancesOf, seasonOfTeam, useSeasonBook, useSeasons } from "../lib/seasons";
import { type Board, useBoard, useWide } from "./board";
import { Back, Go } from "./links";
import { plainName, sideOf, standIn } from "./model";
import { PoolDrawing } from "./pool";
import { CardSky, light } from "./sky";
import { Disc, Meta, Ping, Problem, Segmented, TopCard, Waiting, fact } from "./ui";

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
function Who({ atlas, id, size = 22 }: { atlas: Atlas; id: string; size?: number }) {
  const c = atlas.competitor(id);
  if (!c)
    return (
      <span className="bx-se-who">
        <Disc side={standIn({ name: id, image: undefined, person: false })} size={size} />
        <b>{id}</b>
      </span>
    );
  return (
    <Go to={{ kind: c.kind, id }} className="bx-se-who">
      <Disc side={sideOf(atlas, id)} size={size} />
      <b>{plainName(atlas, id)}</b>
    </Go>
  );
}

/** Where a team stands against its table's cut, as a mark and a few words. */
function standingOf(status: Status | undefined): { k: string; words: string } | undefined {
  if (!status) return undefined;
  const s = status.standing;
  if (s.kind === "qualified") return { k: "go", words: "Qualified" };
  if (s.kind === "out") return { k: "stop", words: "Out" };
  const needs =
    status.needs !== undefined
      ? `Needs ${status.needs} win${status.needs === 1 ? "" : "s"}`
      : undefined;
  if (s.kind === "in") {
    if (needs && status.needs! <= 2) return { k: "in", words: needs };
    return { k: "in", words: s.ahead ? `${s.ahead} ahead` : "In a spot" };
  }
  return { k: "chase", words: needs ?? `${s.behind} behind` };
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
        <span key={i} className="bx-se-chip" data-k="go" title={lead.uncertain}>
          <b>{bandOf(lead)}</b>
          <ArrowRight size={12} aria-hidden />
          {leadWords(lead)}
          {lead.uncertain ? <CircleHelp size={12} aria-label="Not certain" /> : null}
        </span>
      ))}
    </div>
  );
}

/** A step's table: place, team, record, what the place leads to, where the team stands. */
function SeasonTable({ step, board }: { step: StepRead; board: Board }) {
  const table = step.table!;
  const { atlas, now } = board;
  const ids = useMemo(() => table.lines.map((l) => l.id), [table]);
  const ratings = useRatings(ids);
  const chances = useMemo(
    () => chancesOf(step, ratings, now, (id) => atlas.match(id)?.bestOf),
    [step, ratings, now, atlas],
  );
  const cut = cutOf(step.rule);
  const rows = [...table.lines].sort(
    (x, y) => (table.ranks.get(x.id) ?? 99) - (table.ranks.get(y.id) ?? 99),
  );
  return (
    <div className="bx-se-t" data-chance={chances ? "" : undefined}>
      {rows.map((line, i) => {
        const rank = table.ranks.get(line.id) ?? i + 1;
        const leads = leadsOf(step.rule, rank);
        const said = standingOf(table.statuses.get(line.id));
        const chance = chances?.get(line.id);
        return (
          <div
            key={line.id}
            className="bx-se-row"
            data-k={said?.k}
            data-cut={i + 1 === cut && i + 1 < rows.length ? "" : undefined}
          >
            <span className="bx-se-n">{rank}</span>
            <Who atlas={atlas} id={line.id} />
            <span className="bx-se-wl bx-num">
              {line.wins}–{line.losses}
            </span>
            <span className="bx-se-to">
              {leads[0] ? <span className="bx-se-chip">{leads[0].label}</span> : null}
            </span>
            <span className="bx-se-st" data-k={said?.k} title={said?.words}>
              {said ? <StatusMark k={said.k} /> : null}
              <span>{said?.words}</span>
            </span>
            {chances ? (
              <span className="bx-se-pc bx-num" title="Kiming's chance, from its ratings">
                {chance === undefined ? "" : `${Math.round(chance * 100)}%`}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** The places a step has decided, where it has no table of its own to show. */
function PlaceList({ step, atlas }: { step: StepRead; atlas: Atlas }) {
  const bands = new Map<string, { from: number; ids: string[] }>();
  for (const [id, b] of step.places) {
    const key = `${b.from}-${b.to}`;
    const band = bands.get(key) ?? { from: b.from, ids: [] };
    band.ids.push(id);
    bands.set(key, band);
  }
  const list = [...bands.entries()].sort((x, y) => x[1].from - y[1].from);
  return (
    <div className="bx-panel bx-se-places">
      {list.map(([key, { from, ids }]) => {
        const [a, b] = key.split("-").map(Number) as [number, number];
        const leads = leadsOf(step.rule, from).filter((l) => l.to >= b);
        return (
          <div key={key} className="bx-se-place" data-k={leads.length ? "go" : undefined}>
            <b className="bx-num">{bandOf({ from: a, to: b })}</b>
            <span>
              {ids.map((id) => (
                <Who key={id} atlas={atlas} id={id} size={20} />
              ))}
            </span>
            <span className="bx-se-to">
              {leads.map((l, i) => (
                <span key={i} className="bx-se-chip">
                  {leadWords(l)}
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
function StepView({
  season,
  index,
  known,
  base,
}: {
  season: Season;
  index: number;
  known: SeasonRow["places"];
  base: SeasonRead;
}) {
  const first = base.steps[index]!;
  const board = useBoard(undefined, first.events[0] ? { event: first.events[0].id } : undefined);
  const wide = useWide();
  const [, setFocus] = useState<string>();
  const step = useMemo(
    () => readSeason(board.atlas, season, board.now, known).steps[index] ?? first,
    [board.atlas, board.now, season, known, index, first],
  );
  const game = step.rule.game ?? (season.game === "multi" ? undefined : season.game);
  const body = step.table ? (
    <SeasonTable step={step} board={board} />
  ) : step.pool && step.pool.matches.length ? (
    <PoolDrawing pool={step.pool} last board={board} wide={wide} onFocus={setFocus} />
  ) : step.places.size ? (
    <PlaceList step={step} atlas={board.atlas} />
  ) : board.loading ? (
    <Waiting inner at="tournament" />
  ) : (
    <div className="bx-se-empty">
      <CircleDashed size={22} aria-hidden />
      <b>
        {step.state === "later"
          ? `From ${whenOf(step)}`
          : game === "trackmania"
            ? "No source"
            : step.events.length
              ? "Not drawn yet"
              : "No results"}
      </b>
    </div>
  );
  return (
    <section className="bx-view bx-se-step" key={step.ref}>
      <h2 className="bx-h2">
        {step.rule.name}
        <small>{whenOf(step)}</small>
      </h2>
      <LeadChips step={step} />
      {/* The way into the step's events comes first: what is drawn below may be a bracket still
          to be filled, as tall as a phone, while the event itself is being played. */}
      {step.events.length ? (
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
    </section>
  );
}

/** The words under a step on the path: who won it, or how it is played. */
function stepLine(step: StepRead, atlas: Atlas): string {
  if (step.winner && step.state === "done")
    return atlas.competitor(step.winner) ? plainName(atlas, step.winner) : step.winner;
  if (step.rule.size) return `${step.rule.size} ${step.rule.format === "cut" ? "ranked" : "teams"}`;
  return "";
}

/** The season's steps in order, international ones marked, the one being played lit. */
function SeasonPath({
  read,
  chosen,
  onChoose,
  atlas,
}: {
  read: SeasonRead;
  chosen: number;
  onChoose: (i: number) => void;
  atlas: Atlas;
}) {
  const shown = read.steps.map((s, i) => ({ s, i })).filter(({ s }) => !s.rule.hidden);
  const strip = useRef<HTMLElement>(null);
  // On a narrow screen the path is pushed along so that the step being looked at is in view.
  useLayoutEffect(() => {
    const box = strip.current;
    const on = box?.querySelector<HTMLElement>("[aria-pressed='true']");
    if (!box || !on || box.scrollWidth <= box.clientWidth) return;
    const [inner, outer] = [on.getBoundingClientRect(), box.getBoundingClientRect()];
    box.scrollLeft += inner.left - outer.left - outer.width / 2 + inner.width / 2;
  }, [chosen]);
  return (
    <nav className="bx-path bx-se-path" aria-label="The steps of the season" ref={strip}>
      {shown.map(({ s, i }, n) => (
        <Fragment key={s.ref}>
          {n ? (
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
            <i>{stepLine(s, atlas)}</i>
          </button>
        </Fragment>
      ))}
    </nav>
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
                  : `${done}/${slots.length}`}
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
): string | undefined {
  const keys = new Set(board.regions.map((r) => r.key));
  const team = atlas.team(id);
  if (team && keys.has(team.region)) return team.region;
  for (const read of reads) {
    const region = read.season.region;
    if (
      region &&
      keys.has(region) &&
      read.steps.some((s) => s.events.some((t) => t.participantIds.includes(id)))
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
    for (const id of t.participantIds) add(regionOf(atlas, id, board, reads), id);
  for (const e of board.entrants ?? []) {
    const known = atlas.world.competitors.find(
      (c) => c.kind === "team" && c.name.toLowerCase() === e.name.toLowerCase(),
    );
    add(e.region, known?.id ?? e.name);
  }
  return out;
}

/** The clubs' table: Kiming's count from the games it follows, next to the official order. */
function ClubTable({ read, atlas }: { read: SeasonRead; atlas: Atlas }) {
  const rules = read.season.clubs!;
  const lines: ClubLine[] = useMemo(() => clubTable(read, atlas), [read, atlas]);
  const counted = rules.events.filter((e) => e.game && e.game !== "trackmania");
  const missing = rules.events.length - counted.length;
  return (
    <>
      <h2 className="bx-h2">
        Club Championship
        <small>
          <span className="bx-se-partial">Partial</span>
          {counted.length} of {rules.events.length}
        </small>
      </h2>
      <div className="bx-panel bx-se-clubs">
        {lines.slice(0, 16).map((line) => (
          <div key={line.key} className="bx-se-club">
            <span className="bx-se-n" title={line.final ? "Official final place" : undefined}>
              {line.final ? `#${line.final.rank}` : ""}
            </span>
            <b>{line.name}</b>
            <span className="bx-se-games">
              {line.results.map((r) => (
                <span
                  key={r.step}
                  className="bx-se-chip"
                  data-k={r.place === 1 ? "won" : undefined}
                >
                  {atlas.discipline(r.game).short} {ordinalOf(r.place)}
                </span>
              ))}
            </span>
            <span className="bx-se-pts bx-num">{line.points}</span>
          </div>
        ))}
        <div className="bx-se-club" data-k="rest">
          <span className="bx-se-n" />
          <span className="bx-se-off">
            <CircleDashed size={15} aria-hidden />
            {missing} games without results in Kiming: not counted
          </span>
        </div>
      </div>
      <a href={rules.standings} target="_blank" rel="noreferrer" className="bx-se-ev">
        <ListOrdered size={15} aria-hidden />
        Official standings
        <ChevronRight size={15} aria-hidden />
      </a>
    </>
  );
}

/** What Kiming cannot know about the season, and where its rules are. */
function Facts({ season }: { season: Season }) {
  const circuit = season.id.startsWith("chess-");
  if (!season.unknown?.length && !season.rules) return null;
  return (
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
          <ChevronRight size={15} aria-hidden />
        </a>
      ) : null}
      {season.rules ? (
        <a href={season.rules} target="_blank" rel="noreferrer" className="bx-se-fact">
          <ScrollText size={15} aria-hidden />
          <span>Rules</span>
          <ChevronRight size={15} aria-hidden />
        </a>
      ) : null}
    </div>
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

export function SeasonPage({ seasonId }: { seasonId: string }) {
  const base = useBoard();
  const book = useSeasonBook();
  const season = book ? seasonById(seasonId, book) : undefined;
  const all = useMemo(
    () => (season && book ? [season, ...feeding(season, book)] : []),
    [season, book],
  );
  const { reads, rows, atlas, loading } = useSeasons(base.atlas, all, base.now);
  const [chosen, setChosen] = useState<string>();
  const boards = useMemo(() => (season && book ? boardsOf(season, book) : []), [season, book]);
  const [boardKey, setBoardKey] = useState<string>();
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
  if (!book) return <Waiting inner at="tournament" />;
  if (!season || !read)
    return (
      <>
        <Back />
        <Problem title="This season could not be found.">The link may be wrong.</Problem>
      </>
    );
  const index = read.steps.findIndex((s) => s.rule.key === chosen);
  // A season that is over opens on its last step with results, not on one Kiming has none of.
  const lastKnown = read.steps.findLastIndex(
    (s) => !s.rule.hidden && (s.places.size > 0 || s.events.length > 0),
  );
  const over = read.steps.every((s) => s.rule.hidden || s.state === "done");
  const pick = index >= 0 ? index : over && lastKnown >= 0 ? lastKnown : read.at;
  const shown = read.steps.filter((s) => !s.rule.hidden);
  const first = shown[0];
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
  // The board to open on: the next one still to be filled, else the last.
  const open = boards.findIndex(({ board }) => {
    const step = reads.flatMap((r) => r.steps).find((s) => s.ref === board.step);
    return step && step.state !== "done";
  });
  const boardAt = Math.max(
    0,
    boards.findIndex(({ board }) => board.key === boardKey),
  );
  const shownBoard = boardKey ? boardAt : open >= 0 ? open : boards.length - 1;
  const theBoard = boards[shownBoard];
  const tint = { "--event": "var(--accent)" } as CSSProperties;
  const winner = last?.state === "done" ? last.winner : undefined;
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
                    ? `${games.length} games`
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
                            {dateRange(first.start, last.end)}
                          </>,
                        )
                      : null,
                    <>
                      <Milestone size={14} aria-hidden />
                      {shown.length} steps
                    </>,
                    winner ? (
                      <span className="bx-se-crown">
                        <Trophy size={14} aria-hidden />
                        {atlas.competitor(winner) ? plainName(atlas, winner) : winner}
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
            onChoose={(i) => setChosen(read.steps[i]?.rule.key)}
            atlas={atlas}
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
          />
        </div>
        <div>
          {season.clubs ? <ClubTable read={read} atlas={atlas} /> : null}
          {theBoard ? (
            <>
              <h2 className="bx-h2">
                {theBoard.board.title}
                <small>{filled[shownBoard]!.filter((f) => f.confirmed).length} confirmed</small>
              </h2>
              {boards.length > 1 ? (
                <div className="bx-se-pick">
                  <Segmented
                    label="Which event's slots"
                    value={theBoard.board.key}
                    onChange={setBoardKey}
                    options={boards.map(({ board }) => ({
                      value: board.key,
                      label: board.title.replace(/^Road to (the )?/, ""),
                    }))}
                  />
                </div>
              ) : null}
              <BoardView
                filled={filled[shownBoard]!}
                board={theBoard.board}
                atlas={atlas}
                home={season.region}
              />
            </>
          ) : null}
          <h2 className="bx-h2">About</h2>
          <Facts season={season} />
        </div>
      </div>
    </>
  );
}

/** Words for where a team is in a step being played: "4th · 2 ahead". */
function nowWords(step: StepRead, id: string): { place?: string; said?: string; k?: string } {
  const rank = step.table?.ranks.get(id);
  const said = standingOf(step.table?.statuses.get(id));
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
  const { reads, rows } = useSeasons(board.atlas, list, board.now);
  const read = reads[0];
  if (!season || !read) return null;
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
export function SeasonOfEvent({ t }: { t: Tournament }) {
  const book = useSeasonBook();
  const mark = t.season;
  const season = mark && book ? seasonById(mark.id, book) : undefined;
  if (!season || !mark) return null;
  // An international event is shown in the season of the league that leads to it, where the
  // viewer came from one; otherwise in its own.
  const shown = season.steps.filter((s) => !s.hidden);
  const n = shown.findIndex((s) => s.key === mark.step);
  return (
    <Link to="/season/$seasonId" params={{ seasonId: season.id }} className="bx-se-of">
      <span className="bx-se-ofdots" aria-hidden>
        {shown.map((s, i) => (
          <i key={s.key} data-on={i === n ? "" : undefined} data-past={i < n ? "" : undefined} />
        ))}
      </span>
      <span>
        <Meta facts={[fact.lead(season.name), n >= 0 ? `Step ${n + 1} of ${shown.length}` : ""]} />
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
