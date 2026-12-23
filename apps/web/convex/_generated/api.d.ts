/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as alerts from "../alerts.js";
import type * as backfill from "../backfill.js";
import type * as ballchasing from "../ballchasing.js";
import type * as calendars from "../calendars.js";
import type * as calibration from "../calibration.js";
import type * as changes from "../changes.js";
import type * as chessLive from "../chessLive.js";
import type * as clerk from "../clerk.js";
import type * as clientErrors from "../clientErrors.js";
import type * as crons from "../crons.js";
import type * as fide from "../fide.js";
import type * as fixtures from "../fixtures.js";
import type * as follows from "../follows.js";
import type * as forecasts from "../forecasts.js";
import type * as grid from "../grid.js";
import type * as health from "../health.js";
import type * as history from "../history.js";
import type * as hosted from "../hosted.js";
import type * as http from "../http.js";
import type * as ingest from "../ingest.js";
import type * as leaguepedia from "../leaguepedia.js";
import type * as lib_agent from "../lib/agent.js";
import type * as lib_alerts_check from "../lib/alerts/check.js";
import type * as lib_alerts_messages from "../lib/alerts/messages.js";
import type * as lib_alerts_moves from "../lib/alerts/moves.js";
import type * as lib_alerts_push from "../lib/alerts/push.js";
import type * as lib_alerts_reader from "../lib/alerts/reader.js";
import type * as lib_alerts_switches from "../lib/alerts/switches.js";
import type * as lib_alerts_words from "../lib/alerts/words.js";
import type * as lib_caller from "../lib/caller.js";
import type * as lib_chess_dropped from "../lib/chess/dropped.js";
import type * as lib_chess_faces from "../lib/chess/faces.js";
import type * as lib_chess_hand from "../lib/chess/hand.js";
import type * as lib_chess_lichess from "../lib/chess/lichess.js";
import type * as lib_chess_live from "../lib/chess/live.js";
import type * as lib_chess_looks from "../lib/chess/looks.js";
import type * as lib_chess_picks from "../lib/chess/picks.js";
import type * as lib_chess_store from "../lib/chess/store.js";
import type * as lib_chess_turn from "../lib/chess/turn.js";
import type * as lib_compare from "../lib/compare.js";
import type * as lib_digests from "../lib/digests.js";
import type * as lib_ratings_forecasts from "../lib/ratings/forecasts.js";
import type * as lib_ratings_leagues from "../lib/ratings/leagues.js";
import type * as lib_ratings_progress from "../lib/ratings/progress.js";
import type * as lib_ratings_rows from "../lib/ratings/rows.js";
import type * as lib_ratings_walk from "../lib/ratings/walk.js";
import type * as lib_rosters_squads from "../lib/rosters/squads.js";
import type * as lib_rows from "../lib/rows.js";
import type * as lib_share_assets from "../lib/share/assets.js";
import type * as lib_share_card from "../lib/share/card.js";
import type * as lib_share_draw from "../lib/share/draw.js";
import type * as lib_share_pictures from "../lib/share/pictures.js";
import type * as lib_share_sky from "../lib/share/sky.js";
import type * as lib_sources_league from "../lib/sources/league.js";
import type * as lib_sources_leaguepedia from "../lib/sources/leaguepedia.js";
import type * as lib_sources_pandascore from "../lib/sources/pandascore.js";
import type * as lib_store_changes from "../lib/store/changes.js";
import type * as lib_store_events from "../lib/store/events.js";
import type * as lib_store_fixtures from "../lib/store/fixtures.js";
import type * as lib_store_hosted from "../lib/store/hosted.js";
import type * as lib_store_lineups from "../lib/store/lineups.js";
import type * as lib_store_looks from "../lib/store/looks.js";
import type * as lib_store_marks from "../lib/store/marks.js";
import type * as lib_store_matches from "../lib/store/matches.js";
import type * as lib_store_meetings from "../lib/store/meetings.js";
import type * as lib_store_performance from "../lib/store/performance.js";
import type * as lib_store_players from "../lib/store/players.js";
import type * as lib_store_results from "../lib/store/results.js";
import type * as lib_store_seasons from "../lib/store/seasons.js";
import type * as lib_store_viewers from "../lib/store/viewers.js";
import type * as lib_trackmania_nadeo from "../lib/trackmania/nadeo.js";
import type * as lib_validators from "../lib/validators.js";
import type * as lib_wait from "../lib/wait.js";
import type * as lib_world_events from "../lib/world/events.js";
import type * as lib_world_light from "../lib/world/light.js";
import type * as lib_world_people from "../lib/world/people.js";
import type * as lib_world_snapshot from "../lib/world/snapshot.js";
import type * as lichess from "../lichess.js";
import type * as lolesports from "../lolesports.js";
import type * as looks from "../looks.js";
import type * as meetings from "../meetings.js";
import type * as nadeo from "../nadeo.js";
import type * as nadeoHistory from "../nadeoHistory.js";
import type * as opendota from "../opendota.js";
import type * as pandascore from "../pandascore.js";
import type * as performance from "../performance.js";
import type * as performanceNode from "../performanceNode.js";
import type * as photoColours from "../photoColours.js";
import type * as photoColoursRead from "../photoColoursRead.js";
import type * as ratings from "../ratings.js";
import type * as ratingsNode from "../ratingsNode.js";
import type * as repair from "../repair.js";
import type * as results from "../results.js";
import type * as rocket from "../rocket.js";
import type * as rosters from "../rosters.js";
import type * as sample from "../sample.js";
import type * as seasons from "../seasons.js";
import type * as seo from "../seo.js";
import type * as seoAnnounce from "../seoAnnounce.js";
import type * as seoHttp from "../seoHttp.js";
import type * as share from "../share.js";
import type * as shareRender from "../shareRender.js";
import type * as squads from "../squads.js";
import type * as startgg from "../startgg.js";
import type * as valve from "../valve.js";
import type * as viewers from "../viewers.js";
import type * as watchLater from "../watchLater.js";
import type * as wikidata from "../wikidata.js";
import type * as wikipedia from "../wikipedia.js";
import type * as world from "../world.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  alerts: typeof alerts;
  backfill: typeof backfill;
  ballchasing: typeof ballchasing;
  calendars: typeof calendars;
  calibration: typeof calibration;
  changes: typeof changes;
  chessLive: typeof chessLive;
  clerk: typeof clerk;
  clientErrors: typeof clientErrors;
  crons: typeof crons;
  fide: typeof fide;
  fixtures: typeof fixtures;
  follows: typeof follows;
  forecasts: typeof forecasts;
  grid: typeof grid;
  health: typeof health;
  history: typeof history;
  hosted: typeof hosted;
  http: typeof http;
  ingest: typeof ingest;
  leaguepedia: typeof leaguepedia;
  "lib/agent": typeof lib_agent;
  "lib/alerts/check": typeof lib_alerts_check;
  "lib/alerts/messages": typeof lib_alerts_messages;
  "lib/alerts/moves": typeof lib_alerts_moves;
  "lib/alerts/push": typeof lib_alerts_push;
  "lib/alerts/reader": typeof lib_alerts_reader;
  "lib/alerts/switches": typeof lib_alerts_switches;
  "lib/alerts/words": typeof lib_alerts_words;
  "lib/caller": typeof lib_caller;
  "lib/chess/dropped": typeof lib_chess_dropped;
  "lib/chess/faces": typeof lib_chess_faces;
  "lib/chess/hand": typeof lib_chess_hand;
  "lib/chess/lichess": typeof lib_chess_lichess;
  "lib/chess/live": typeof lib_chess_live;
  "lib/chess/looks": typeof lib_chess_looks;
  "lib/chess/picks": typeof lib_chess_picks;
  "lib/chess/store": typeof lib_chess_store;
  "lib/chess/turn": typeof lib_chess_turn;
  "lib/compare": typeof lib_compare;
  "lib/digests": typeof lib_digests;
  "lib/ratings/forecasts": typeof lib_ratings_forecasts;
  "lib/ratings/leagues": typeof lib_ratings_leagues;
  "lib/ratings/progress": typeof lib_ratings_progress;
  "lib/ratings/rows": typeof lib_ratings_rows;
  "lib/ratings/walk": typeof lib_ratings_walk;
  "lib/rosters/squads": typeof lib_rosters_squads;
  "lib/rows": typeof lib_rows;
  "lib/share/assets": typeof lib_share_assets;
  "lib/share/card": typeof lib_share_card;
  "lib/share/draw": typeof lib_share_draw;
  "lib/share/pictures": typeof lib_share_pictures;
  "lib/share/sky": typeof lib_share_sky;
  "lib/sources/league": typeof lib_sources_league;
  "lib/sources/leaguepedia": typeof lib_sources_leaguepedia;
  "lib/sources/pandascore": typeof lib_sources_pandascore;
  "lib/store/changes": typeof lib_store_changes;
  "lib/store/events": typeof lib_store_events;
  "lib/store/fixtures": typeof lib_store_fixtures;
  "lib/store/hosted": typeof lib_store_hosted;
  "lib/store/lineups": typeof lib_store_lineups;
  "lib/store/looks": typeof lib_store_looks;
  "lib/store/marks": typeof lib_store_marks;
  "lib/store/matches": typeof lib_store_matches;
  "lib/store/meetings": typeof lib_store_meetings;
  "lib/store/performance": typeof lib_store_performance;
  "lib/store/players": typeof lib_store_players;
  "lib/store/results": typeof lib_store_results;
  "lib/store/seasons": typeof lib_store_seasons;
  "lib/store/viewers": typeof lib_store_viewers;
  "lib/trackmania/nadeo": typeof lib_trackmania_nadeo;
  "lib/validators": typeof lib_validators;
  "lib/wait": typeof lib_wait;
  "lib/world/events": typeof lib_world_events;
  "lib/world/light": typeof lib_world_light;
  "lib/world/people": typeof lib_world_people;
  "lib/world/snapshot": typeof lib_world_snapshot;
  lichess: typeof lichess;
  lolesports: typeof lolesports;
  looks: typeof looks;
  meetings: typeof meetings;
  nadeo: typeof nadeo;
  nadeoHistory: typeof nadeoHistory;
  opendota: typeof opendota;
  pandascore: typeof pandascore;
  performance: typeof performance;
  performanceNode: typeof performanceNode;
  photoColours: typeof photoColours;
  photoColoursRead: typeof photoColoursRead;
  ratings: typeof ratings;
  ratingsNode: typeof ratingsNode;
  repair: typeof repair;
  results: typeof results;
  rocket: typeof rocket;
  rosters: typeof rosters;
  sample: typeof sample;
  seasons: typeof seasons;
  seo: typeof seo;
  seoAnnounce: typeof seoAnnounce;
  seoHttp: typeof seoHttp;
  share: typeof share;
  shareRender: typeof shareRender;
  squads: typeof squads;
  startgg: typeof startgg;
  valve: typeof valve;
  viewers: typeof viewers;
  watchLater: typeof watchLater;
  wikidata: typeof wikidata;
  wikipedia: typeof wikipedia;
  world: typeof world;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
