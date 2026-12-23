import type {
  CareerEvent,
  CareerSpan,
  Competitor,
  Discipline,
  Follow,
  Mark,
  Match,
  Tenure,
  Organization,
  Ranking,
  Stint,
  Tournament,
} from "@bearing/domain";
import type { PerfMap } from "@bearing/domain/performance";
import { type Infer, v } from "convex/values";

/**
 * The canonical model of `packages/domain`, as validators. Everything written to the database
 * passes through these, so a source adapter cannot store a shape the screens do not know.
 * The assertions at the end fail to compile if the two ever drift apart.
 */

const text = v.string();
const maybeText = v.optional(v.string());
const numbers = v.array(v.number());

export const disciplineId = v.union(
  v.literal("cs2"),
  v.literal("lol"),
  v.literal("trackmania"),
  v.literal("chess"),
  v.literal("rocket-league"),
  v.literal("valorant"),
  v.literal("dota2"),
  v.literal("r6siege"),
);

const colors = v.object({ primary: text, secondary: text });

export const discipline = v.object({
  id: disciplineId,
  name: text,
  short: text,
  competitor: v.union(v.literal("team"), v.literal("player")),
  unit: v.object({ one: text, many: text }),
  palette: v.object({ accent: text, glow: text, deep: text }),
});

export const organization = v.object({
  id: text,
  name: text,
  colors,
  image: maybeText,
  imageDark: maybeText,
});

const team = v.object({
  kind: v.literal("team"),
  id: text,
  discipline: disciplineId,
  orgId: maybeText,
  name: text,
  short: text,
  region: text,
  country: maybeText,
  colors: v.optional(colors),
  founded: maybeText,
  image: maybeText,
  imageDark: maybeText,
});

const player = v.object({
  kind: v.literal("player"),
  orgId: maybeText,
  orgs: v.optional(v.array(v.object({ orgId: text, from: maybeText, to: maybeText }))),
  id: text,
  discipline: disciplineId,
  handle: text,
  name: maybeText,
  country: text,
  born: maybeText,
  role: maybeText,
  title: maybeText,
  rating: v.optional(v.object({ system: text, value: v.number() })),
  colors: v.optional(colors),
  image: maybeText,
  imageCredit: maybeText,
  photoColour: v.optional(v.object({ from: text, colour: maybeText })),
});

export const competitor = v.union(team, player);

/**
 * A chess player who is a person of note on Wikidata, as search keeps them (`finds.person`):
 * their QID, the other names they go by, how many Wikipedias write about them, their picture
 * on Commons with its credit, and their years.
 */
export const personOfNote = v.object({
  q: text,
  aka: v.array(text),
  fame: v.number(),
  image: maybeText,
  credit: maybeText,
  born: v.optional(v.number()),
  died: v.optional(v.number()),
});

export const stint = v.object({
  id: text,
  playerId: text,
  teamId: text,
  role: text,
  from: maybeText,
  fromBy: v.optional(v.union(v.literal("leaguepedia"), v.literal("valve"))),
  to: maybeText,
  note: maybeText,
});

/** Who says a player was in a team (`RosterSource` in the domain). */
export const rosterSource = v.union(
  v.literal("events"),
  v.literal("valve"),
  v.literal("leaguepedia"),
  v.literal("roster"),
);

/** One stretch of one player in one team (`Tenure` in the domain). */
export const tenure = v.object({
  id: text,
  team: text,
  player: text,
  game: disciplineId,
  role: maybeText,
  from: maybeText,
  to: maybeText,
  fromBy: v.optional(rosterSource),
  toBy: v.optional(rosterSource),
  first: maybeText,
  firstBy: v.optional(rosterSource),
  firstEdge: v.optional(v.boolean()),
  last: maybeText,
  lastBy: v.optional(rosterSource),
  sources: v.array(rosterSource),
  note: maybeText,
  next: maybeText,
  minor: v.optional(v.boolean()),
});

