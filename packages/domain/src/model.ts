/**
 * Bearing's canonical model. Every source adapter (Liquipedia, PandaScore, Lichess broadcasts, …)
 * maps into these shapes; the UI never sees a provider's own format.
 *
 * Conventions
 * - Instants are ISO-8601 strings in UTC (`2026-11-15T17:30:00Z`). Display converts to the viewer's zone.
 * - Calendar dates without a time are `YYYY-MM-DD`.
 * - Unknown stays `undefined`; nothing is filled in by guessing.
 */

export type DisciplineId =
  | "cs2"
  | "lol"
  | "trackmania"
  | "chess"
  | "rocket-league"
  | "valorant"
  | "dota2"
  | "r6siege";

/** Whether a discipline's matches are contested by teams or by individual players. */
export type CompetitorKind = "team" | "player";

export interface Discipline {
  id: DisciplineId;
  name: string;
  short: string;
  competitor: CompetitorKind;
  /** What one unit of a series is called: map, game, track… */
  unit: { one: string; many: string };
  /** Identity colours, used for accents and the discipline's stage. */
  palette: { accent: string; glow: string; deep: string };
}

export interface Colors {
  primary: string;
  secondary: string;
}

/** An esports organisation that may field teams in several disciplines (Vitality in CS2 and Rocket League). */
export interface Organization {
  id: string;
  name: string;
  colors: Colors;
  /**
   * The address of the organisation's mark, where a source has one: the mark of one of its
   * teams in a game Kiming has, or of a team of it elsewhere (PandaScore), found by its name.
   */
  image?: string;
  imageDark?: string;
}

export interface Team {
  kind: "team";
  id: string;
  discipline: DisciplineId;
  orgId?: string;
  name: string;
  /** Short tag used where space is tight: VIT, T1, KC. */
  short: string;
  region: string;
  /** ISO 3166-1 alpha-2, when the team has a home country. */
  country?: string;
  /** Absent when no colours are known for the team; it is then drawn in ink. */
  colors?: Colors;
  founded?: string;
  /** The address of the team's mark, where a source has one; and one made for dark grounds. */
  image?: string;
  imageDark?: string;
}

export interface Player {
  kind: "player";
  id: string;
  discipline: DisciplineId;
  handle: string;
  name?: string;
  country: string;
  born?: string;
  role?: string;
  /** Chess titles: GM, IM… */
  title?: string;
  rating?: { system: string; value: number };
  colors?: Colors;
  /** The address of a picture of the player, where a source has one. */
  image?: string;
  /** Who took the picture and under which licence, where it has to be said. */
  imageCredit?: string;
  /**
   * The esports organisation the player plays for now, where one has signed them: chess
   * players at the Esports World Cup. Its colours are the organisation's.
   */
  orgId?: string;
  /** Every organisation the player has played for, with the days where they are known. */
  orgs?: { orgId: string; from?: string; to?: string }[];
  /**
   * The most vivid colour in the picture, read once by the backend. `from` is the key of the
   * picture it was read from (`pictureKey`); where it is not the picture's now, the colour
   * counts for nothing. `colour` is absent where the picture has no colour to speak of (a grey
   * ground, a black suit) or could not be read.
   */
  photoColour?: { from: string; colour?: string };
}

export type Competitor = Team | Player;

/**
 * A player's time on a team. Open-ended when `to` is absent. `from` is absent when the source
 * says who is in the team but not since when.
 */
export interface Stint {
  id: string;
  playerId: string;
  teamId: string;
  role: string;
  /**
   * Since when, where a source says so; `fromBy` says what the day is. "leaguepedia": the day
   * the player joined, as the wiki dates it. "valve": the first match of the unbroken run in
   * Valve's files that reaches today, a day played and not a join. Absent on rows written
   * before the field: League's are the wiki's, Counter-Strike's Valve's.
   */
  from?: string;
  fromBy?: "leaguepedia" | "valve";
  to?: string;
  note?: string;
}

export interface Provenance {
  source: string;
  checkedAt: string;
  note?: string;
}

/**
 * How a stage works. "rounds" is for a stage Bearing knows only as a list of rounds with their
 * pairings: it is drawn as that list, and nothing is assumed about who advances.
 */
export type StageFormat =
  | "swiss"
  | "single-elim"
  | "double-elim"
  | "round-robin"
  | "cup"
  | "rounds";

export interface Round {
  id: string;
  name: string;
  short: string;
  matchIds: string[];
}

