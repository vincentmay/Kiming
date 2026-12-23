import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, Globe } from "lucide-react";
import { Fragment, type ReactNode, useMemo } from "react";
import {
  cutOf,
  earned,
  leadsOf,
  ordinalOf,
  type SeasonRead,
  type StepRead,
} from "@bearing/domain/seasons";
import { seasonOfTeam, type SeasonRow, useSeasonBook, useSeasons } from "~/data/seasons";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import type { Board } from "~/view/board";
import { leadWords, standingOf, whenOf } from "./words";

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
