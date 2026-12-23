import type { ReactNode } from "react";
import { dateRange } from "@bearing/domain";
import type { Lead, Status, StepRead } from "@bearing/domain/seasons";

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
export function whenOf(step: StepRead): string {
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

/**
 * Where a team stands against its table's cut, in one vocabulary everywhere: Qualified, In as it
 * stands, Out as it stands, Out; and, where it can still change, what it needs.
 */
export function standingOf(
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
export function chanceWords(chance: number, status: Status | undefined): string {
  const kind = status?.standing.kind;
  const pc = Math.round(chance * 100);
  if (kind === "qualified") return "100%";
  if (kind === "out") return "0%";
  if (pc >= 100) return ">99%";
  if (pc <= 0) return "<1%";
  return `${pc}%`;
}

/** "Road to the MSI" is the slots at MSI: the panel is called for what it lists. */
export function slotsTitle(title: string): string {
  return `Slots at ${title.replace(/^Road to (the )?/, "")}`;
}