export interface Stage {
  id: string;
  name: string;
  format: StageFormat;
  start: string;
  end: string;
  /** Plain-language explanation of how the stage works. */
  explainer: string;
  rounds: Round[];
  rules?: {
    winsToAdvance?: number;
    lossesToExit?: number;
    /** Cup matches: how many of each match's competitors advance. */
    advancePerMatch?: number;
    /**
     * Trackmania: how a match of many drivers is raced. "time-attack": each sets their best
     * time on the track within a window, the fastest first. "knockout": rounds on one track,
     * the slowest out after each, until one is left. Absent for a cup counted in points
     * (`GameResult.cup`).
     */
    race?: "time-attack" | "knockout";
  };
}

export interface Tournament {
  id: string;
  discipline: DisciplineId;
  name: string;
  short: string;
  series?: string;
  /**
   * How high the event stands in its game: "S" is the top, "D" the bottom. Events of tiers C and
   * D are kept in the store but not read by every screen at once (`isMinor`).
   */
  tier: "S" | "A" | "B" | "C" | "D";
  organizer: string;
  /**
   * Who runs it, by organiser id (`organizers.ts`): Kiming's own rules, since no source names
   * them. Absent where no rule covers the event; `organizer` then says what the source said.
   */
  hosts?: string[];
  location: { city: string; country: string; venue?: string } | null;
  start: string;
  end: string;
  prize?: { amount: number; currency: string };
  /** Not shown anywhere: on a page the only colour belongs to a team or a player. */
  colors?: Colors;
  participantIds: string[];
  stages: Stage[];
  provenance: Provenance;
  /** Prize distribution and, as they become known, who finished where. */
  placements?: Placement[];
  /** Short line on what the event is, shown on cards and headers. */
  blurb?: string;
  /** The address of the event's own mark, where a source has one. */
  image?: string;
  /**
   * Chess: how long the players have, as the organiser writes it ("90 min / 40 moves + 30 min +
   * 30 sec / move"), FIDE's class of it, and the clock as the games' own record writes it
   * ("5400+30", "40/5400+30:1800+30"), where the games say it.
   */
  timeControl?: TimeControl;
  /**
   * The organiser's own table, as the source publishes it. Where there is one it is shown as it
   * stands and not counted again from the games: the organiser decides what a game is worth
   * and how ties are broken, and a count of Kiming's own got both wrong.
   */
  standings?: OfficialStanding[];
  /** A competition between teams of players: the teams' own table, as the organiser keeps it. */
  teams?: TeamStanding[];
  /** Where the organiser publishes the event: its site, its own standings, its rules. */
  links?: { website?: string; standings?: string; regulations?: string };
  /**
   * The season the event is a step of, where it is one: `lol-lck-2026` and its step `rounds-1-2`.
   * Worked out from Kiming's own rules (`seasons/`) by a daily job and kept across the source's
   * rewrites of the event. A source that keeps two steps as one event (a split and its playoffs)
   * has its stages marked one by one in `stages`; `step` is then the first of them.
   */
  season?: { id: string; step: string; stages?: { stage: string; step: string }[] };
}

/** How long the players of a game of chess have (`Tournament.timeControl`). */
export interface TimeControl {
  text?: string;
  speed?: "standard" | "rapid" | "blitz";
  clock?: string;
}

/** One line of an organiser's table. */
export interface OfficialStanding {
  competitorId: string;
  /** The organiser's place, ties already broken; absent while the source gives none. */
  rank?: number;
  score: number;
  played: number;
  /** The team the player plays for, in a team competition, by its name in the source. */
  team?: string;
  /** How much the event has moved the player's rating so far. */
  ratingChange?: number;
  /** The rating the player's results are worth, where the source works it out. */
  performance?: number;
}

/** One team in a team competition's table. */
export interface TeamStanding {
  name: string;
  rank: number;
  matchPoints: number;
  gamePoints: number;
  /** Its matches so far, in the order played. */
  matches: { roundId: string; opponent: string; matchPoints: number; gamePoints: number }[];
  /** Its players, by competitor id, in board order. */
  playerIds: string[];
}

export interface Placement {
  place: string;
  /** 1-based first place this band covers, for sorting. */
  rank: number;
  prize?: number;
  competitorIds: string[];
  /** What the place earns beyond the prize: a place at another event, in the source's words. */
  leadsTo?: string;
  /** How many in this place are kept from the viewer, who has a result of theirs to watch. */
  withheld?: number;
}

export type MatchStatus = "scheduled" | "live" | "finished";

export interface Side {
  competitorId: string | null;
  /** Shown while the competitor is undecided: "Winner of SF1". */
  placeholder?: string;
  /**
   * Only on a viewer's own screen (`veil.ts`), never stored: everyone who may have come through
   * a result that is kept hidden, whoever did among them.
   */
  maybe?: string[];
}

