import type { Tournament } from "../model.ts";

const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight"];

export const count = (n: number) => COUNT[n] ?? String(n);

/** Words that name a stage of an event, not a competition of its own. */
export const STAGE_WORD =
  /\b(groups?|stage|rounds?|round.robin|swiss|qualif\w*|play.?ins?|play.?offs?|knock.?outs?|quarter\w*|semi\w*|finals?|tie.?breaks?|bracket|regular season|deciders?)\b/i;

export const GROUP_WORD = /\b(group|pool|gruppe)\b/i;

/** How late in an event a part of this name is played: a semifinal before a final. */
export function late(name: string): number {
  if (/semi/i.test(name)) return 3;
  if (/quarter/i.test(name)) return 2;
  if (/\bfinals?\b/i.test(name)) return 4;
  if (/knock.?out|play.?off|bracket|round of/i.test(name)) return 1;
  return 0;
}

/** A chess event played by teams, told by its name or by its own description. */
export const TEAM_WORD =
  /\b(teams?|equipos|[ée]quipes|mannschaft\w*|league|liga|bundesliga|meesterklasse|olympiad|nations)\b/i;

/** The tempo a part of a chess event names: a rapid and a blitz of one event are two competitions. */
const tempoOf = (name: string) => /\b(rapid|blitz|bullet|classical|chess960)\b/i.exec(name)?.[1];

export const sameTempo = (a: string, b: string) => {
  const [x, y] = [tempoOf(a)?.toLowerCase(), tempoOf(b)?.toLowerCase()];
  return !x || !y || x === y;
};

/** What a part of an event is called once the event's own name is taken off it. */
export function partName(part: Tournament): string {
  const series = part.series ?? "";
  const rest = series && part.name.startsWith(series) ? part.name.slice(series.length) : part.name;
  return rest.replace(/^[\s:|–-]+/, "").trim() || part.name;
}

/** What a run of names starts with in common, cut at a word. */
export function commonName(names: string[]): string {
  if (!names.length) return "";
  let head = names[0]!;
  for (const n of names) while (head && !n.startsWith(head)) head = head.slice(0, -1);
  return head.replace(/[\s:|–-]+\S*$/, "").trim();
}
