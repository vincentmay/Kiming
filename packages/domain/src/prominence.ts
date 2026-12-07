import type { Atlas } from "./derive.ts";
import type { Match, Tournament } from "./model.ts";

/**
 * How much an event matters, as one number: the higher, the further up a list it goes. The
 * letter tier alone leaves too many ties (every chess event Lichess rates highest is "S", a
 * two-player show match as much as the World Championship), and a tie broken by the date put a
 * small event above the title match. So the tier is the ground, and on it:
 *
 * - the game's flagships by name (the title match, the Candidates, a Major, Worlds) go up;
 * - qualifiers and show matches go down;
 * - in chess, the strength of the field: the mean rating of its best four players;
 * - a prize pool, where the source gives one.
 *
 * A step of the tier is worth 200; the rest moves an event within its tier and, for the very
 * top and the very bottom of a tier, across it.
 */
const BASE: Record<Tournament["tier"], number> = { S: 1000, A: 800, B: 600, C: 400, D: 200 };

/**
 * Where an event counts among the top of its game: what an S event scores by its tier alone. A show
 * or a qualifier falls below it, and so does an S chess event with a weak field; an A event with a
 * flagship name, a strong field or a large prize can climb to it.
 */
export const TOP = 1000;

/** Parts of a name that say the event is not the open, senior one the title is about. */
const NOT_THE_TITLE =
  /\b(juniors?|youth|cadets?|girls|boys|u-?\d{1,2}|under[- ]?\d{1,2}|seniors?|veterans?|amateurs?|women'?s?|female|ladies|rapid|blitz|bullet|teams?|corporate|students?|universit(y|ies)|schools?|disabled|blind|deaf|correspondence|online|total chess|tour|pilot|qualifiers?)\b/i;

/** Chess: the events at the top of the game, by name, and what each adds. */
const CHESS_FLAGSHIPS: [RegExp, number][] = [
  [/\bcandidates\b/i, 300],
  [/\bolympiad\b/i, 250],
  [/\bfide world cup\b/i, 250],
  [/\bgrand swiss\b/i, 200],
  [/\bworld (rapid|blitz)\b/i, 200],
  [/\btata steel\b|\bnorway chess\b|\bsinquefield\b|\bsuperbet\b|\bgrand chess tour\b/i, 150],
  [/\bfreestyle\b|\besports world cup\b|\bchampions chess tour\b/i, 100],
];

/** Team games: the events at the top of each, by name, and what each adds. */
const TEAM_FLAGSHIPS: [RegExp, number][] = [
  [/\b(the international|worlds|world championship|world finals?|valorant champions)\b/i, 400],
  [/\bmajor\b/i, 350],
  [
    /\b(msi|mid-season invitational|first stand|esports world cup|riyadh masters|iem (katowice|cologne)|valorant masters|six invitational)\b/i,
    200,
  ],
];

const QUALIFIER =
  /\b(qualifiers?|qualification|qualifying|rmr|play-?ins?|road to|last chance|promotion|relegation)\b|\[q\]/i;

const SHOW =
  /\b(show ?matche?s?|exhibition|all[- ]?stars?|charity|simul(taneous)?|ladder legends|league of its own|bullet brawl)\b|\S\s+vs\.?\s+\S/i;

/** The title match of chess: "FIDE World Chess Championship 2026", not its junior or women's events. */
function isTitleMatch(t: Tournament): boolean {
  const whole = `${t.series ?? ""} ${t.name}`;
  return /\bworld (chess )?championship\b/i.test(whole) && !NOT_THE_TITLE.test(whole);
}

function byName(t: Tournament): number {
  const whole = `${t.series ?? ""} ${t.name}`;
  let add = 0;
  if (t.discipline === "chess") {
    if (isTitleMatch(t)) return 400;
    for (const [re, n] of CHESS_FLAGSHIPS) if (re.test(whole)) add = Math.max(add, n);
  } else {
    for (const [re, n] of TEAM_FLAGSHIPS) if (re.test(whole)) add = Math.max(add, n);
  }
  // A qualifier for a flagship is still a qualifier: "Major Closed Qualifier".
  if (QUALIFIER.test(whole)) return -250;
  if (SHOW.test(whole)) return -400;
  return add;
}

/** Chess: the mean rating of the field's best four, from 2600 up or down, at most 200 either way. */
function field(atlas: Atlas, t: Tournament): number {
  if (t.discipline !== "chess") return 0;
  const ratings: number[] = [];
  for (const id of t.participantIds) {
    const c = atlas.competitor(id);
    const r = c?.kind === "player" ? c.rating?.value : undefined;
    if (typeof r === "number" && r > 0) ratings.push(r);
  }
  if (ratings.length < 2) return 0;
  const best = ratings.sort((a, b) => b - a).slice(0, 4);
  const mean = best.reduce((a, b) => a + b, 0) / best.length;
  return Math.max(-200, Math.min(200, mean - 2600));
}

/** Roughly what one unit of a currency is worth in US dollars: enough to weigh a prize pool. */
const IN_USD: Record<string, number> = {
  USD: 1,
  EUR: 1.1,
  GBP: 1.3,
  CHF: 1.1,
  CAD: 0.73,
  AUD: 0.65,
  SGD: 0.75,
  CNY: 0.14,
  JPY: 0.0067,
  KRW: 0.00072,
  INR: 0.012,
  BRL: 0.18,
  RUB: 0.011,
  PLN: 0.25,
  SEK: 0.095,
  NOK: 0.09,
  DKK: 0.15,
  TRY: 0.03,
  UAH: 0.024,
};

/**
 * A prize pool of $50,000 adds nothing; ten times that adds 60, a hundred times 120. A pool in a
 * currency not known here adds nothing rather than counting as dollars.
 */
function prize(t: Tournament): number {
  const rate = t.prize ? IN_USD[t.prize.currency.toUpperCase()] : undefined;
  const amount = t.prize && rate ? t.prize.amount * rate : 0;
  if (amount <= 50_000) return 0;
  return Math.min(180, 60 * Math.log10(amount / 50_000));
}

const kept = new WeakMap<object, Map<string, number>>();

/** How much an event matters (see the top of this file). Worked out once per world and event. */
export function prominence(atlas: Atlas, t: Tournament): number {
  let known = kept.get(atlas.world);
  if (!known) kept.set(atlas.world, (known = new Map()));
  const had = known.get(t.id);
  if (had !== undefined) return had;
  const n = BASE[t.tier] + byName(t) + field(atlas, t) + prize(t);
  known.set(t.id, n);
  return n;
}

/** Whether an event stands at the very top of its game: worth leading a page with. */
export function isTopEvent(atlas: Atlas, t: Tournament): boolean {
  return prominence(atlas, t) >= TOP;
}

/**
 * How far into its event a match is, by the names of its stage and round: a final adds the
 * most. A stage of many rounds says nothing by its name ("Rounds"), and adds nothing.
 */
function lateness(atlas: Atlas, m: Match): number {
  const stage = atlas.stageOf(m);
  const round = stage.rounds.find((r) => r.id === m.roundId);
  const words = `${stage.name} ${round?.name ?? ""}`;
  if (/\bgrand[- ]?finals?\b/i.test(words)) return 160;
  if (/\b(semi-?finals?|semis)\b/i.test(words)) return 90;
  if (/\bquarter-?finals?\b/i.test(words)) return 50;
  if (/\bfinals?\b/i.test(words)) return 140;
  if (/\b(playoffs?|knockouts?|bracket|elimination)\b/i.test(words)) return 30;
  return 0;
}

/** How much a match matters: its event's weight, and more the later in the event it is. */
export function matchProminence(atlas: Atlas, m: Match): number {
  return prominence(atlas, atlas.tournamentOf(m)) + lateness(atlas, m);
}