/** Someone in a team now, as Leaguepedia has them (`SquadMember` in the domain). */
export const squadMember = v.object({
  name: text,
  page: text,
  player: maybeText,
  role: maybeText,
  staff: v.optional(v.boolean()),
  standing: maybeText,
  since: maybeText,
  contract: maybeText,
  contractText: maybeText,
  extended: maybeText,
  returning: v.optional(v.boolean()),
});

/** One announced change to a team (`SquadMove` in the domain). */
export const squadMove = v.object({
  id: text,
  date: text,
  kind: v.union(
    v.literal("join"),
    v.literal("leave"),
    v.literal("retire"),
    v.literal("extend"),
    v.literal("role"),
    v.literal("to_sub"),
    v.literal("to_starting"),
    v.literal("inactive"),
    v.literal("active"),
    v.literal("loan_out"),
    v.literal("loan_in"),
    v.literal("loan_end"),
    v.literal("set_to_leave"),
    v.literal("opportunities"),
  ),
  name: text,
  page: text,
  player: maybeText,
  role: maybeText,
  was: maybeText,
  staff: v.optional(v.boolean()),
  standing: maybeText,
  registered: v.optional(v.boolean()),
  expired: v.optional(v.boolean()),
  next: maybeText,
  retired: v.optional(v.boolean()),
  free: v.optional(v.boolean()),
  returning: v.optional(v.boolean()),
  source: v.optional(v.object({ url: text, title: maybeText })),
});

/** A team's roster now and its latest announced changes (`Squad` in the domain). */
export const squad = v.object({
  team: text,
  page: text,
  members: v.array(squadMember),
  moves: v.array(squadMove),
});

/** One stretch of a player's career as a source dates it (`CareerSpan` in the domain). */
export const careerSpan = v.object({
  team: maybeText,
  teamName: text,
  names: v.optional(v.array(text)),
  role: maybeText,
  staff: v.optional(v.boolean()),
  from: maybeText,
  to: maybeText,
  current: v.optional(v.boolean()),
  status: maybeText,
  next: maybeText,
});

/** One event of a player's career (`CareerEvent` in the domain). */
export const careerEvent = v.object({
  key: text,
  page: text,
  name: text,
  year: text,
  level: maybeText,
  international: v.optional(v.boolean()),
  event: maybeText,
  team: maybeText,
  teamName: text,
  role: maybeText,
  first: maybeText,
  last: maybeText,
  games: v.optional(v.number()),
  wins: v.optional(v.number()),
  kills: v.optional(v.number()),
  deaths: v.optional(v.number()),
  assists: v.optional(v.number()),
  teamKills: v.optional(v.number()),
  cs: v.optional(v.number()),
  gold: v.optional(v.number()),
  damage: v.optional(v.number()),
  damageGames: v.optional(v.number()),
  sourceRating: v.optional(v.number()),
  rating: v.optional(v.number()),
  place: maybeText,
  rank: v.optional(v.number()),
  src: v.union(v.literal("leaguepedia"), v.literal("kiming")),
});

/**
 * What one source says of one team's players: the line-up it played an event or matches with
 * (`played`), or its stretches as the source dates them (`dated`). A player is named by id, or
 * by `@` and the name the source writes where the source has no ids (Valve, Leaguepedia).
 */
export const lineupFields = {
  team: text,
  game: disciplineId,
  src: v.union(v.literal("events"), v.literal("valve"), v.literal("leaguepedia")),
  played: v.optional(
    v.array(
      v.object({
        from: text,
        to: text,
        who: v.array(text),
        roles: v.optional(v.array(text)),
      }),
    ),
  ),
  dated: v.optional(
    v.array(
      v.object({
        who: text,
        /** Leaguepedia: the player's page on the wiki ("Bin (Chen Ze-Bin)"), for their career. */
        page: maybeText,
        from: maybeText,
        to: maybeText,
        open: v.optional(v.boolean()),
        role: maybeText,
        note: maybeText,
        next: maybeText,
      }),
    ),
  ),
  /** An event of tier C or D. */
  minor: v.optional(v.boolean()),
};
export const lineup = v.object({ key: text, ...lineupFields });

