import { ArrowUpRight, Check, ChevronDown, CircleDashed } from "lucide-react";
import { useMemo } from "react";
import { type Atlas, money } from "@bearing/domain";
import {
  clubKey,
  type ClubLine,
  clubTable,
  type FilledSlot,
  ordinalOf,
  type SeasonRead,
  type Board as SlotBoard,
} from "@bearing/domain/seasons";
import type { SeasonRow } from "~/data/seasons";
import { Go } from "~/parts/go";
import { Who } from "~/parts/seasons/who";
import { useFold } from "~/ui/kept";
import { orgById, orgIdOfName } from "~/view/orgs";

/** A region's share of a board: its slots, filled with a tick or open with what fills them. */
export function BoardView({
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
export function listedOf(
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
export function ClubTable({
  read,
  atlas,
  kept,
}: {
  read: SeasonRead;
  atlas: Atlas;
  kept: boolean;
}) {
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
