import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// All of these do nothing while the deployment is on sample data.

// Schedules are at most an hour old.
crons.interval("lichess broadcasts", { hours: 1 }, internal.lichess.sync, {});
// PandaScore's allowance (1,000 requests) is counted per clock hour, and the games' schedules
// come first: at two past, before the history (:35) and the live refresh have spent it. Run at
// whatever minute the interval fell on, the League and Rocket League runs were refused every hour.
crons.cron("pandascore", "2 * * * *", internal.pandascore.syncAll, {});

// PandaScore's history, a few hundred requests an hour until all of it is in. First every
// finished series of every year (`backfill.run`, HISTORY-PLAN.md phase 1, about eleven hours);
// once that is done, or switched off (`KIMING_BACKFILL=off`), the same slot reads every edition
// that is over, whole, this year first and the top tier first (`pandascore.history`, phase 2).
// At a set minute, so that it does not begin together with the jobs above.
crons.cron("pandascore history", "35 * * * *", internal.backfill.run, {});

// Trackmania's official cups (Cup of the Day, Cup of the Week, the Elite Cup) from Nadeo's own
// services, at twenty past, when the evening cup's knockout has just begun (`nadeo.ts`).
crons.cron("trackmania cups", "20 * * * *", internal.nadeo.sync, {});

// Every cup since 2020 for the drivers' rating, the latest first: at most 300 Nadeo requests a
// run while the history is read (about four days), then a few a day (`nadeoHistory.ts`).
crons.cron("trackmania history", "45 * * * *", internal.nadeoHistory.step, {});

// Chess events the hourly look does not follow: the broadcasts of the last weeks and those
// under way, a few each hour, and only while no round is being played (`lichess.breadth`).
crons.cron("chess breadth", "50 * * * *", internal.lichess.breadth, {});

// The rounds of lower-tier chess events while they are played: the pairings as a round
// begins, its results once it is over, never the moves (`lichess.minor`).
crons.interval("chess lower tiers", { minutes: 10 }, internal.lichess.minor, {});

// Finished League games that still lack what happened in them are filled in. Every three
// hours: it looks through five days of matches, and the games under way are followed apart.
crons.interval("league detail", { hours: 3 }, internal.lolesports.enrich, {});

// Riot's official record of League series, from GRID: the start times, and each series once
// it is over (`grid.ts`). At a minute of its own, apart from the hourly jobs above.
crons.cron("league official", "10 * * * *", internal.grid.sync, {});

// And the draft and every player's line of those games, once the wiki has them.
crons.interval("league lines", { hours: 6 }, internal.leaguepedia.enrich, {});

// The heroes, the draft and every player's line of the Dota 2 games of tiers S to B that are
// over, from OpenDota: ten to forty requests a run, of its 3,000 a day (`opendota.ts`).
crons.cron("dota lines", "25 */3 * * *", internal.opendota.enrich, {});

// A live match is at most thirty seconds behind while someone is looking: once a minute, if
// anything is on or due, the sources are asked now and again half a minute later; while nobody
// is, every fifth minute (`ingest.tick`, `viewers.ts`). At the turn of each minute, not at an
// interval that drifts, so that no fifth minute is missed. The same minute sends the alerts to
// the phones of whoever follows a match about to begin, begun or over (`alerts.check`).
crons.cron("live", "* * * * *", internal.ingest.tick, {});

// League events that are over get their final places and what each paid, once each.
crons.interval("league places", { hours: 24 }, internal.leaguepedia.places, {});

// How two teams about to meet have done against each other before.
crons.interval("head to head", { hours: 3 }, internal.meetings.sync, {});

// The map and the score of every game of a Counter-Strike Major, from its Wikipedia article.
crons.interval("major maps", { hours: 3 }, internal.wikipedia.sync, {});

// Counter-Strike's world ranking, which Valve publishes about once a month.
crons.interval("valve ranking", { hours: 24 }, internal.valve.sync, {});

// Roster history: Leaguepedia's dated joins and leaves (at most five requests), then the
// history of every team whose line-ups changed that day, and its moves (`rosters.ts`).
crons.cron("rosters", "20 4 * * *", internal.rosters.daily, {});

// Since when each League player has been in their team, once per team.
crons.interval("league tenures", { hours: 24 }, internal.leaguepedia.tenures, {});

// Chess players new to the store are looked up for a picture, once each.
crons.interval("chess faces", { hours: 6 }, internal.lichess.faces, {});

// FIDE's top chess players by standard, rapid and blitz rating, each asked of Lichess's list of
// FIDE players: about 600 requests, one a second, in turns between the other chess jobs
// (`fide.ts`). On the third, once Lichess has read the lists FIDE publishes on the first.
crons.cron("fide top", "0 6 3 * *", internal.fide.refresh, {});