/** One map, game or track inside a series. */
export interface GameResult {
  label: string;
  status: MatchStatus;
  /** Score per side, aligned with `Match.sides`. */
  scores?: number[];
  /**
   * What the game counted towards the match for each side, where the event counts games
   * unequally (a rapid win worth four, a blitz win one). Without it a win is one and a draw
   * a half.
   */
  points?: number[];
  /** The source's own name for the game, where a page may ask the source about it. */
  ref?: string;
  winner?: number | "draw";
  /** Side index that picked this map; absent for deciders. */
  pickedBy?: number;
  /** Chess: side index playing white. LoL: side index on blue. */
  firstSide?: number;
  detail?: string;
  /** CS2: every round in order. */
  rounds?: RoundRecord[];
  /** Per-player lines for this game. */
  lines?: PlayerLine[];
  /** LoL: objective counts per side. */
  objectives?: { towers: number[]; dragons: number[]; barons: number[]; gold: number[] };
  /** Chess: current or final position, clocks, engine evaluation (white's view). */
  chess?: {
    fen: string;
    move: number;
    clocks?: string[];
    eval?: number;
    lastMove?: string;
    /** When the latest move was made, in milliseconds, where a page is listening to the game. */
    movedAt?: number;
  };
  /** Chess: the moves played so far, as they are written down ("e4", "Nf3", "O-O"). */
  moves?: string[];
  /**
   * Chess: how an engine judged the position after each move, in pawns from White's side; a
   * forced mate is a thousand less the moves to it. As long as `moves` where the source has
   * it, shorter or absent where it has not.
   */
  evals?: number[];
  /** Chess: the seconds the player who moved had left after each move; -1 where not said. */
  clocks?: number[];
  /**
   * Trackmania cup: the point limit, the round being raced, who has reached the limit, and the
   * finishing order of every round raced so far (side indices, first place first).
   */
  cup?: { limit: number; round: number; finalists: number[]; rounds?: number[][] };
  /**
   * Trackmania time attack: each side's best time on the track in milliseconds, aligned with
   * `Match.sides`; -1 where a side set none.
   */
  times?: number[];
  /** The instant the game began, where a source says so. */
  startedAt?: string;
  /** Seconds on the game clock: played so far while live, in total once finished. */
  clock?: number;
  /** Things that happened at a known moment, in order: Rocket League goals, League objectives. */
  events?: GameEvent[];
  /** LoL: how far the first side led in gold at each minute of the game; negative when behind. */
  lead?: number[];
  /** LoL: which champions each side took and which it denied the other. */
  draft?: Draft;
  /** LoL: the version of the game it was played on, as Leaguepedia names it ("26.01"). */
  patch?: string;
  /**
   * Recordings of this game, one per broadcast that kept one: League's from lolesports, a
   * start.gg set's on its first game, a chess game's own page on Lichess. Never a channel.
   */
  vods?: Recording[];
}

/** Where a broadcast or a recording is shown. */
export type Platform =
  | "twitch"
  | "youtube"
  | "kick"
  | "soop"
  | "huya"
  | "douyu"
  | "bilibili"
  | "lichess"
  | "other";

/** One broadcast of a match, as its source lists it. */
export interface Broadcast {
  url: string;
  /** The channel's name where its address says it ("eslcs"), otherwise the platform's. */
  label: string;
  platform: Platform;
  /** A language tag as the source gives it: "en", "pt-BR", "ko-KR". */
  language?: string;
  /** Run by the organiser, not a co-streamer. */
  official?: boolean;
  /** The one the source names as the main broadcast; always official. */
  main?: boolean;
  /**
   * The address keeps showing this match once it is over, so it is its recording as well: a
   * chess game's own page on Lichess. A channel never is.
   */
  replay?: boolean;
}

/** A recording of one game, from the moment the game begins where that is known. */
export interface Recording {
  /** The address to open; it already starts at `startSeconds` where there is one. */
  url: string;
  platform: Platform;
  /** Where in the video the game begins, in seconds. */
  startSeconds?: number;
  /** The video's own id on its platform, for a player embedded in the page. */
  id?: string;
  language?: string;
}

/** A champion by name, and by the name its picture is filed under where that is known. */
export interface Champion {
  name: string;
  key?: string;
}

/** The champions of one game, per side in the order of `Match.sides`. */
export interface Draft {
  /** The version of the game the pictures are taken from. */
  patch?: string;
  picks: Champion[][];
  bans: Champion[][];
}

/** One goal or objective, with the moment it happened. */
export interface GameEvent {
  /** Seconds on the game clock, counted up from the start of the game. */
  at: number;
  side: number;
  kind: "goal" | "tower" | "dragon" | "baron";
}

export interface RoundRecord {
  winner: number;
  how: "elimination" | "bomb" | "defuse" | "time";
  /** Side index playing counter-terrorist this round. */
  ct: number;
}