const provenance = v.object({ source: text, checkedAt: text, note: maybeText });

const stage = v.object({
  id: text,
  name: text,
  format: v.union(
    v.literal("swiss"),
    v.literal("single-elim"),
    v.literal("double-elim"),
    v.literal("round-robin"),
    v.literal("cup"),
    v.literal("rounds"),
  ),
  start: text,
  end: text,
  explainer: text,
  rounds: v.array(v.object({ id: text, name: text, short: text, matchIds: v.array(text) })),
  rules: v.optional(
    v.object({
      winsToAdvance: v.optional(v.number()),
      lossesToExit: v.optional(v.number()),
      advancePerMatch: v.optional(v.number()),
      race: v.optional(v.union(v.literal("time-attack"), v.literal("knockout"))),
    }),
  ),
});

/** One event as an organiser's page lists it (`HostedEvent` in `organizers.ts`). */
export const hostedEvent = v.object({
  id: text,
  name: text,
  discipline: disciplineId,
  series: maybeText,
  tier: v.union(v.literal("S"), v.literal("A"), v.literal("B"), v.literal("C"), v.literal("D")),
  start: text,
  end: text,
  country: maybeText,
  city: maybeText,
  prize: v.optional(v.object({ amount: v.number(), currency: text })),
  image: maybeText,
  winners: v.optional(v.array(text)),
  field: v.number(),
});

export const tournament = v.object({
  image: maybeText,
  timeControl: v.optional(
    v.object({
      text: maybeText,
      speed: v.optional(v.union(v.literal("standard"), v.literal("rapid"), v.literal("blitz"))),
      clock: maybeText,
    }),
  ),
  id: text,
  discipline: disciplineId,
  name: text,
  short: text,
  series: maybeText,
  tier: v.union(v.literal("S"), v.literal("A"), v.literal("B"), v.literal("C"), v.literal("D")),
  organizer: text,
  hosts: v.optional(v.array(text)),
  location: v.union(v.null(), v.object({ city: text, country: text, venue: maybeText })),
  start: text,
  end: text,
  prize: v.optional(v.object({ amount: v.number(), currency: text })),
  colors: v.optional(colors),
  participantIds: v.array(text),
  stages: v.array(stage),
  provenance,
  placements: v.optional(
    v.array(
      v.object({
        place: text,
        rank: v.number(),
        prize: v.optional(v.number()),
        competitorIds: v.array(text),
        leadsTo: maybeText,
        // Only on a viewer's own screen (`@bearing/domain` veil.ts); never stored.
        withheld: v.optional(v.number()),
      }),
    ),
  ),
  blurb: maybeText,
  standings: v.optional(
    v.array(
      v.object({
        competitorId: text,
        rank: v.optional(v.number()),
        score: v.number(),
        played: v.number(),
        team: maybeText,
        ratingChange: v.optional(v.number()),
        performance: v.optional(v.number()),
      }),
    ),
  ),
  teams: v.optional(
    v.array(
      v.object({
        name: text,
        rank: v.number(),
        matchPoints: v.number(),
        gamePoints: v.number(),
        matches: v.array(
          v.object({
            roundId: text,
            opponent: text,
            matchPoints: v.number(),
            gamePoints: v.number(),
          }),
        ),
        playerIds: v.array(text),
      }),
    ),
  ),
  links: v.optional(v.object({ website: maybeText, standings: maybeText, regulations: maybeText })),
  season: v.optional(
    v.object({
      id: text,
      step: text,
      stages: v.optional(v.array(v.object({ stage: text, step: text }))),
    }),
  ),
});

const status = v.union(v.literal("scheduled"), v.literal("live"), v.literal("finished"));

const champion = v.object({ name: text, key: maybeText });

/** Where a broadcast or a recording is shown (`Platform` in the domain model). */
export const platform = v.union(
  v.literal("twitch"),
  v.literal("youtube"),
  v.literal("kick"),
  v.literal("soop"),
  v.literal("huya"),
  v.literal("douyu"),
  v.literal("bilibili"),
  v.literal("lichess"),
  v.literal("other"),
);

