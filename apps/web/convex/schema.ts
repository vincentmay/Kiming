import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  alertSwitches,
  calendarOptions,
  careerEvent,
  careerSpan,
  competitor,
  discipline,
  disciplineId,
  eventFacts,
  fideFound,
  fidePlace,
  fidePlayer,
  follow,
  game,
  hostedEvent,
  lineupFields,
  livePlace,
  liveState,
  mark,
  match,
  organization,
  perfMap,
  performanceRow,
  personOfNote,
  ranking,
  squadMember,
  squadMove,
  stint,
  tenure,
  tournament,
} from "./lib/validators";

/**
 * Bearing's own store. The screens only ever read this; sources are mapped into it.
 *
 * An entity is kept whole in `doc`, validated against the canonical model, with the few fields
 * that queries select by copied next to it.
 */
export default defineSchema({
  /** One row: where the data comes from. It changes only when the store is reloaded. */
  source: defineTable({
    kind: v.union(v.literal("sample"), v.literal("live")),
    /** When the store was last loaded. The sample's pinned instant moves forward from here. */
    loadedAt: v.number(),
    /** Raised on every reload, so that whatever was running for the old data stops itself. */
    generation: v.number(),
    /** True while a reload is under way; the world reads as empty until it is done. */
    loading: v.boolean(),
  }),
  /**
   * One row: whether anyone is looking. It changes often, so it is kept apart from everything
   * the screens read.
   */
  watch: defineTable({
    /** The sample is played forward until this moment, then rests until someone looks again. */
    until: v.number(),
    running: v.boolean(),
  }),
  /**
   * One row: when a person last had Kiming open (`viewers.ts`). The live sources are asked every
   * half minute only while someone has looked lately; otherwise every few minutes.
   */
  viewers: defineTable({ at: v.number() }),
  disciplines: defineTable({ doc: discipline }),
  organizations: defineTable({ doc: organization }),
  rankings: defineTable({ doc: ranking }),
  // The indexes on what is inside `doc`: a player's team, an organisation's teams and a game's
  // events are found for the calendars (`calendars.ts`) without reading the whole table; teams
  // and their players, few and always read, apart from chess players, of whom there are
  // thousands and who are read only through the events they play in.
  // A team's players, by team, are asked for by the alerts (`alerts.ts`): whoever follows a
  // player hears when the player's team plays.
  stints: defineTable({ key: v.string(), doc: stint })
    .index("by_key", ["key"])
    .index("by_doc_playerId", ["doc.playerId"])
    .index("by_doc_teamId", ["doc.teamId"]),
  competitors: defineTable({ key: v.string(), doc: competitor })
    .index("by_key", ["key"])
    .index("by_doc_orgId", ["doc.orgId"])
    .index("by_doc_discipline", ["doc.discipline"])
    .index("by_photo", ["doc.kind", "doc.photoColour.from", "doc.image"])
    // Teams and players no screen has at hand are found by name (`world.search`).
    .searchIndex("search_doc_name", { searchField: "doc.name" })
    .searchIndex("search_doc_handle", { searchField: "doc.handle" }),
  /**
   * The words each team and player is found by, folded and split (`searchTerms` in the domain
   * package), by the competitor's key: the search index cannot fold accents, split a handle or
   * find the middle of a word itself. Kept apart from `competitors`, which the screens read
   * whole, so that the words cost nothing there. Written with the competitor; rows older than
   * the table are given theirs by `world.fillTerms`.
   *
   * A chess player of the archive who is in no event Kiming has (`history.loadPlayers`) is a
   * row here alone, with the little the search shows of them in `chess`: their games are files
   * on R2 (docs/research/HISTORY-SPIKE.md), not rows.
   */
  finds: defineTable({
    key: v.string(),
    terms: v.string(),
    chess: v.optional(
      v.object({
        name: v.string(),
        handle: v.string(),
        title: v.optional(v.string()),
        country: v.optional(v.string()),
        games: v.number(),
      }),
    ),
    /**
     * A chess player who is a person of note on Wikidata (`history:loadPlayers`): the other
     * names they go by, which are words of `terms` too, how well known they are (Wikipedias
     * with an article on them), and their picture on Commons with its credit. Absent for
     * everyone else.
     */
    person: v.optional(personOfNote),
    /** A person of note's every name, word by word, for their own index (`namedTerms`). */
    named: v.optional(v.string()),
  })
    .index("by_key", ["key"])
    .searchIndex("search_terms", { searchField: "terms" })
    .searchIndex("search_named", { searchField: "named" }),
  tournaments: defineTable({
    key: v.string(),
    /**
     * The event's last day, copied out of `doc` so that screens can ask for the events of the
     * last few weeks. Nothing is removed once it is over: older events are read one at a time,
     * by the page that shows them.
     */
    end: v.optional(v.string()),
    /**
     * True for an event of tier C or D. The store holds them and the pages that show them read
     * them; the screens that read the last few weeks at once leave them out. Absent otherwise.
     */
    minor: v.optional(v.boolean()),
    doc: tournament,
  })
    .index("by_key", ["key"])
    .index("by_minor_and_end", ["minor", "end"])
    // One game's events, all of them or those of the last few weeks, for the jobs.
    .index("by_doc_discipline_and_end", ["doc.discipline", "end"])
    .searchIndex("search_doc_name", { searchField: "doc.name" }),
  matches: defineTable({
    key: v.string(),
    /** Live matches change every few seconds; the rest hardly ever. They are read apart. */
    live: v.boolean(),
    /** When it is scheduled, in milliseconds, so that a screen can ask for a window of time. */
    at: v.number(),
    /** True for a match of an event of tier C or D, as on its event's row. Absent otherwise. */
    minor: v.optional(v.boolean()),
    doc: match,
  })
    .index("by_minor_and_live_and_at", ["minor", "live", "at"])
    // Every game two players or two sides played against each other, by the sides as stored,
    // in either order (`meetings.between`), and the game that took the place of one an
    // organiser set up anew (`lichess.store`). The whole array is the key, not its elements.
    .index("by_doc_sides_and_at", ["doc.sides", "at"])
    .index("by_key", ["key"]),
  /**
   * The matches of the weeks around now, in short: who plays whom, when, where, and how it
   * stands, never what happened in a game. For whatever looks through many matches at once (the
   * job of every minute, the alerts, the calendars, the jobs that fill details in), at a tenth
   * of what the matches themselves would cost to read. Kept in step by `changes.ts`; a match
   * long over has no row (`fixtures.ts`).
   */
  fixtures: defineTable({
    key: v.string(),
    /** When it is scheduled, in milliseconds, as on the match's row. */
    at: v.number(),
    /** True for a match of an event of tier C or D, as on the match's row. Absent otherwise. */
    minor: v.optional(v.boolean()),
    /** True for a game its organiser took out of the event: "scheduled" for good. */
    withdrawn: v.optional(v.boolean()),
    ...match.pick("tournamentId", "stageId", "roundId", "scheduledAt", "bestOf", "sides", "status")
      .fields,
    /** The series score by side, once it is over. */
    score: v.optional(v.array(v.number())),
  })
    .index("by_key", ["key"])
    .index("by_at", ["at"])
    // What one source has under way, told by the start of its ids (`ingest.tick`); the lower
    // tiers apart, whose games are most of what is live and seldom what is asked for.
    .index("by_minor_and_status_and_key", ["minor", "status", "key"])
    .index("by_status_and_at", ["status", "at"])
    .index("by_tournamentId_and_at", ["tournamentId", "at"]),
  /**
   * Who is in which of the matches of `fixtures`: a row for every side that is known, so that
   * what one team or player has on can be asked for without reading everybody's. Kept in step
   * with the short row of the match (`fixtures.ts`).
   */
  fixtureSides: defineTable({
    competitorId: v.string(),
    /** The match: when it is, and its key. */
    at: v.number(),
    key: v.string(),
  }).index("by_competitorId_and_at_and_key", ["competitorId", "at", "key"]),
  /**
   * The events of the same weeks in short: their names, their days and their rounds' names,
   * without the standings, the pairings and the hundreds of players that are most of an event.
   * Kept in step with the event by `changes.ts`; one long over has no row (`fixtures.ts`).
   */
  eventFacts: defineTable({
    key: v.string(),
    /** Its last day, and whether it is of tier C or D, as on the event's row. */
    end: v.string(),
    minor: v.optional(v.boolean()),
    facts: eventFacts,
  })
    .index("by_key", ["key"])
    .index("by_end", ["end"])
    .index("by_facts_discipline_and_minor_and_end", ["facts.discipline", "minor", "end"]),
  /**
   * What has changed of what the snapshot of the world says, by kind and key: a match, an event,
   * someone in an event from now on (`side`), a team or player otherwise, a stint, or one of the
   * small tables (`base`). Written with the change itself, read by when it was written, and let
   * go after two days (`changes.ts`).
   */
  changes: defineTable({
    kind: v.union(
      v.literal("match"),
      v.literal("event"),
      v.literal("side"),
      v.literal("person"),
      v.literal("stint"),
      v.literal("base"),
    ),
    key: v.string(),
  }),
  /**
   * The written record of a game of chess: its moves, and what is noted beside them. Kept
   * apart from the match it belongs to, which is read by every list and rewritten whenever
   * anything about it changes; a record is written once, when its game is over, and read by
   * the one page that shows the game.
   */
  records: defineTable({
    key: v.string(),
    moves: v.array(v.string()),
    evals: v.optional(v.array(v.number())),
    clocks: v.optional(v.array(v.number())),
  }).index("by_key", ["key"]),
  /**
   * GRID's official record of a League or Valorant series the store already has (`grid.ts`): the start
   * time Riot set, the series score, and once it is over every game as GRID has it. Kept apart
   * from `matches` on purpose. GRID's terms allow its data to be shown in the app but not handed
   * on, so none of it goes into what the backend serves outside the app (the snapshot of the
   * world at /world.json and the calendars): only the pages about one match or one event ask
   * for it, and they credit GRID. A write here wakes those pages alone.
   */
  official: defineTable({
    /** The match's id in the store: `ps-match-<id>`. */
    key: v.string(),
    /** GRID's own ids of the series and of the tournament it is part of. */
    series: v.string(),
    tournament: v.string(),
    /** GRID's id of the team on each side of the match, in the order of the match's sides. */
    teams: v.array(v.string()),
    /** The event in the store the match belongs to, as on the match. */
    event: v.string(),
    /** The start time GRID has, in milliseconds, and as written. */
    at: v.number(),
    scheduledAt: v.string(),
    status: v.union(v.literal("scheduled"), v.literal("live"), v.literal("finished")),
    /** Games won by each side, in the order of the match's sides. */
    score: v.optional(v.array(v.number())),
    /** Every game, by the match's sides, once GRID's record of the finished series is read. */
    games: v.optional(v.array(game)),
    /** The game, where it is not League: Valorant since 2026-11-30. */
    game: v.optional(v.literal("valorant")),
    /** True once the finished series has been read: it is never asked about again. */
    done: v.boolean(),
    /** When GRID was last asked about the series as it stands, in milliseconds. */
    checkedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_series", ["series"])
    .index("by_event", ["event"])
    .index("by_done_and_at", ["done", "at"])
    .index("by_at", ["at"]),
  /**
   * What is to be looked at again, and from when: a chess event whose next round begins
   * (`lichess-<broadcast>`), a start.gg event while it is on (`sgg-<event>`). Read once a minute
   * by its time, so only what is due is read (`looks.ts`).
   */
  looks: defineTable({
    key: v.string(),
    from: v.number(),
    until: v.optional(v.number()),
  })
    .index("by_key", ["key"])
    .index("by_from", ["from"]),
  /**
   * What a source last handed over, piece by piece, as a fingerprint. A piece that has not
   * changed since is not handed over again, so nothing is read to find that out.
   */
  digests: defineTable({ key: v.string(), hash: v.string() }).index("by_key", ["key"]),
  /**
   * Every Trackmania cup since 2020 as its rating reads it (`nadeoHistory.ts`, `Race` in the
   * domain): the qualifier's fastest with their times and Division 1's places, packed into one
   * short text (`packField`), about 2 KB a cup. Read only by jobs, never by a screen.
   */
  races: defineTable({
    /** `nadeo-<competition>`, as the cup's own id. */
    key: v.string(),
    type: v.union(v.literal("cotd"), v.literal("cotw")),
    edition: v.number(),
    /** When Division 1 began, in milliseconds. */
    at: v.number(),
    entrants: v.number(),
    field: v.string(),
  })
    .index("by_key", ["key"])
    .index("by_at", ["at"]),
  /**
   * What each source says of each team's players, as it came (`rosters.ts`): one row per event
   * and team from PandaScore's line-ups, one per team from Valve's match files and from
   * Leaguepedia. Read only by the daily job that works out the history from it, never by a
   * screen; kept apart from `stints`, whose every write re-sends the world to every screen.
   */
  lineups: defineTable({
    /** `e|<event>|<team>`, `valve|<team>`, `lp|<team>`. */
    key: v.string(),
    ...lineupFields,
    /** When the row last changed: the daily job works out again the teams changed since its last run. */
    at: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_team", ["team"])
    .index("by_at", ["at"]),
  /**
   * Every player's stretches in every team, worked out once a day from `lineups` (`rosters.ts`):
   * the roster history and the moves. Read only by the small queries of a team's page, a
   * player's page and the moves, never by the world's frame.
   */
  tenures: defineTable({
    ...tenure.fields,
    /** True for a stretch known only from events of tier C or D. Absent otherwise. */
    minor: v.optional(v.boolean()),
  })
    .index("by_team_and_from", ["team", "from"])
    .index("by_player_and_from", ["player", "from"])
    .index("by_game_and_minor_and_from", ["game", "minor", "from"])
    .index("by_game_and_minor_and_to", ["game", "minor", "to"])
    // Stretches known only from play begin on their first day played (`first`), never `from`.
    .index("by_game_and_minor_and_first", ["game", "minor", "first"]),
  /**
   * A player's whole career as a source has it (`rosters.careers`): every team with the days
   * they joined and left and the role, and every event played with the sums of their games and
   * their team's place. League only, from Leaguepedia, one row per player, written when the
   * wiki's answer changes. Read by the player's page alone (`rosters.career`).
   */
  careers: defineTable({
    player: v.string(),
    game: disciplineId,
    src: v.literal("leaguepedia"),
    /** The player's page on the wiki ("Bin (Chen Ze-Bin)"). */
    page: v.string(),
    spans: v.array(careerSpan),
    events: v.array(careerEvent),
    /** The day the source was last asked. */
    checked: v.string(),
  }).index("by_player", ["player"]),
  /**
   * A League team's roster as it stands now, from Leaguepedia (`squads.ts`): who is in it with
   * their role, standing and contract, and the changes announced in the last six months. One row
   * per team, written when the wiki's answer changes; the day it was asked is kept in `digests`.
   * Read by the team's page and its players' pages, never by the world's frame.
   */
  squads: defineTable({
    team: v.string(),
    game: disciplineId,
    src: v.literal("leaguepedia"),
    /** The wiki's name for the team: its page. */
    page: v.string(),
    members: v.array(squadMember),
    moves: v.array(squadMove),
  }).index("by_team", ["team"]),
  /**
   * Every series two teams have played against each other, as far back as a source has them.
   * Kept apart from the matches: it is asked for by pair, and reaches back years.
   */
  meetings: defineTable({
    /** The two competitors' ids in a fixed order, joined by a bar. */
    key: v.string(),
    checkedAt: v.number(),
    /** True once each of the two teams has a history of its own (`histories`), looked up with it. */
    own: v.optional(v.boolean()),
    games: v.array(
      v.object({
        id: v.string(),
        at: v.string(),
        event: v.string(),
        score: v.array(v.number()),
        winner: v.optional(v.number()),
      }),
    ),
  }).index("by_key", ["key"]),
  /**
   * A team's latest finished series, as far back as a hundred of them: more than the weeks of
   * matches the store itself keeps. Asked for when the team is about to play.
   */
  histories: defineTable({
    /** The team's id. */
    key: v.string(),
    checkedAt: v.number(),
    games: v.array(
      v.object({
        id: v.string(),
        at: v.string(),
        event: v.string(),
        /** The other side: its id as the store would name it, its name, its mark. */
        opponentId: v.string(),
        opponent: v.string(),
        image: v.optional(v.string()),
        /** Series score: the team's own, then the other side's. */
        score: v.array(v.number()),
        won: v.optional(v.boolean()),
      }),
    ),
  }).index("by_key", ["key"]),
  /**
   * Every finished series of the rated games, of every tier, as far back as PandaScore has them
   * (`backfill.ts`; written only through `results.writeResult`): what Kiming's own ratings are
   * worked out from (`ratings.ts`), and the head-to-head of two teams. Low tiers are kept too,
   * since they tie the teams of different regions and levels together. Written once and hardly
   * read: the daily ratings read only what changed (`seen`), a team's page reads `teamResults`.
   */
  results: defineTable({
    /** The match's id as the store names it: `ps-match-<id>`, or `sgg-set-<id>` from start.gg. */
    key: v.string(),
    game: disciplineId,
    /** When it ended, in milliseconds. */
    at: v.number(),
    /** The two teams' ids as the store names them, and the names they played under. */
    teams: v.array(v.string()),
    names: v.array(v.string()),
    /** 0 or 1; absent for a draw. */
    winner: v.optional(v.number()),
    /** Series score, in the order of the teams. */
    score: v.array(v.number()),
    tier: v.optional(v.string()),
    /**
     * RATINGS.md §11.8, from the same payload, where it says: the league (`ps-league-<id>`), the
     * event (`ps-serie-<id>`), the stage (`ps-stage-<id>`), and whether the stage was played
     * on a LAN (true) or online (false). Results kept before these came are filled in from the
     * events once (`ratings.fillLeagues`).
     */
    league: v.optional(v.string()),
    event: v.optional(v.string()),
    stage: v.optional(v.string()),
    lan: v.optional(v.boolean()),
    /**
     * "start.gg" for a set read from start.gg (`startgg.ts`, key `sgg-set-<id>`), counted in the
     * ratings only once that is switched on (RATINGS.md §15). Absent for PandaScore's.
     */
    source: v.optional(v.literal("start.gg")),
    /** What a page calls the event: "ESL Pro League Season 9 2019". */
    label: v.optional(v.string()),
    /**
     * When the row was last written or changed. Absent on rows kept before 2026-12-01, which
     * have no `teamResults` yet (`results.sideAll`).
     */
    seen: v.optional(v.number()),
  })
    .index("by_key", ["key"])
    // What changed since the ratings' last run (`ratings.changed`), or a whole game.
    .index("by_game_and_seen", ["game", "seen"])
    // Two teams' series against each other, by the pair in either order (`meetings.between`).
    .index("by_teams_and_at", ["teams", "at"]),
  /**
   * Each series of `results` once per side, slim, for a team's page: its series by time, as far
   * back as Kiming has them, without reading the pair index or the series' own rows. Written
   * only by `results.ts`, in the same transaction as the result.
   */
  teamResults: defineTable({
    team: v.string(),
    game: disciplineId,
    at: v.number(),
    /** The result's key (`ps-match-<id>`). */
    key: v.string(),
    opponent: v.string(),
    opponentName: v.string(),
    /** Series score from the team's side: its own, then the other's. */
    score: v.array(v.number()),
    /** Absent for a draw. */
    won: v.optional(v.boolean()),
    tier: v.optional(v.string()),
    label: v.optional(v.string()),
  }).index("by_team_and_at", ["team", "at"]),
  /** A team's series counted per calendar year, kept with `teamResults`: a record in a few rows. */
  teamYears: defineTable({
    team: v.string(),
    game: disciplineId,
    year: v.number(),
    played: v.number(),
    won: v.number(),
    lost: v.number(),
    drawn: v.number(),
  }).index("by_team_and_year", ["team", "year"]),
  /**
   * One row per event and organiser (`organizers.ts`): the event made small, for the
   * organiser's page, which reads its rows alone and none of the events. Written with the
   * event, only when the small copy changed (`hosted.ts`).
   */
  hosted: defineTable({
    organizer: v.string(),
    key: v.string(),
    end: v.string(),
    event: hostedEvent,
  })
    .index("by_organizer_and_end", ["organizer", "end"])
    .index("by_key", ["key"]),
  /**
   * One row per season Kiming describes (`seasons.ts`): its events by step, so that a season's
   * page can ask for steps older than the weeks the screens read at once, and what sources
   * outside the events say of it: who is listed at an international event, and the standings
   * a Major invited its teams from. Written once a day; read a row at a time by a season's page.
   */
  seasons: defineTable({
    key: v.string(),
    checkedAt: v.number(),
    events: v.array(v.object({ step: v.string(), tournament: v.string() })),
    listed: v.array(
      v.object({
        step: v.string(),
        name: v.string(),
        region: v.string(),
        team: v.optional(v.string()),
      }),
    ),
    places: v.array(v.object({ step: v.string(), place: v.number(), team: v.string() })),
  }).index("by_key", ["key"]),
  /**
   * Kiming's rating of every team in `results`, worked out afresh once a day. A team's place in
   * its game is there only where the rating is sure enough to rank.
   */
  ratings: defineTable({
    team: v.string(),
    game: disciplineId,
    name: v.string(),
    rating: v.number(),
    deviation: v.number(),
    volatility: v.number(),
    series: v.number(),
    lastPlayed: v.number(),
    rank: v.optional(v.number()),
    /** The group its strength is measured against: `tier:a`, later a league's id. */
    league: v.optional(v.string()),
    /**
     * Kiming Rating v2 (RATINGS-V2.md §11.1): the strengths' own rating and the player Elo of
     * the team's last line-up, which `rating` blends 70/30 and the chance before a series
     * blends as chances. Absent on rows written before v2.
     */
    smoother: v.optional(v.number()),
    elo: v.optional(v.number()),
    /**
     * Kiming Rating v2's table (RATINGS-V2.md §11.3): the position among the listed teams, placed
     * and greyed alike (`rank` numbers the placed alone); greyed, without a series in the game's
     * active window; the team its roster core left for; a rebuilt roster within its 10 series;
     * and, for an id that carries on as another (a rename), that one.
     */
    listed: v.optional(v.number()),
    idle: v.optional(v.boolean()),
    left: v.optional(v.object({ team: v.string(), name: v.string() })),
    rebuilt: v.optional(v.boolean()),
    into: v.optional(v.object({ team: v.string(), name: v.string() })),
  })
    .index("by_team", ["team"])
    .index("by_game_and_rank", ["game", "rank"])
    // The table as listed, placed and greyed teams in rating order (`ratings.top`).
    .index("by_game_and_listed", ["game", "listed"])
    // A group's placed teams, best first (`ratings.group`).
    .index("by_game_and_league_and_rank", ["game", "league", "rank"]),
  /**
   * The leagues the results name, by PandaScore's id: their names and pictures, kept as the
   * results are read (no request of their own), for the Leagues ranking (RATINGS.md §11.6).
   */
  leagues: defineTable({
    key: v.string(),
    game: disciplineId,
    name: v.string(),
    image: v.optional(v.string()),
  })
    .index("by_key", ["key"])
    .index("by_game", ["game"]),
  /**
   * A team's region as a source names it, where one does: Valve's regional standings for CS2
   * ("europe", "americas", "asia"), read with the invitations the seasons job reads anyway
   * (RATINGS.md §11.8). One row per team, rewritten when the region changes.
   */
  regions: defineTable({
    team: v.string(),
    game: disciplineId,
    region: v.string(),
    /** The day of the standings it was read from. */
    day: v.string(),
  }).index("by_team", ["team"]),
  /**
   * Where each group of teams stands in Kiming's strengths, per game (RATINGS.md §4.6): for now
   * the tiers, whose middles the fit works out with the teams; a league's own row can join them
   * under its own key. Written by the daily recompute where a figure changed.
   */
  ratingGroups: defineTable({
    game: disciplineId,
    /** `tier:s` … `tier:d`; later `league:<id>`. */
    key: v.string(),
    kind: v.union(v.literal("tier"), v.literal("league")),
    rating: v.number(),
    deviation: v.number(),
    /** Teams of the group with a strength, seen within half a year. */
    teams: v.number(),
    /** Its best teams, best first: a tier's placed three; a league's usual teams (§11.6). */
    best: v.array(v.string()),
    /** A league's name and picture, place among the shown leagues, usual tier, maps against
     * other leagues (at their weight), and the chance it stands above the next one down. */
    name: v.optional(v.string()),
    image: v.optional(v.string()),
    rank: v.optional(v.number()),
    tier: v.optional(v.string()),
    cross: v.optional(v.number()),
    above: v.optional(v.number()),
  }).index("by_game_and_key", ["game", "key"]),
  /**
   * Kiming's ratings over time, as they were known then (RATINGS-V2.md §9.3–9.4): one row for
   * each team and group, since a chart or a table's trend reads the whole line. A team has a
   * point at the end of each day it played and each Monday while idle, a group each Monday. A
   * point is never rewritten. A point that would say the same as the one before is not written,
   * so a gap means "unchanged". `key` is the team's id, or `group:<game>:<group key>` for a
   * group. Only the recent 26 weeks are kept; the years before are files on R2
   * (`@bearing/domain/ratings-history`).
   */
  ratingLines: defineTable({
    key: v.string(),
    game: disciplineId,
    /** The model the points come from (`historyModelOf`). */
    model: v.optional(v.string()),
    /**
     * Oldest first, each as the files on R2 have it (`ThenRow`): the day, the shown rating, its
     * deviation, and a team's two parts, the strengths' own rating and the player Elo's (0: none).
     */
    points: v.array(v.array(v.number())),
  }).index("by_key", ["key"]),
  /**
   * A team's last ten series against what its rating said before each (RATINGS-V2.md §7.2, the
   * "results against expectation" of its page), worked out by the weekly walk.
   */
  ratingRecent: defineTable({
    team: v.string(),
    game: disciplineId,
    /** Oldest first. `won`: 1, 0, or 0.5 for a draw; `p`: the chance it was given. */
    series: v.array(
      v.object({ at: v.number(), opponent: v.string(), won: v.number(), p: v.number() }),
    ),
  }).index("by_team", ["team"]),
  /**
   * A team's season measured against its strength (RATINGS.md §9.3): its series counted week by
   * week, each with the chance it was given before it was played (`season.ts` in the domain).
   */
  ratingSeasons: defineTable({
    team: v.string(),
    game: disciplineId,
    /** The calendar year. */
    season: v.string(),
    /** The Monday up to which series are counted. */
    through: v.number(),
    played: v.number(),
    /** A draw counts half. */
    won: v.number(),
    expected: v.number(),
    /** Σ p(1 − p): how far `won − expected` may stray by luck alone, squared. */
    variance: v.number(),
    /** The opponents' strengths, added up. */
    schedule: v.number(),
    peak: v.optional(v.object({ at: v.number(), rating: v.number() })),
    start: v.optional(v.object({ at: v.number(), rating: v.number() })),
  }).index("by_team_and_season", ["team", "season"]),
  /**
   * Every chance Kiming showed before a match, kept as it stood when the match began and never
   * changed after (`forecasts.ts`), then scored once the result is in. Written twice: when the
   * match begins, and when it is settled. Read by nothing the screens read at once.
   */
  forecasts: defineTable({
    /** The match's id. */
    key: v.string(),
    game: disciplineId,
    /** The event's tier, "S" to "D". */
    tier: v.string(),
    /** The model and a fingerprint of its settings (`teamModelOf`, `CHESS_MODEL_NAME`). */
    model: v.string(),
    /** When the chance was kept, and when the match was scheduled, in milliseconds. */
    keptAt: v.number(),
    at: v.number(),
    bestOf: v.number(),
    /** The two sides, in the match's order: every chance is the first side's. */
    sides: v.array(v.string()),
    win: v.number(),
    draw: v.number(),
    loss: v.number(),
    /** False where the page called the chance rough. */
    firm: v.boolean(),
    /**
     * What it was worked out from, side by side: a team's strength and deviation (a team
     * stood in for by its tier's middle is marked `newcomer`), or a chess player's rating: their
     * Kiming live rating (`kiming-live-davidson-…`), or FIDE's for chances kept before it.
     */
    inputs: v.array(
      v.object({
        rating: v.number(),
        deviation: v.optional(v.number()),
        newcomer: v.optional(v.boolean()),
        /** Kiming Rating v2: the two models the chance blended (RATINGS-V2.md §11.1). */
        smoother: v.optional(v.number()),
        elo: v.optional(v.number()),
      }),
    ),
    /** Chess: how fast it was played, and which side had White where that was known. */
    speed: v.optional(v.string()),
    white: v.optional(v.number()),
    /** The baseline's chance for the same match: a coin per map, or FIDE's table (`score.ts`). */
    base: v.object({ win: v.number(), draw: v.number(), loss: v.number() }),
    /** Once settled: what happened to the first side, and when it was known. */
    end: v.optional(v.union(v.literal("win"), v.literal("draw"), v.literal("loss"))),
    settledAt: v.optional(v.number()),
    /** Its scores and the baseline's; absent for a drawn series, which is not scored. */
    score: v.optional(v.object({ logLoss: v.number(), brier: v.number(), hit: v.number() })),
    baseScore: v.optional(v.object({ logLoss: v.number(), brier: v.number(), hit: v.number() })),
  })
    .index("by_key", ["key"])
    .index("by_keptAt", ["keptAt"]),
  /**
   * The scores of the settled chances, added up per game and week (`Sums` in the domain's
   * `score.ts`): the scorecard reads these few rows, never the chances themselves. A week is
   * the Monday (UTC) of when its chances were kept.
   */
  forecastWeeks: defineTable({
    game: disciplineId,
    week: v.number(),
    n: v.number(),
    logLoss: v.number(),
    logLoss2: v.number(),
    brier: v.number(),
    brier2: v.number(),
    hits: v.number(),
    hits2: v.number(),
    baseLogLoss: v.number(),
    baseBrier: v.number(),
    baseHits: v.number(),
    gainLogLoss2: v.number(),
    gainBrier2: v.number(),
    unscored: v.number(),
    first: v.number(),
    bins: v.array(v.object({ n: v.number(), said: v.number(), seen: v.number() })),
  }).index("by_game_and_week", ["game", "week"]),
  /**
   * Where the ratings' jobs stand: per game the last Monday whose strengths were written to
   * the history (`week`), and the copy of the event line-ups the recompute keeps in file
   * storage (`file`), with the time of the last change to `lineups` it holds (`mark`).
   */
  /**
   * Kiming Rating v2's monthly calibration check (`calibration.ts`, RATINGS-V2.md §11.1): per
   * team game, the calibration slope of the running model's kept chances over the last year.
   */
  calibration: defineTable({
    game: disciplineId,
    at: v.number(),
    /** The model whose chances were checked (`teamModelOf`). */
    model: v.string(),
    n: v.number(),
    slope: v.number(),
    /** Its 95% interval. */
    low: v.number(),
    high: v.number(),
  }).index("by_game", ["game"]),
  /**
   * Every League and Dota 2 map with its ten lines as the performance statistics read them
   * (`performance.ts`, PLAYER-RATINGS.md §7.2): written with the lines by `leaguepedia.apply` and
   * `opendota.apply`, and by the history loader (`scripts/performance`), once per map. `seen` is
   * when it was written: the daily recompute reads only what is newer than its last run.
   */
  perfMaps: defineTable({ ...perfMap.fields, seen: v.number() })
    .index("by_key", ["key"])
    .index("by_seen", ["seen"])
    .index("by_at", ["at"]),
  /**
   * Each player's "How they played" over the last 12 months, worked out once a day from
   * `perfMaps` (`performanceNode.recompute`). One row per player (or per name no roster matched);
   * a row is written only when it changed. Read by the player's page alone.
   */
  performance: defineTable(performanceRow).index("by_who_and_game", ["who", "game"]),
  ratingMeta: defineTable({
    key: v.string(),
    at: v.number(),
    week: v.optional(v.number()),
    file: v.optional(v.id("_storage")),
    mark: v.optional(v.number()),
    /** A game's row: the model its kept history is of (`historyModelOf`); a new one rebuilds it. */
    model: v.optional(v.string()),
  }).index("by_key", ["key"]),
  /**
   * FIDE's top chess players by standard, rapid and blitz rating, as Lichess's list of FIDE
   * players gives each one (`fide.ts`), asked once a month: three rows at most. `top` is the
   * lists the Rankings show, `watch` everyone worth asking again next month, `run` a refresh
   * under way.
   */
  fide: defineTable(
    v.union(
      v.object({
        kind: v.literal("top"),
        /** The day the lists were put together (YYYY-MM-DD). */
        day: v.string(),
        /** How many players were asked for them. */
        asked: v.number(),
        /** Everyone on any of the lists, once. */
        players: v.array(fidePlayer),
        standard: v.array(fidePlace),
        rapid: v.array(fidePlace),
        blitz: v.array(fidePlace),
      }),
      v.object({
        kind: v.literal("watch"),
        /** FIDE number and the best of their last known ratings. */
        players: v.array(v.object({ id: v.number(), rating: v.number() })),
      }),
      v.object({
        kind: v.literal("run"),
        started: v.number(),
        /** FIDE numbers still to ask, the likeliest first. */
        queue: v.array(v.number()),
        /** Who answered with a rating worth keeping in any of the three. */
        found: v.array(fideFound),
        asked: v.number(),
      }),
    ),
  ).index("by_kind", ["kind"]),
  /**
   * Kiming's live chess rating (RATINGS-V2.md §8, `chessLive.ts`): one row per FIDE player, their
   * state per time control (`lists`), and each live rating there is beside it for the indexes the
   * daily tables are read from. Written when a rated game the store reads is over.
   */
  chessLive: defineTable({
    player: v.string(),
    lists: liveState,
    standard: v.optional(v.number()),
    rapid: v.optional(v.number()),
    blitz: v.optional(v.number()),
    overall: v.optional(v.number()),
    /** When the row last changed. */
    at: v.number(),
  })
    .index("by_player", ["player"])
    .index("by_standard", ["standard"])
    .index("by_rapid", ["rapid"])
    .index("by_blitz", ["blitz"])
    .index("by_overall", ["overall"]),
  /**
   * The live tables the Rankings show (`chessLive.top`): one row. Put together once a day, and
   * moved after every read of rounds in which a player of them played.
   */
  chessLiveTop: defineTable({
    at: v.number(),
    /** The day of FIDE's top lists last taken in (`fide` `top`). */
    fideDay: v.optional(v.string()),
    standard: v.array(livePlace),
    rapid: v.array(livePlace),
    blitz: v.array(livePlace),
    overall: v.array(livePlace),
    /** Everyone on any of the tables, once. */
    players: v.array(fidePlayer),
  }),
  /**
   * What a signed-in viewer follows. With the account's calendar address and its alerts (the
   * tables below) this is all an account holds.
   */
  follows: defineTable({
    /** The identity's token identifier, as issued by the sign-in provider. */
    user: v.string(),
    kind: follow.fields.kind,
    target: v.string(),
    /** A whole game only: its events of tiers C and D too, where the account asked. */
    minor: v.optional(v.boolean()),
    /** Which alerts this follow sends. Without it, the account's defaults (`alertDefaults`). */
    alerts: v.optional(alertSwitches),
  })
    .index("by_user", ["user"])
    .index("by_user_and_kind_and_target", ["user", "kind", "target"])
    // Who follows a team, a player, an event or a game: asked when an alert is due.
    .index("by_kind_and_target", ["kind", "target"]),
  /**
   * What a signed-in viewer keeps to watch later (`watchLater.ts`): a match, or a team, a player
   * or an event from a moment on, whose results the screens keep from them until they are
   * watched. Like `follows`, every row is the account's own and nobody else's.
   */
  watchLater: defineTable({
    /** The identity's token identifier, as in `follows`. */
    user: v.string(),
    kind: mark.fields.kind,
    target: v.string(),
    since: v.string(),
    open: mark.fields.open,
    watched: mark.fields.watched,
  })
    .index("by_user", ["user"])
    .index("by_user_and_kind_and_target", ["user", "kind", "target"]),
  /**
   * An account's own calendar: the secret part of its address. Whoever has the address can read
   * what the account follows, so it is random, never made from who the account is, and can be
   * replaced by a new one at any time.
   */
  calendars: defineTable({
    /** The identity's token identifier, as in `follows`. */
    user: v.string(),
    token: v.string(),
    /**
     * What the calendar holds and how it looks, once the account has chosen. A calendar made
     * before there was a choice holds what it always did (`calendars.ts`, `EARLIER`).
     */
    options: v.optional(calendarOptions),
    /**
     * False while the address has been made but not yet taken to a calendar app. Absent on the
     * calendars made before this was kept, which were made to be subscribed to.
     */
    added: v.optional(v.boolean()),
  })
    .index("by_token", ["token"])
    .index("by_user", ["user"]),
  /**
   * The addresses a sitemap lists (`seo.ts`): the ids of every team, player, event and settled
   * match, in lists of ten thousand. Filled once a day from the rows new since the day before;
   * a sitemap is answered from one of these rows and never from the tables themselves.
   */
  sitemaps: defineTable({
    kind: v.union(
      v.literal("match"),
      v.literal("team"),
      v.literal("player"),
      v.literal("tournament"),
    ),
    n: v.number(),
    ids: v.array(v.string()),
  }).index("by_kind_and_n", ["kind", "n"]),
  /**
   * One row: the matches of tiers S to B still to come in the next three weeks, without their
   * games, for the pages written out of teams and players (`seo.coming`). Read anew every other
   * hour at most, while such pages are asked for.
   */
  upcoming: defineTable({ at: v.number(), matches: v.array(match) }),
  /**
   * Which picture a shared page has: the one drawn last and put into the bucket behind
   * `HISTORY_HOST` (`share.ts`, `@bearing/domain/share`). A page without a row shows the
   * standing picture of its kind.
   */
  shareImages: defineTable({
    /** "match:<id>", "team:<id>"… */
    key: v.string(),
    /** The fingerprint of what it shows, which is part of its address. */
    hash: v.string(),
    /** When it was drawn. */
    at: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_at", ["at"]),
  /**
   * The devices an account has switched alerts on for: where the browser's push service takes
   * a message for it, and the browser's keys to encrypt it with (`lib/alerts/push.ts`). The endpoint is
   * a capability, so it is never written to the log.
   */
  devices: defineTable({
    /** The identity's token identifier, as in `follows`. */
    user: v.string(),
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
    createdAt: v.number(),
  })
    .index("by_user", ["user"])
    .index("by_endpoint", ["endpoint"]),
  /**
   * An account's own defaults for the alerts of what it follows, once it has changed them: the
   * top-level switches for teams, players and organisations, `events` for events. A game sends
   * no alerts. `hide` holds every result back: the account hides scores (`Hide scores`).
   * A row without `v` was saved before teams and events had defaults of their own, and is read
   * as the defaults (`alerts.ts`, `defaultsOf`).
   */
  alertDefaults: defineTable({
    user: v.string(),
    ...alertSwitches.fields,
    events: v.optional(alertSwitches),
    hide: v.optional(v.boolean()),
    v: v.optional(v.number()),
  }).index("by_user", ["user"]),
  /**
   * One match an account asked to hear about ("Notify me" on its page), whatever it follows:
   * as it begins, and its result unless the account hides scores. Forgotten a day or two after.
   */
  matchNotify: defineTable({
    user: v.string(),
    /** The match's id, as `key` in `matches`. */
    key: v.string(),
    /** When the match is scheduled, as on its row in `matches`. */
    at: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_user", ["user"])
    .index("by_at", ["at"]),
  /**
   * Every alert sent, kept for a few days so that none is sent twice: to one account, about one
   * match (or one round of chess, whose boards begin together), of one kind.
   */
  alerts: defineTable({
    user: v.string(),
    /** The match's id or the round's, and the kind: `cs2-123:live`. */
    key: v.string(),
    at: v.number(),
  })
    .index("by_user_and_key", ["user", "key"])
    .index("by_at", ["at"]),
  /**
   * How far the alerts of one match have got. The job that sends them looks at the matches
   * about to begin or just begun every minute; this row tells it what it has already dealt
   * with, without asking again who follows the match. A match someone waits on to begin or to
   * end is looked at again from `next` on, by itself.
   */
  alertMatches: defineTable({
    /** The match's id. */
    key: v.string(),
    /** When the match is scheduled, as on its row in `matches`. */
    at: v.number(),
    soon: v.boolean(),
    live: v.boolean(),
    result: v.boolean(),
    next: v.optional(v.number()),
  })
    .index("by_key", ["key"])
    .index("by_at", ["at"])
    .index("by_next", ["next"]),
  /**
   * What went wrong in the app in someone's browser (`clientErrors.ts`): one row for each
   * error, told apart by its message, where it was thrown and the build, with how often and
   * when it was seen. Nothing about who saw it: the page's path and the kind of browser.
   */
  clientErrors: defineTable({
    /** `hashOf` the message, the frame and the release. */
    key: v.string(),
    kind: v.union(v.literal("error"), v.literal("rejection"), v.literal("render")),
    message: v.string(),
    /** Where it was thrown: the top line of its stack, the file without its address. */
    frame: v.string(),
    /** The build it came from (`__BUILD__`). */
    release: v.string(),
    /** The page it was last seen on. */
    path: v.string(),
    /** The browser it was last seen in, as a family and a major version: "Safari 18 iOS". */
    agent: v.string(),
    count: v.number(),
    firstSeen: v.number(),
    lastSeen: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_lastSeen", ["lastSeen"]),
  /** How many errors were reported in one hour, and how many of them were new: the caps. */
  clientErrorHours: defineTable({ hour: v.number(), reports: v.number(), added: v.number() }).index(
    "by_hour",
    ["hour"],
  ),
});
