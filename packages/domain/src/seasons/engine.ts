import type { Board, Lead, Slot, StepRule } from "./types.ts";

/**
 * The arithmetic of a season: where a table stands against its cut, what is mathematically
 * settled, what a place leads to, who fills which slot, and how likely each team is to make it.
 *
 * Everything here is said only as far as it is certain. A table counted in series wins cannot
 * tell who wins a tie (the leagues break ties on games won, head to head, then tiebreaker
 * matches), so a tie is always counted against the team in question: a team is "qualified" only
 * once no tie could keep it out, and "out" only once it could not even reach a tie.
 *
 * Nothing here reads or writes anything, so it can be tested on its own.
 */

/** One row of a table counted in series won. */
export interface TableLine {
  id: string;
  wins: number;
  losses: number;
}

/** A series still to be played in the same table, between two known teams. */
export interface Fixture {
  a: string;
  b: string;
  /** The match it is, where known: for how long a series it is. */
  match?: string;
}

/** Where a team stands against the cut of a table still being played. */
export type Standing =
  /** No result left to play can keep it from the places that lead on. */
  | { kind: "qualified" }
  /** It cannot reach the last place that leads on, even level with it. */
  | { kind: "out" }
  /** Inside the cut, ahead of the first team outside it by so many wins (0: level). */
  | { kind: "in"; ahead: number }
  /** Outside the cut, behind the last team inside it by so many wins (0: level). */
  | { kind: "chasing"; behind: number };

export interface Status {
  standing: Standing;
  /** How many more wins make it certain, where the team's own results can make it so. */
  needs?: number;
}

/** The last place of a step that leads anywhere: the cut its table is played for. */
export function cutOf(step: Pick<StepRule, "leads">): number {
  return Math.max(0, ...step.leads.map((lead) => lead.to));
}

/** What one place of a step leads to, if anything: the first of what it leads to. */
export function leadOf(step: Pick<StepRule, "leads">, place: number): Lead | undefined {
  return step.leads.find((lead) => place >= lead.from && place <= lead.to);
}

/** Everything one place of a step leads to: a split's champion may go to MSI and to the EWC. */
export function leadsOf(step: Pick<StepRule, "leads">, place: number): Lead[] {
  return step.leads.filter((lead) => place >= lead.from && place <= lead.to);
}

/** The series each team has left in the table. */
function left(fixtures: readonly Fixture[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const { a, b } of fixtures) {
    out.set(a, (out.get(a) ?? 0) + 1);
    out.set(b, (out.get(b) ?? 0) + 1);
  }
  return out;
}

/**
 * Where one team stands against a cut of `cut` places, from the table and the series left. The
 * bounds are the plain ones, each in the team's disfavour: every other team is assumed able to
 * win all it has left, and every tie goes against the team. What is said is therefore never
 * wrong, only at times less than could be said.
 */
export function tableStatus(
  lines: readonly TableLine[],
  fixtures: readonly Fixture[],
  cut: number,
  id: string,
): Status | undefined {
  const me = lines.find((line) => line.id === id);
  if (!me || cut <= 0) return undefined;
  const others = lines.filter((line) => line.id !== id);
  // Everyone goes on: there is nothing to play for.
  if (others.length < cut) return { standing: { kind: "qualified" } };
  const rest = left(fixtures);
  const mine = rest.get(id) ?? 0;
  const most = (line: TableLine) => line.wins + (rest.get(line.id) ?? 0);

  // Out: at least `cut` teams already have more wins than this team can reach.
  const above = others.filter((line) => line.wins > me.wins + mine).length;
  if (above >= cut) return { standing: { kind: "out" } };

  // Certain with `n` more wins: fewer than `cut` others could still reach that many. Where the
  // team wins everything it has left, the teams it plays lose those series, which is counted;
  // for any fewer, the losses could fall anywhere, and are not.
  const against = new Map<string, number>();
  for (const { a, b } of fixtures) {
    if (a === id) against.set(b, (against.get(b) ?? 0) + 1);
    if (b === id) against.set(a, (against.get(a) ?? 0) + 1);
  }
  let needs: number | undefined;
  for (let n = 0; n <= mine; n++) {
    const all = n === mine;
    const threats = others.filter(
      (line) => most(line) - (all ? (against.get(line.id) ?? 0) : 0) >= me.wins + n,
    ).length;
    if (threats < cut) {
      needs = n;
      break;
    }
  }
  if (needs === 0) return { standing: { kind: "qualified" } };

  // Otherwise where it stands now: the table in order of wins, the team after its equals.
  const order = [...others].sort((x, y) => y.wins - x.wins);
  const better = others.filter((line) => line.wins > me.wins).length;
  const level = others.filter((line) => line.wins === me.wins).length;
  // The team's place if every tie went its way; ties are not settled, so it is "level".
  if (better < cut) {
    // Inside the cut: the first team outside it, the team itself counted in.
    const outside = order[cut - 1];
    const ahead = better + level < cut ? me.wins - (outside?.wins ?? 0) : 0;
    return { standing: { kind: "in", ahead: Math.max(0, ahead) }, needs };
  }
  const last = order[cut - 1]!;
  return { standing: { kind: "chasing", behind: last.wins - me.wins }, needs };
}

/** Where every team of a table stands, by team. */
export function tableStatuses(
  lines: readonly TableLine[],
  fixtures: readonly Fixture[],
  cut: number,
): Map<string, Status> {
  const out = new Map<string, Status>();
  for (const line of lines) {
    const status = tableStatus(lines, fixtures, cut, line.id);
    if (status) out.set(line.id, status);
  }
  return out;
}