/** A recording of one game (`Recording`). */
export const recording = v.object({
  url: text,
  platform,
  startSeconds: v.optional(v.number()),
  id: maybeText,
  language: maybeText,
});

/** One broadcast of a match (`Broadcast`). */
export const broadcast = v.object({
  url: text,
  label: text,
  platform,
  language: maybeText,
  official: v.optional(v.boolean()),
  main: v.optional(v.boolean()),
  replay: v.optional(v.boolean()),
});

export const game = v.object({
  label: text,
  status,
  scores: v.optional(numbers),
  points: v.optional(numbers),
  ref: maybeText,
  winner: v.optional(v.union(v.number(), v.literal("draw"))),
  pickedBy: v.optional(v.number()),
  firstSide: v.optional(v.number()),
  detail: maybeText,
  rounds: v.optional(
    v.array(
      v.object({
        winner: v.number(),
        how: v.union(
          v.literal("elimination"),
          v.literal("bomb"),
          v.literal("defuse"),
          v.literal("time"),
        ),
        ct: v.number(),
      }),
    ),
  ),
  lines: v.optional(
    v.array(
      v.object({
        playerId: text,
        side: v.number(),
        kills: v.number(),
        deaths: v.number(),
        assists: v.number(),
        adr: v.optional(v.number()),
        rating: v.optional(v.number()),
        role: maybeText,
        gold: v.optional(v.number()),
        handle: maybeText,
        champion: maybeText,
        cs: v.optional(v.number()),
        damage: v.optional(v.number()),
        goals: v.optional(v.number()),
        saves: v.optional(v.number()),
        shots: v.optional(v.number()),
        score: v.optional(v.number()),
        boost: v.optional(v.number()),
      }),
    ),
  ),
  lead: v.optional(v.array(v.number())),
  draft: v.optional(
    v.object({
      patch: maybeText,
      picks: v.array(v.array(champion)),
      bans: v.array(v.array(champion)),
    }),
  ),
  // LoL: the version of the game it was played on, from Leaguepedia (RATINGS.md §11.8).
  patch: maybeText,
  objectives: v.optional(
    v.object({ towers: numbers, dragons: numbers, barons: numbers, gold: numbers }),
  ),
  chess: v.optional(
    v.object({
      fen: text,
      move: v.number(),
      clocks: v.optional(v.array(text)),
      eval: v.optional(v.number()),
      lastMove: maybeText,
    }),
  ),
  moves: v.optional(v.array(text)),
  evals: v.optional(v.array(v.number())),
  clocks: v.optional(v.array(v.number())),
  cup: v.optional(
    v.object({
      limit: v.number(),
      round: v.number(),
      finalists: numbers,
      rounds: v.optional(v.array(numbers)),
    }),
  ),
  times: v.optional(numbers),
  startedAt: maybeText,
  clock: v.optional(v.number()),
  events: v.optional(
    v.array(
      v.object({
        at: v.number(),
        side: v.number(),
        kind: v.union(
          v.literal("goal"),
          v.literal("tower"),
          v.literal("dragon"),
          v.literal("baron"),
        ),
      }),
    ),
  ),
  vods: v.optional(v.array(recording)),
});

export const match = v.object({
  id: text,
  tournamentId: text,
  stageId: text,
  roundId: text,
  scheduledAt: text,
  bestOf: v.number(),
  status,
  sides: v.array(
    v.object({
      competitorId: v.union(text, v.null()),
      placeholder: maybeText,
      // Only on a viewer's own screen (`@bearing/domain` veil.ts); never stored.
      maybe: v.optional(v.array(text)),
    }),
  ),
  games: v.array(game),
  veto: v.optional(
    v.array(
      v.object({
        action: v.union(v.literal("ban"), v.literal("pick"), v.literal("decider")),
        side: v.optional(v.number()),
        label: text,
      }),
    ),
  ),
  stream: v.optional(v.object({ label: text, url: text })),
  streams: v.optional(v.array(broadcast)),
  next: v.optional(v.object({ winner: maybeText, loser: maybeText })),
  ranking: v.optional(numbers),
  also: v.optional(v.array(text)),
  // Only on a viewer's own screen (`@bearing/domain` veil.ts); never stored.
  veiled: v.optional(v.boolean()),
  replay: v.optional(v.array(recording)),
  firstSide: v.optional(v.number()),
  // On a viewer's screen (`lapse` in the domain's freshness.ts), and stored for a chess game
  // its round ended without a result for (`sources/lichess.ts`).
  lapsed: v.optional(v.boolean()),
  // Stored: the teams the two players sat for, in a chess competition between teams.
  teams: v.optional(v.array(text)),
  // Stored: the organiser took the game out of the event before it was over (`lichess.store`).
  withdrawn: v.optional(v.boolean()),
});