// Kiming's live chess tables put together afresh (`chessLive.rebuild`): whoever went inactive
// leaves them, FIDE's new lists start the controls Kiming has no list in. About 1,050 reads and
// one write; the ratings themselves move as games end, not here.
crons.cron("chess live tables", "40 4 * * *", internal.chessLive.rebuild, {});

// Rounds of chess events that the hourly look missed, or that the store has lost, are read again.
crons.interval("chess backfill", { hours: 6 }, internal.lichess.backfill, {});

// Finished series for Kiming's own ratings: two years back at first, a little each hour, then
// only what is new (`ratings.ts`). The years before come from `backfill.run`.
crons.interval("results", { hours: 1 }, internal.ratings.backfill, {});

// Kiming's ratings, worked out afresh in Node (`ratingsNode.ts`): the strengths from the last two
// years of results, the player Elo from all of them; it reads only what changed since the day
// before.
crons.interval("ratings", { hours: 24 }, internal.ratingsNode.recompute, {});

// Once a month, Leaguepedia's team renames (three requests), by which League's ratings join a
// renamed team's two ids (`leaguepedia.renames`, RATINGS-V2.md §5.5).
crons.cron("league renames", "30 4 1 * *", internal.leaguepedia.renames, {});

// "How they played" of League and Dota 2 players over the last 12 months, once a day after the
// night's lines are in: the day's new maps and a copy in file storage are read, and only the
// players' rows that changed are written (`performanceNode.ts`).
crons.cron("player performance", "40 5 * * *", internal.performanceNode.recompute, {});

// Once a month, each team game's calibration slope over the last year of its kept chances
// (`calibration.ts`, RATINGS-V2.md §11.1): one read of a year's chances, six small rows.
crons.cron("rating calibration", "15 5 2 * *", internal.calibration.check, {});

// Which step of which season each event is, and who is listed at the international events
// and invited to a Major (`seasons.ts`): one Leaguepedia request, and three files once per Major.
crons.interval("seasons", { hours: 24 }, internal.seasons.sync, {});

// What the store says that cannot be right, written to the log once a day (`health.ts`).
crons.interval("health", { hours: 24 }, internal.health.log, {});

// Rocket League from start.gg: the RLCS open qualifiers and the largest community events, read
// once a day; between the daily runs `ingest.tick` and `rocket.ended` look again only while
// something is being played (`startgg.ts`).
crons.cron("rocket league brackets", "40 5 * * *", internal.startgg.daily, {});

// Every player's line of the Rocket League series Kiming shows, from the replays on
// ballchasing.com; also three hours after a Rocket League match has ended (`ballchasing.ts`).
crons.cron("rocket league lines", "10 7 * * *", internal.ballchasing.enrich, {});

// Pictures of players no other source has, from Wikidata and Wikimedia Commons (`wikidata.ts`).
crons.interval("player pictures", { hours: 24 }, internal.wikidata.pictures, {});

// The colour of each new picture of a player, for their signature (`photoColours.ts`).
crons.interval("picture colours", { hours: 24 }, internal.photoColoursRead.read, {});

// The sitemaps' lists: whatever is new since yesterday is added (`seo.index`). At an hour of
// its own, when little else runs.
crons.cron("sitemaps", "50 3 * * *", internal.seo.index, {});

// The search engines that listen for it are told once a day which pages are new or have
// changed (`seoAnnounce.ts`): one request.
crons.cron("page news", "10 4 * * *", internal.seoAnnounce.run, {});

// The pictures of shared pages, drawn before anyone shares them: the matches of the day and their
// events, the rankings, the seasons, what is followed and each rated game's best teams. Only
// those missing or out of date, eight at most a run, which is what keeps the room they take in
// the bucket small (`shareRender.ahead`); a page without one shows the standing one of its kind.
crons.cron("share pictures", "25 */4 * * *", internal.shareRender.ahead, {});
// Those no page names any more are forgotten; the bucket lets them go by itself.
crons.cron("old pictures", "35 4 * * *", internal.share.forget, {});

// The app's errors not seen for thirty days are let go (`clientErrors.prune`).
crons.cron("client errors", "45 3 * * *", internal.clientErrors.prune, {});

// The notes of what changed in the snapshot of the world, once no snapshot asks for them.
crons.cron("snapshot changes", "55 3 * * *", internal.changes.forget, {});

// The short rows of matches over for more than two weeks (`fixtures.ts`).
crons.cron("fixtures", "57 3 * * *", internal.fixtures.forget, {});

// A deployment nobody watches need not wake every minute (README, "Backend"): read as the code is
// pushed, so a change of it takes the next push.
export default process.env.KIMING_JOBS === "off" ? cronJobs() : crons;
