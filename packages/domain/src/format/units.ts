import { DAY } from "../days.ts";
import { type Atlas, winnerOf } from "../derive.ts";
import type { Match, Stage, Tournament } from "../model.ts";
import { GROUP_WORD, late, partName, sameTempo, STAGE_WORD } from "./names.ts";

export const sidesOf = (m: Match): string[] =>
  m.sides.map((s) => s.competitorId).filter((id): id is string => !!id);

export const paired = (m: Match) => m.sides.length === 2 && m.sides.every((s) => s.competitorId);

export const byTime = (a: Match, b: Match) => a.scheduledAt.localeCompare(b.scheduledAt);

/** The winner of a finished match, where the score says so. */
export function wonBy(m: Match): number | undefined {
  const w = winnerOf(m);
  return typeof w === "number" ? w : undefined;
}

export interface Unit {
  tournament: Tournament;
  stage: Stage;
  name: string;
  matches: Match[];
  /** How many matches the stage lists, on hand or not. */
  listed: number;
  field: string[];
}

export function unitOf(atlas: Atlas, tournament: Tournament, stage: Stage, alone: boolean): Unit {
  const matches = atlas.stageMatches(stage).sort(byTime);
  const field = [...new Set(matches.flatMap(sidesOf))];
  // A broadcast that is one part of an event is known by the part's name, not by "Rounds".
  const name = tournament.stages.length === 1 && !alone ? partName(tournament) : stage.name;
  return {
    tournament,
    stage,
    name,
    matches,
    listed: stage.rounds.reduce((n, r) => n + r.matchIds.length, 0),
    field,
  };
}

export const overlap = (a: Unit, b: Unit) =>
  a.stage.start <= b.stage.end && b.stage.start <= a.stage.end;

export const shared = (a: string[], b: Set<string>) => a.filter((id) => b.has(id)).length;

/** A part that only repeats what its sister parts hold ("Group Stage: Combined") is left out. */
export function withoutCopies(units: Unit[]): Unit[] {
  return units.filter((u) => {
    if (u.field.length < 4) return true;
    const sisters = units.filter(
      (o) =>
        o !== u &&
        overlap(o, u) &&
        o.field.length < u.field.length &&
        o.field.length > 0 &&
        shared(o.field, new Set(u.field)) === o.field.length,
    );
    if (sisters.length < 2) return true;
    const together = new Set(sisters.flatMap((o) => o.field));
    const games = sisters.reduce((n, o) => n + o.matches.length, 0);
    return !(together.size === u.field.length && games === u.matches.length);
  });
}

/**
 * The parts of an event sorted into competitions (`sections`), each a run of steps, each step
 * one part or several side by side.
 */
export function chain(units: Unit[]): Unit[][][] {
  // A part with no match yet is not told apart by time.
  const firstOf = (u: Unit) =>
    units.every((o) => o.matches.length) ? u.matches[0]!.scheduledAt : "";
  const inOrder = [...units].sort(
    (a, b) =>
      a.stage.start.localeCompare(b.stage.start) ||
      late(a.name) - late(b.name) ||
      // Two parts of one day: the one whose first match comes first.
      firstOf(a).localeCompare(firstOf(b)) ||
      a.stage.end.localeCompare(b.stage.end) ||
      a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
  const sections: Unit[][][] = [];
  // The stages of one tournament are one competition, whatever they are called.
  const whole = new Map<string, Unit[][]>();
  for (const u of inOrder) {
    if (u.tournament.stages.length > 1) {
      const steps = whole.get(u.tournament.id) ?? [];
      if (!whole.has(u.tournament.id)) {
        whole.set(u.tournament.id, steps);
        sections.push(steps);
      }
      const last = steps.at(-1);
      const known = new Set(last?.flatMap((o) => o.field));
      const beside =
        last?.every((o) => overlap(o, u)) &&
        (GROUP_WORD.test(u.name) || (u.field.length > 0 && shared(u.field, known) === 0)) &&
        last.every((o) => GROUP_WORD.test(o.name) === GROUP_WORD.test(u.name));
      if (last && beside) last.push(u);
      else steps.push([u]);
      continue;
    }
    // A broadcast of its own: one more group of a step, the step after one, or a new competition.
    let placed = false;
    for (const steps of sections) {
      if (steps[0]?.[0]?.tournament.stages.length !== 1) continue;
      const last = steps.at(-1)!;
      const groups =
        GROUP_WORD.test(u.name) &&
        last.every(
          (o) =>
            GROUP_WORD.test(o.name) &&
            overlap(o, u) &&
            shared(u.field, new Set(o.field)) === 0 &&
            o.tournament.id !== u.tournament.id,
        );
      if (groups) {
        last.push(u);
        placed = true;
        break;
      }
      const before = new Set(steps.flatMap((step) => step.flatMap((o) => o.field)));
      const gap = (Date.parse(u.stage.start) - Date.parse(last[0]!.stage.end)) / DAY;
      const staged = STAGE_WORD.test(u.name) || last.some((o) => STAGE_WORD.test(o.name));
      const from = u.field.length
        ? shared(u.field, before) >= 0.6 * u.field.length
        : STAGE_WORD.test(u.name);
      const after = last.every((o) => u.stage.start >= o.stage.start) && gap <= 45;
      if (staged && from && after && last.every((o) => sameTempo(o.name, u.name))) {
        steps.push([u]);
        placed = true;
        break;
      }
    }
    if (!placed) sections.push([[u]]);
  }
  return sections;
}