export const ranking = v.object({
  discipline: disciplineId,
  title: text,
  entries: v.array(
    v.object({
      competitorId: text,
      points: v.number(),
      change: v.number(),
      rank: v.optional(v.number()),
      name: maybeText,
    }),
  ),
});

/** A player of FIDE's top lists (`fide.ts`), by Kiming's id (`fide-<number>`). */
export const fidePlayer = v.object({
  id: text,
  name: text,
  title: maybeText,
  /** The country of their federation, as players' countries are kept ("NO", "US"). */
  country: maybeText,
  /** Their picture: Kiming's own where it has one, else Lichess's or Commons's. */
  image: maybeText,
});

/** A place in one of FIDE's top lists: the player (`fidePlayer`), the place and the rating. */
export const fidePlace = v.object({ id: text, rank: v.number(), rating: v.number() });

/** A player found strong enough during a refresh of FIDE's top lists, before it is done. */
export const fideFound = v.object({
  id: v.number(),
  name: text,
  title: maybeText,
  country: maybeText,
  /** FIDE counts them inactive in every time control they are rated in. */
  inactive: v.optional(v.boolean()),
  image: maybeText,
  standard: v.optional(v.number()),
  rapid: v.optional(v.number()),
  blitz: v.optional(v.number()),
  /**
   * RATINGS-V2.md §8.7: their last game in each time control in Kiming's record of games, and
   * the month the record reaches to. Absent where the record could not be read.
   */
  played: v.optional(
    v.object({
      through: v.string(),
      standard: v.optional(v.string()),
      rapid: v.optional(v.string()),
      blitz: v.optional(v.string()),
    }),
  ),
});

/** One player's Kiming live rating in one time control (`LiveList` in the domain). */
export const liveList = v.object({
  base: v.number(),
  delta: v.number(),
  games: v.number(),
  last: v.optional(v.number()),
  listed: v.optional(v.number()),
});

/** One player's Kiming live ratings, a list per control (`LiveState` in the domain). */
export const liveState = v.object({
  standard: v.optional(liveList),
  rapid: v.optional(liveList),
  blitz: v.optional(liveList),
});

/** A place in one of Kiming's live tables (`LivePlace` in the domain). */
export const livePlace = v.object({
  id: text,
  rank: v.number(),
  rating: v.number(),
  fide: v.optional(v.number()),
  games: v.optional(v.number()),
  change: v.optional(v.number()),
});

export const follow = v.object({
  kind: v.union(
    v.literal("team"),
    v.literal("player"),
    v.literal("tournament"),
    v.literal("discipline"),
    v.literal("organization"),
  ),
  id: text,
  /** A whole game only: its events of tiers C and D too (`takesIn` in the domain). */
  minor: v.optional(v.boolean()),
});

/** What is said of an event beside its matches (`EventFacts`): its names, its days, its rounds. */
export const eventFacts = v.object({
  id: v.string(),
  name: v.string(),
  short: v.string(),
  discipline: disciplineId,
  start: v.string(),
  end: v.string(),
  stages: v.array(
    v.object({
      id: v.string(),
      name: v.string(),
      rounds: v.array(v.object({ id: v.string(), name: v.string() })),
    }),
  ),
});

