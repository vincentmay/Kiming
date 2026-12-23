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
import type * as lib_calendars from "../lib/calendars.js";
import type * as lib_caller from "../lib/caller.js";
import type * as lib_chess_dropped from "../lib/chess/dropped.js";
import type * as lib_chess_faces from "../lib/chess/faces.js";
import type * as lib_chess_fide from "../lib/chess/fide.js";
import type * as lib_chess_hand from "../lib/chess/hand.js";
import type * as lib_chess_lichess from "../lib/chess/lichess.js";
import type * as lib_chess_live from "../lib/chess/live.js";
import type * as lib_chess_looks from "../lib/chess/looks.js";
import type * as lib_chess_picks from "../lib/chess/picks.js";
import type * as lib_chess_store from "../lib/chess/store.js";
import type * as lib_chess_turn from "../lib/chess/turn.js";
import type * as lib_compare from "../lib/compare.js";
import type * as lib_digests from "../lib/digests.js";
import type * as lib_league_champions from "../lib/league/champions.js";
import type * as lib_league_leaguepedia from "../lib/league/leaguepedia.js";
import type * as lib_league_live from "../lib/league/live.js";
import type * as lib_pandascore_backfill from "../lib/pandascore/backfill.js";
import type * as lib_pandascore_editions from "../lib/pandascore/editions.js";
import type * as lib_pandascore_meetings from "../lib/pandascore/meetings.js";
import type * as lib_pandascore_requests from "../lib/pandascore/requests.js";
import type * as lib_pandascore_results from "../lib/pandascore/results.js";
import type * as lib_pandascore_years from "../lib/pandascore/years.js";
import type * as lib_ratings_forecasts from "../lib/ratings/forecasts.js";
import type * as lib_ratings_leagues from "../lib/ratings/leagues.js";
import type * as lib_ratings_progress from "../lib/ratings/progress.js";
import type * as lib_ratings_rows from "../lib/ratings/rows.js";
import type * as lib_ratings_walk from "../lib/ratings/walk.js";
import type * as lib_rosters_careers from "../lib/rosters/careers.js";
import type * as lib_rosters_history from "../lib/rosters/history.js";
import type * as lib_rosters_read from "../lib/rosters/read.js";
import type * as lib_rosters_squads from "../lib/rosters/squads.js";
import type * as lib_rosters_wiki from "../lib/rosters/wiki.js";
import type * as lib_rows from "../lib/rows.js";
import type * as lib_seasons_orgs from "../lib/seasons/orgs.js";
import type * as lib_seasons_part from "../lib/seasons/part.js";
import type * as lib_seasons_wikidata from "../lib/seasons/wikidata.js";
import type * as lib_seo_ahead from "../lib/seo/ahead.js";
import type * as lib_seo_answer from "../lib/seo/answer.js";
import type * as lib_seo_event from "../lib/seo/event.js";
import type * as lib_seo_front from "../lib/seo/front.js";
import type * as lib_seo_lists from "../lib/seo/lists.js";
import type * as lib_seo_match from "../lib/seo/match.js";
import type * as lib_seo_now from "../lib/seo/now.js";
import type * as lib_seo_org from "../lib/seo/org.js";
import type * as lib_seo_pages from "../lib/seo/pages.js";
import type * as lib_seo_player from "../lib/seo/player.js";
import type * as lib_seo_ranking from "../lib/seo/ranking.js";
import type * as lib_seo_season from "../lib/seo/season.js";
import type * as lib_seo_site from "../lib/seo/site.js";
import type * as lib_seo_team from "../lib/seo/team.js";
import type * as lib_share_assets from "../lib/share/assets.js";
import type * as lib_share_card from "../lib/share/card.js";
import type * as lib_share_draw from "../lib/share/draw.js";
import type * as lib_share_duelCard from "../lib/share/duelCard.js";
import type * as lib_share_eventCard from "../lib/share/eventCard.js";
import type * as lib_share_face from "../lib/share/face.js";
import type * as lib_share_matchCard from "../lib/share/matchCard.js";
import type * as lib_share_orgCard from "../lib/share/orgCard.js";
import type * as lib_share_pictures from "../lib/share/pictures.js";
import type * as lib_share_rankingCard from "../lib/share/rankingCard.js";
import type * as lib_share_reader from "../lib/share/reader.js";
import type * as lib_share_seasonCard from "../lib/share/seasonCard.js";
import type * as lib_share_sideCard from "../lib/share/sideCard.js";
import type * as lib_share_sky from "../lib/share/sky.js";
import type * as lib_share_types from "../lib/share/types.js";
import type * as lib_share_words from "../lib/share/words.js";
import type * as lib_startgg_events from "../lib/startgg/events.js";
import type * as lib_startgg_requests from "../lib/startgg/requests.js";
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
import type * as lib_store_put from "../lib/store/put.js";
import type * as lib_store_results from "../lib/store/results.js";
import type * as lib_store_viewers from "../lib/store/viewers.js";
import type * as lib_trackmania_cups from "../lib/trackmania/cups.js";
import type * as lib_trackmania_nadeo from "../lib/trackmania/nadeo.js";
import type * as lib_trackmania_pros from "../lib/trackmania/pros.js";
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
  "lib/calendars": typeof lib_calendars;
  "lib/caller": typeof lib_caller;
  "lib/chess/dropped": typeof lib_chess_dropped;
  "lib/chess/faces": typeof lib_chess_faces;
  "lib/chess/fide": typeof lib_chess_fide;
  "lib/chess/hand": typeof lib_chess_hand;
  "lib/chess/lichess": typeof lib_chess_lichess;
  "lib/chess/live": typeof lib_chess_live;
  "lib/chess/looks": typeof lib_chess_looks;
  "lib/chess/picks": typeof lib_chess_picks;
  "lib/chess/store": typeof lib_chess_store;
  "lib/chess/turn": typeof lib_chess_turn;
  "lib/compare": typeof lib_compare;
  "lib/digests": typeof lib_digests;
  "lib/league/champions": typeof lib_league_champions;
  "lib/league/leaguepedia": typeof lib_league_leaguepedia;
  "lib/league/live": typeof lib_league_live;
  "lib/pandascore/backfill": typeof lib_pandascore_backfill;
  "lib/pandascore/editions": typeof lib_pandascore_editions;
  "lib/pandascore/meetings": typeof lib_pandascore_meetings;
  "lib/pandascore/requests": typeof lib_pandascore_requests;
  "lib/pandascore/results": typeof lib_pandascore_results;
  "lib/pandascore/years": typeof lib_pandascore_years;
  "lib/ratings/forecasts": typeof lib_ratings_forecasts;
  "lib/ratings/leagues": typeof lib_ratings_leagues;
  "lib/ratings/progress": typeof lib_ratings_progress;
  "lib/ratings/rows": typeof lib_ratings_rows;
  "lib/ratings/walk": typeof lib_ratings_walk;
  "lib/rosters/careers": typeof lib_rosters_careers;
  "lib/rosters/history": typeof lib_rosters_history;
  "lib/rosters/read": typeof lib_rosters_read;
  "lib/rosters/squads": typeof lib_rosters_squads;
  "lib/rosters/wiki": typeof lib_rosters_wiki;
  "lib/rows": typeof lib_rows;
  "lib/seasons/orgs": typeof lib_seasons_orgs;
  "lib/seasons/part": typeof lib_seasons_part;
  "lib/seasons/wikidata": typeof lib_seasons_wikidata;
  "lib/seo/ahead": typeof lib_seo_ahead;
  "lib/seo/answer": typeof lib_seo_answer;
  "lib/seo/event": typeof lib_seo_event;
  "lib/seo/front": typeof lib_seo_front;
  "lib/seo/lists": typeof lib_seo_lists;
  "lib/seo/match": typeof lib_seo_match;
  "lib/seo/now": typeof lib_seo_now;
  "lib/seo/org": typeof lib_seo_org;
  "lib/seo/pages": typeof lib_seo_pages;
  "lib/seo/player": typeof lib_seo_player;
  "lib/seo/ranking": typeof lib_seo_ranking;
  "lib/seo/season": typeof lib_seo_season;
  "lib/seo/site": typeof lib_seo_site;
  "lib/seo/team": typeof lib_seo_team;
  "lib/share/assets": typeof lib_share_assets;
  "lib/share/card": typeof lib_share_card;
  "lib/share/draw": typeof lib_share_draw;
  "lib/share/duelCard": typeof lib_share_duelCard;
  "lib/share/eventCard": typeof lib_share_eventCard;
  "lib/share/face": typeof lib_share_face;
  "lib/share/matchCard": typeof lib_share_matchCard;
  "lib/share/orgCard": typeof lib_share_orgCard;
  "lib/share/pictures": typeof lib_share_pictures;
  "lib/share/rankingCard": typeof lib_share_rankingCard;
  "lib/share/reader": typeof lib_share_reader;
  "lib/share/seasonCard": typeof lib_share_seasonCard;
  "lib/share/sideCard": typeof lib_share_sideCard;
  "lib/share/sky": typeof lib_share_sky;
  "lib/share/types": typeof lib_share_types;
  "lib/share/words": typeof lib_share_words;
  "lib/startgg/events": typeof lib_startgg_events;
  "lib/startgg/requests": typeof lib_startgg_requests;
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
  "lib/store/put": typeof lib_store_put;
  "lib/store/results": typeof lib_store_results;
  "lib/store/viewers": typeof lib_store_viewers;
  "lib/trackmania/cups": typeof lib_trackmania_cups;
  "lib/trackmania/nadeo": typeof lib_trackmania_nadeo;
  "lib/trackmania/pros": typeof lib_trackmania_pros;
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