/**
 * Where every team of a table stands once it is played to its end: the first `cut` are through
 * and the rest are out. Teams level on wins across the cut were parted by tiebreaks that are not
 * counted here: whoever is seen in what comes next (`went`) is through, and without that nothing
 * is said of them.
 */
export function finalStatuses(
  rows: readonly { id: string; rank: number }[],
  cut: number,
  went: ReadonlySet<string>,
): Map<string, Status> {
  const out = new Map<string, Status>();
  if (cut <= 0) return out;
  for (const { id, rank } of rows) {
    const level = rows.filter((r) => r.rank === rank).length;
    const through = rank + level - 1 <= cut ? true : rank > cut ? false : undefined;
    const known =
      through ?? (rows.some((r) => r.rank === rank && went.has(r.id)) ? went.has(id) : undefined);
    if (known !== undefined) out.set(id, { standing: { kind: known ? "qualified" : "out" } });
  }
  return out;
}

/** A small, repeatable source of chance, so that a page and a test see the same numbers. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The chance of each team finishing within the cut: the series left are played out `runs` times,
 * each won with the chance `chance(a, b)` gives the first team, and the table is counted after
 * each run. Ties are broken by lot, since the tiebreaks the leagues use (games won, head to head)
 * are not played out here. The chances add up to the number of places within the cut.
 */
export function simulate(
  lines: readonly TableLine[],
  fixtures: readonly Fixture[],
  cut: number,
  chance: (a: string, b: string) => number,
  runs = 4000,
  seed = 1,
): Map<string, number> {
  const random = seeded(seed);
  const ids = lines.map((line) => line.id);
  const index = new Map(ids.map((id, i) => [id, i]));
  const base = lines.map((line) => line.wins);
  const odds = fixtures.map(({ a, b }) => Math.min(1, Math.max(0, chance(a, b))));
  const pairs = fixtures.map(({ a, b }) => [index.get(a), index.get(b)] as const);
  const made: number[] = ids.map(() => 0);
  const places = Math.min(cut, ids.length);
  const wins = [...base];
  const lot: number[] = ids.map(() => 0);
  const order = ids.map((_, i) => i);
  for (let run = 0; run < runs; run++) {
    for (let i = 0; i < wins.length; i++) {
      wins[i] = base[i]!;
      lot[i] = random();
    }
    pairs.forEach(([a, b], i) => {
      if (a === undefined || b === undefined) return;
      if (random() < odds[i]!) wins[a]!++;
      else wins[b]!++;
    });
    order.sort((x, y) => wins[y]! - wins[x]! || lot[y]! - lot[x]!);
    for (let i = 0; i < places; i++) made[order[i]!]!++;
  }
  return new Map(ids.map((id, i) => [id, made[i]! / runs]));
}

/** A slot as it stands: who has it, or what will fill it. */
export interface FilledSlot {
  slot: Slot;
  /** The team that has it, where that is known. */
  team?: string;
  /** The team is listed at the event itself: there is no doubt left. */
  confirmed: boolean;
  /** What fills the slot, in a few words, while it is open: "Playoffs 3rd". */
  open: string;
}

/**
 * Every slot of a board, filled as far as is known. A slot that goes to a place is the team
 * that finished there, once the place is decided; a team listed at the event confirms its slot.
 * Teams listed at the event that no decided place accounts for (a place Kiming has no results
 * for, or a slot filled some other way) take their region's open slots; where those
 * are of several stages, which of them starts where is not known, and nothing is said of it.
 */
export function fillBoard(
  board: Board,
  /** The team that finished in a place of a step, where it is decided. */
  placed: (step: string, place: number) => string | undefined,
  /** The teams listed at the event, by region. */
  listed: ReadonlyMap<string, readonly string[]>,
  /** Words for a step of another season: "Playoffs" for `lol-lck-2026/playoffs`. */
  stepName: (step: string) => string,
): FilledSlot[] {
  const taken = new Set<string>();
  const out: FilledSlot[] = board.slots.map((slot) => {
    const open =
      slot.label ??
      ("text" in slot.fill
        ? slot.fill.text
        : `${stepName(slot.fill.step)} ${ordinalOf(slot.fill.place)}`);
    const team = "step" in slot.fill ? placed(slot.fill.step, slot.fill.place) : undefined;
    if (team) taken.add(team);
    const confirmed = !!team && !!listed.get(slot.region)?.includes(team);
    return { slot, team, confirmed, open };
  });
  for (const [region, teams] of listed) {
    const free = out.filter((f) => !f.team && f.slot.region === region);
    const mixed = new Set(free.map((f) => f.slot.stage)).size > 1;
    for (const team of teams) {
      if (taken.has(team)) continue;
      const at = free.shift();
      if (!at) break;
      if (mixed) at.slot = { ...at.slot, stage: undefined };
      at.team = team;
      at.confirmed = true;
      taken.add(team);
    }
  }
  return out;
}

/** "1st", "2nd", "3rd", "11th". */
export function ordinalOf(n: number): string {
  const tens = n % 100;
  const end =
    tens > 10 && tens < 14
      ? "th"
      : n % 10 === 1
        ? "st"
        : n % 10 === 2
          ? "nd"
          : n % 10 === 3
            ? "rd"
            : "th";
  return `${n}${end}`;
}

/** "1st–2nd", or "3rd" for a band of one. */
export function bandOf(lead: Pick<Lead, "from" | "to">): string {
  return lead.from === lead.to
    ? ordinalOf(lead.from)
    : `${ordinalOf(lead.from)}–${ordinalOf(lead.to)}`;
}