/**
 * What an account's calendar holds and how it looks (`calendars.ts`): the matches of the teams
 * and players it follows (and its organisations' teams), of the events it follows, of the games
 * it follows (their big events, or every match), with or without the results of matches that
 * are over, and a reminder so many minutes before each match (0 for none).
 */
export const calendarOptions = v.object({
  competitors: v.boolean(),
  events: v.boolean(),
  games: v.union(v.literal("off"), v.literal("big"), v.literal("all")),
  results: v.boolean(),
  reminder: v.union(v.literal(0), v.literal(15), v.literal(60)),
});

/** A result kept to watch later: one match, or a team, a player or an event from a moment on. */
export const mark = v.object({
  kind: v.union(
    v.literal("match"),
    v.literal("team"),
    v.literal("player"),
    v.literal("tournament"),
  ),
  id: text,
  since: text,
  open: v.optional(v.array(text)),
  watched: v.optional(v.boolean()),
});

/** Which alerts a follow sends: before a match begins, as it begins, and once it is over. */
export const alertSwitches = v.object({
  soon: v.boolean(),
  live: v.boolean(),
  result: v.boolean(),
  /** A player joining or leaving a team: sent by the daily roster job, never per minute. */
  moves: v.optional(v.boolean()),
});

/** One player's line on one map, as the performance statistics keep it (`performance.ts`). */
export const perfLine = v.object({
  who: text,
  handle: maybeText,
  side: v.union(v.literal(0), v.literal(1)),
  role: v.number(),
  k: v.number(),
  d: v.number(),
  a: v.number(),
  gold: v.number(),
  cs: v.number(),
  dmg: v.number(),
  g10: v.optional(v.number()),
  x10: v.optional(v.number()),
  lh10: v.optional(v.number()),
});

export const perfGame = v.union(v.literal("lol"), v.literal("dota2"));
export const perfLevel = v.union(v.literal(1), v.literal(2));

/** One map of League or Dota 2 with its ten lines (`PerfMap` in the domain). */
export const perfMap = v.object({
  key: text,
  game: perfGame,
  at: v.number(),
  level: perfLevel,
  minutes: v.number(),
  lines: v.array(perfLine),
});

export const measureKey = v.union(
  v.literal("kp"),
  v.literal("goldShare"),
  v.literal("dmgShare"),
  v.literal("deaths10"),
  v.literal("goldDiff"),
  v.literal("csDiff"),
  v.literal("gold10Diff"),
  v.literal("xp10Diff"),
  v.literal("lh10Diff"),
);

/** A player's performance over the last 12 months, without the window's days (`performance`). */
export const performanceRow = v.object({
  who: text,
  game: perfGame,
  role: v.number(),
  level: perfLevel,
  maps: v.number(),
  total: v.number(),
  pool: v.number(),
  measures: v.array(
    v.object({
      key: measureKey,
      value: v.number(),
      maps: v.number(),
      pct: v.number(),
      low: v.number(),
      high: v.number(),
    }),
  ),
});

/** Compiles only when the validator and the domain type describe the same thing. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const sameAsDomain: [
  Same<Infer<typeof discipline>, Discipline>,
  Same<Infer<typeof organization>, Organization>,
  Same<Infer<typeof competitor>, Competitor>,
  Same<Infer<typeof stint>, Stint>,
  Same<Infer<typeof tournament>, Tournament>,
  Same<Infer<typeof match>, Match>,
  Same<Infer<typeof ranking>, Ranking>,
  Same<Infer<typeof follow>, Follow>,
  Same<Infer<typeof mark>, Mark>,
  Same<Infer<typeof tenure>, Tenure>,
] = [true, true, true, true, true, true, true, true, true, true];

/** The same, for a map of the performance statistics. */
export const perfSameAsDomain: [Same<Infer<typeof perfMap>, PerfMap>] = [true];

/** The same, for a player's career. */
export const careerSameAsDomain: [
  Same<Infer<typeof careerSpan>, CareerSpan>,
  Same<Infer<typeof careerEvent>, CareerEvent>,
] = [true, true];
