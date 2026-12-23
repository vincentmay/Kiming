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
import type * as lib_caller from "../lib/caller.js";
import type * as lib_compare from "../lib/compare.js";
import type * as lib_digests from "../lib/digests.js";
import type * as lib_ratings_walk from "../lib/ratings/walk.js";
import type * as lib_rows from "../lib/rows.js";
import type * as lib_share_assets from "../lib/share/assets.js";
import type * as lib_share_card from "../lib/share/card.js";
import type * as lib_share_draw from "../lib/share/draw.js";
import type * as lib_share_sky from "../lib/share/sky.js";
import type * as lib_validators from "../lib/validators.js";
import type * as lib_wait from "../lib/wait.js";
import type * as lib_webpush from "../lib/webpush.js";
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
  "lib/caller": typeof lib_caller;
  "lib/compare": typeof lib_compare;
  "lib/digests": typeof lib_digests;
  "lib/ratings/walk": typeof lib_ratings_walk;
  "lib/rows": typeof lib_rows;
  "lib/share/assets": typeof lib_share_assets;
  "lib/share/card": typeof lib_share_card;
  "lib/share/draw": typeof lib_share_draw;
  "lib/share/sky": typeof lib_share_sky;
  "lib/validators": typeof lib_validators;
  "lib/wait": typeof lib_wait;
  "lib/webpush": typeof lib_webpush;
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