export interface PlayerLine {
  /** Empty when the source names a player Bearing does not know; `handle` then says who. */
  playerId: string;
  /** The player's name as the source of the line writes it. */
  handle?: string;
  side: number;
  /** Rocket League: demolitions made and suffered. */
  kills: number;
  deaths: number;
  assists: number;
  /** CS2: average damage per round and a rating where 1.00 is average. */
  adr?: number;
  rating?: number;
  /** LoL: role played and gold earned. */
  role?: string;
  gold?: number;
  /** LoL: the champion played, minions killed, and damage dealt to champions. */
  champion?: string;
  cs?: number;
  damage?: number;
  /** Rocket League: goals, saves and shots, the game's own score, and boost collected a minute. */
  goals?: number;
  saves?: number;
  shots?: number;
  score?: number;
  boost?: number;
}

export interface Veto {
  action: "ban" | "pick" | "decider";
  side?: number;
  label: string;
}

export interface Match {
  id: string;
  tournamentId: string;
  stageId: string;
  roundId: string;
  scheduledAt: string;
  bestOf: number;
  status: MatchStatus;
  /** Usually two; Trackmania cup matches have four. */
  sides: Side[];
  games: GameResult[];
  veto?: Veto[];
  /**
   * The main broadcast, by its platform's name. Kept beside `streams` for the screens and the
   * stored matches that know only this one; `streamsOf` reads both.
   */
  stream?: { label: string; url: string };
  /** Every broadcast the source lists, the main one first, then the organiser's own. */
  streams?: Broadcast[];
  /** Where winner and loser go next, by match id. */
  next?: { winner?: string; loser?: string };
  /**
   * A board of a match between teams (a chess league, an olympiad): the teams the two sides
   * sat for, by their names in the source, in the order of `sides`.
   */
  teams?: string[];
  /**
   * Cup matches: side indices in finishing order. In a knockout being raced it lists only those
   * already out, the best of them first; whoever is not in it is still racing.
   */
  ranking?: number[];
  /**
   * Sources besides the event's own that filled in part of the match, by name ("Wikipedia"),
   * so that the page can credit them.
   */
  also?: string[];
  /**
   * The viewer keeps this match's result from themselves, to watch later (`veil.ts`): its
   * games and who won are left out, and only its state is said.
   */
  veiled?: boolean;
  /**
   * Only beside `veiled`: the recordings of the match's first game, which a match kept back
   * loses with its games. Where the first game begins says nothing of how the match went.
   */
  replay?: Recording[];
  /**
   * Only beside `veiled`: which side has White in the game of chess it leads with, which a match
   * kept back loses with its games and which says nothing of how it went.
   */
  firstSide?: number;
  /**
   * Its source said it was under way, but it is past the longest such a match runs
   * (`lapse` in `freshness.ts`): how it went is not known. Neither live nor over; the screens
   * say the result is pending.
   */
  lapsed?: boolean;
  /**
   * The organiser took it out of the event before it was over: Lichess listed the game, then
   * a later read of its round no longer had it, and no game of the same players took its place.
   * Neither live nor over; stored so (`status` "scheduled"), and the screens say it was
   * withdrawn, not when it begins.
   */
  withdrawn?: boolean;
}

export interface Follow {
  kind: "team" | "player" | "tournament" | "discipline" | "organization";
  id: string;
  /**
   * A whole game only: its events of tiers C and D as well as its big ones (`takesIn`). Asked
   * for one game at a time; absent otherwise.
   */
  minor?: boolean;
}

/** A self-contained snapshot of everything Bearing knows. */
export interface World {
  now: string;
  /** The games offered: those something is known about. */
  disciplines: Discipline[];
  /**
   * Every game, offered or not, for looking one up: a result found by searching the store (an
   * old team of a game between seasons) must always be drawable. Where absent, `disciplines`.
   */
  allDisciplines?: Discipline[];
  organizations: Organization[];
  competitors: Competitor[];
  stints: Stint[];
  tournaments: Tournament[];
  matches: Match[];
  follows: Follow[];
  rankings: Ranking[];
}

export interface Ranking {
  discipline: DisciplineId;
  title: string;
  /**
   * In order. `competitorId` is empty for a team Bearing does not have; `name` then says who.
   * `rank` is the place the source gives, which the position in this list need not be.
   */
  entries: { competitorId: string; points: number; change: number; rank?: number; name?: string }[];
}

/** The tiers below the top three: kept in the store, read only by the pages that show them. */
export function isMinor(tier: Tournament["tier"]): boolean {
  return tier === "C" || tier === "D";
}

/**
 * What following a whole game takes in, the one rule Live, the alerts and the calendar read:
 * its big events, tiers S to B, and the events of tiers C and D only where the viewer asked
 * for them for that game. A followed game sends nobody every qualifier it has.
 */
export function takesIn(follow: Pick<Follow, "minor">, tier: Tournament["tier"]): boolean {
  return !isMinor(tier) || follow.minor === true;
}
