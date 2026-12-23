# Data sources

Written on 2026-11-16 and kept current since (last on 2026-11-30). Each source in use has its own
section; the rest are assessed below with what each would add and what it costs. Prices and terms
were read on the day a section names, from the pages named; where a page could not be read, that
is said.

Every adapter maps into the canonical model and records where a fact came from (`Provenance`), so
a source can be swapped for another without touching a screen. The screens only ever read
Bearing's own store.

## What runs today

| Game              | Source                                                       | What Bearing gets                                                                                                                                                                                                                                                                                                                                                              | What it does not get                                                                                                       |
| ----------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Chess             | Lichess broadcasts, Lumbra's Gigabase                        | Events, rounds, pairings, results, the position and clocks of games in progress, players with title, rating, federation; every broadcast game since 2020 from the monthly archive; from Lumbra's Gigabase the over-the-board games before and beside them (CC BY-NC)                                                                                                           | Organiser, prize money, a format Bearing can draw (only "round robin" when named)                                          |
| Counter-Strike 2  | PandaScore, free, Valve's standings, and Wikipedia           | Events with stages, every match with its series score and the winner of each map, bracket links, teams, players, prize; the world ranking with points and places gained; lineups dated to their first counted match; for Majors, every map's name and score                                                                                                                    | Map names and scores outside the Majors, rounds, player statistics, when a player joined                                   |
| League of Legends | PandaScore, free, the lolesports feed, Leaguepedia, and GRID | The same, the length of each game, from the feed what happened inside it (kills, towers, dragons and barons by the minute, during the game and afterwards, the gold lead, players' lines while it is played), from Leaguepedia every game's picks, bans and player lines once it is over, rosters with contracts and careers, and from GRID Riot's official record of a series | Little: games before the recent years one by one                                                                           |
| Rocket League     | PandaScore, free, start.gg, and ballchasing.com              | The same as Counter-Strike; from start.gg the open qualifiers and each game's goals; from ballchasing every player's line where fans uploaded the replays                                                                                                                                                                                                                      | Goals and lines for events start.gg does not run and replays nobody uploaded; when a player joined                         |
| Valorant          | PandaScore, free (since 2026-11-30)                          | Events with stages, every match with its series score and the winner of each map, brackets, teams, players, prize                                                                                                                                                                                                                                                              | Map names, rounds, player lines (GRID's official record of them is built and switched off: below)                          |
| Dota 2            | PandaScore, free, and OpenDota (since 2026-11-30)            | The same as Valorant; from OpenDota, for tiers S to B, each finished game's draft (picks and bans), every player's hero, kills, deaths, assists, net worth, last hits and damage, each side's kills and the length                                                                                                                                                             | The course of a game while it is played; positions                                                                         |
| Rainbow Six Siege | PandaScore, free (since 2026-11-30)                          | The same as Valorant                                                                                                                                                                                                                                                                                                                                                           | Map names, rounds, player lines: no free source has them (siege.gg has no API; Liquipedia refused Kiming)                  |
| Trackmania        | Nadeo's own services (Meet API)                              | Cup of the Day and Cup of the Week (the Elite Cup's qualifiers): the qualifier's 64 fastest with their times, Division 1's finishing order, the track, drivers' countries                                                                                                                                                                                                      | Display names (only through Trackmania's OAuth API), the lower divisions, the round-by-round of a knockout, the LAN events |

Team colours come from no source. The well-known ones are kept by hand in
`packages/domain/src/sources/colors.ts`; a team that is not listed is drawn in ink.

How often: schedules every hour; anything live or due every thirty seconds while someone has
Kiming open, every five minutes while nobody has, and only then;
League games that are over and still lack their detail every half hour, three games a run. Which
events: Lichess broadcasts of tier 4 and 5 (up to five at once, the top tier first); PandaScore
tiers S, A and B (up to ten editions per game; five for Valorant, Dota 2 and Siege, whose tiers C
and D are not followed). Nothing is removed once it is over (since
2026-11-28, the owner's decision): screens read the events of the last sixty days at once, and an
older event, team or player when a page asks for it.

Because of the gaps in the right-hand column, a Counter-Strike map outside the Majors shows who
won it and nothing more, where the sample shows every round. League is the one team game whose
full form of section 5 of the requirements is drawn from real data. For the others the data is in
paid plans the owner has ruled out, or in Liquipedia (both below).

## Lichess

- Access: open, no key. [API](https://lichess.org/api#tag/Broadcasts).
- Etiquette: one request at a time; on "too many requests" stop for a full minute. All of
  Bearing's chess jobs keep to both together: one has the turn at any moment, and a refusal
  quiets them all for seventy seconds. A look at a round under way is three requests (it was
  nine, which was refused for minutes at a time).
- A game being played is not followed by asking again and again. The browser listens to
  `/api/stream/broadcast/round/<id>.pgn`, which sends every game of the round once and then
  each game again whenever a move is made in it; Lichess asks for exactly this. An address
  may hold two such lines at once; a third window reads the round whole every twelve seconds.
- `/api/cloud-eval?fen=…`: the judgements Lichess's users' engines have already worked out,
  from White's side. Asked from the browser for the position on the board, before Stockfish
  is started.
- Each event is looked at when its next round is due, not only once an hour: pairings are
  often published only as a round begins.
- A round says what a win and a draw count for where that is not one and a half
  (`customScoring`); Bearing counts a match's games by it.
- Lichess sometimes sets a round's games up anew under new names. The games under the old
  names are removed from the store when the round is read.
- Since 2026-11-29: a broadcast's own picture (`tour.image`, on Lichess's picture host) is the
  event's mark, and its time control is kept (`timeControl`): the organiser's words
  (`info.tc`, "90 min + 30 sec / move"), FIDE's class (`info.fideTC`: standard, rapid,
  blitz; as the broadcaster set it, sometimes wrongly) and the clock most of the written games
  were played with (`[TimeControl "5400+30"]`). No request more.
- Tiers, since 2026-11-29 (`chessTier`): Lichess's tier 5 is A and 4 is B; S only for the
  elite events by name (the world title and its cycle, Candidates, Grand Swiss, Tata Steel,
  Norway Chess, Sinquefield, the Olympiad, the World Cup, the Grand Chess Tour, Freestyle,
  the Esports World Cup, the World Rapid and Blitz); women's events at most A; a side event
  (junior, under 18, amateurs, challengers, a company cup, rapidplay…) or an age group's a
  tier below. A part of a larger event still takes the larger event's tier from Lichess first.
- Cost: none. Nothing to buy.

## PandaScore

Read from [the pricing page](https://pandascore.co/pricing) and
[the plan reference](https://developers.pandascore.co/docs/plan-reference.md).

| Plan                           | Price                           | Adds                                                                                                                   |
| ------------------------------ | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Schedules, results and context | free, 1,000 requests an hour    | What Bearing uses now                                                                                                  |
| Historical and post-match      | from 400 € per game per month   | After a game: detailed per-game data and statistics of players and teams. 10,000 requests an hour                      |
| Live Basic                     | from 1,000 € per game per month | During a game, for League and Counter-Strike only: scores in step with the stream, and frames and events of past games |
| Live Pro                       | on request                      | A play-by-play feed of every event                                                                                     |

What paying would change in Bearing:

- **Historical** would fill in map names, map scores and player lines after each map or game. It
  would not make anything live.
- **Live Basic** is the one that would bring back the full forms: every Counter-Strike round as
  it is won, and League objectives on the game clock. It exists for League and Counter-Strike
  only. For Rocket League no plan has goals.
- For two games that is 2,000 € a month and up. **Decided by the owner on 2026-11-16: no.**
  Bearing stays on the free plan; what the free plan lacks is to come from sources that cost
  nothing (the lolesports feed, Liquipedia, start.gg).

Each event's league has a mark (`league.image_url`), shown since 2026-11-16, and each match
a list of where it is shown (`streams_list`), of which the organiser's English broadcast is
linked.

The free plan also answers `/teams/<id>/matches` with every finished series of a team, back
through the years (621 for Vitality on 2026-11-16). Bearing reads up to three hundred of one
team's for a pair of teams about to meet, keeps the series between the two as their
head-to-head, and asks again after three days. The first hundred of each team are also kept
as that team's own history, which its page shows below the matches the store still has.

Terms that matter ([terms](https://pandascore.co/terms), read 2026-11-28): the stats plans are for
uses that have nothing to do with betting, which fits; its data is shown only on Kiming's own site
(6.3); every page that shows it should say "Source: PandaScore" (6.4); data from a paid plan must
be deleted when the plan ends (6.5). The token lives on the Convex deployment as
`PANDASCORE_TOKEN`.

### How the hour's 1,000 requests are shared (since 2026-11-30)

The free plan allows 1,000 requests an hour and, since its version 2.63.0, 60 a minute. Valorant,
Dota 2 and Rainbow Six Siege were added on 2026-11-30. Checked that day on the free token (21
requests): `/valorant/`, `/dota2/` and `/r6siege/` answer for matches, editions (`series/past`),
stages (`tournaments`) and teams, and their matches carry each map's winner. Finished series
(PandaScore's matches) a year, counted with `per_page=1` and `X-Total`:

| Game              |  2025 | 2026 to 2026-11-30 | All years | Editions, all years |
| ----------------- | ----: | -----------------: | --------: | ------------------: |
| Valorant          | 3,376 |              3,157 |    18,947 |                 768 |
| Dota 2            | 4,130 |              3,586 |    41,693 |               1,893 |
| Rainbow Six Siege |   906 |              1,337 |     8,652 |                 294 |

An edition read whole costs about eight requests. What each job plans to spend in an hour
(`apps/web/convex/pandascore.ts`):

| Job                                                          | Before | Since 2026-11-30 |
| ------------------------------------------------------------ | -----: | ---------------: |
| Sync, tiers S–B, CS2, League, Rocket League (3 lists + 10)   |    250 |              250 |
| Sync, tiers C–D, the same three (4 editions each)            |     90 |               90 |
| Sync, tiers S–B, Valorant, Dota 2, Siege (3 lists + 5 each)  |      – |              130 |
| Refresh while live (two a minute, and the matches just over) |    130 |              140 |
| Ratings' results (`ratings.ts`, shared by all six games)     |    120 |              120 |
| Head to head (`meetings.ts`)                                 |     10 |               10 |
| History (none once 250 or fewer are left)                    |    350 |              210 |
| **Planned**                                                  |    950 |          **950** |

- The new games start small: five editions of tiers S to B each, none of tiers C and D, at most
  50 requests a game, a second apart, so that no game's run passes 60 a minute. They run after
  the first three, two, three and four minutes past the hourly run's start; the first three keep
  the moments and the share they had, so nothing they follow is read less often.
- The history gives way: 350 an hour became 210, so it reads about 40% fewer old editions an hour,
  and it still stops whenever PandaScore says 250 or fewer are left. The new games' own history
  (about 2,950 editions, some 24,000 requests) joins the queue, this year and the top tier first.
- The ratings' share of 120 is split between six games now. The three that are read up to date
  need one request each most hours, so the new ones get about 38 each until their two years
  (about 65, 77 and 23 pages) are in: two or three hours.
- Raise the new games to ten editions, or add their tiers C and D, only by taking as much from
  the history again.
- Since 2026-12-01 the history's slot (minute 35, 210 an hour) goes first to every finished
  series of every year (`backfill.ts`, HISTORY-PLAN.md §4.2a: about 2,210 requests, eleven
  hours), and only then back to the editions read whole. It stops while PandaScore says 300 or
  fewer are left. `KIMING_BACKFILL=off` hands the slot back at once; `KIMING_BACKFILL_BUDGET`
  sets its share (at most 400, which would put the hour's plan above 1,000: only with the live
  jobs quiet).

## The lolesports feed

The pages of lolesports.com read two addresses: a schedule (`esports-api.lolesports.com`), which
wants a key that the site itself sends to every visitor, and a feed of game states
(`feed.lolesports.com/livestats`), which wants nothing. The feed gives, for any instant of a game,
both teams' kills, towers, dragons, barons, inhibitors and gold. Bearing asks it once a minute of
game time and takes an objective to have fallen between the two looks where its count went up.

- What it is used for: only what happened inside a League game. Schedule, teams and results stay
  with PandaScore; a game is matched to the feed by its two teams and its day.
- **Standing: unofficial, and that is settled, not open.** Riot publishes no documentation and no
  terms for these addresses; they are not part of the developer portal, whose rules and keys cover
  the game's own API and say nothing of esports data. No page was found that allows this use and
  none that forbids it. Others describe the feed the same way: undocumented, unsupported, able to
  change without notice. Riot's general policy for fan projects ("Legal Jibber Jabber") allows
  free, non-commercial community work with its material, which is the nearest thing to a footing.
- What follows from that: it is fine for a private and non-commercial Bearing, it can break on any
  day, and it is not something to earn money on. A paid Bearing would need Riot's word or a paid
  feed. Asking is free: the developer portal takes product registrations and has a support form.
- It is one switch. The key is the deployment variable `LOLESPORTS_KEY`; without it nothing is
  asked and League falls back to what PandaScore gives. The match page names the feed as a source.

## GRID: Riot's official League data (Open Access)

Added 2026-11-28. Riot opened its official League and VALORANT esports data to the community on
12 November 2026, served by GRID ([Riot Open Access](https://grid.gg/riot-open-access/)). The
owner registered; the key is the deployment variable `GRID_API_KEY`.

- What Open Access gives: Central Data (`api-op.grid.gg/central-data/graphql`: tournaments,
  series, teams) and Series State (`api-op.grid.gg/live-data-feed/series-state/graphql`: a series
  game by game), five minutes behind the game. File Download and the event stream are not part
  of it. Limits: 120 requests per series per hour on the portal; the older help pages say 20 a
  minute for Central Data and 6 a minute per series for Series State. Kiming keeps under all.
- What GRID is the record for, in League: the official start time and the result of a series,
  and what happened in a finished game (sides, kills, towers, dragons, barons, gold, length,
  draft, players' lines). It is matched to the matches PandaScore gives; nothing is made twice.
- What stays elsewhere: events, stages, brackets, teams and players with PandaScore; the game
  being played and the course of a game (what fell at which minute, the gold lead) with the
  lolesports feed; players identified by their page, roles and final places with Leaguepedia.
- Terms (version November 2026, [PDF](https://cdn.grid.gg/gridgg/terms_and_conditions.pdf)):
  shown in the product, yes (5.1); handed on raw or in bulk, by an API, feed or export, no (5.2);
  no betting (7.1), no AI training (8.3), non-commercial only. Every page that shows the data
  says "Official Riot Esports Data powered by GRID" with GRID's logo, that Kiming is not endorsed
  or sponsored by Riot Games or GRID (9.5, 9.6), and Riot's legal notice.
- How Kiming keeps to that: GRID's record is kept in a table of its own (`official`) and laid
  over the matches only on the page about one match and the page about one event, which carry
  the credit. The snapshot of the world at /world.json and the calendars are machine-readable
  and public, so they carry PandaScore's copy of the same facts and nothing of GRID's.
- Where GRID and PandaScore disagree (a start time, who won a game), the daily health report
  says so under "sources disagree".
- Cost: about 140 requests a day to GRID and 150 calls to Convex; no write to what the screens
  read (`convex/grid.ts`).
- **Valorant (built 2026-11-30, switched off).** The same "Two titles. One key" covers Valorant.
  With `GRID_VALORANT=on` the hourly run also lists Valorant's series (GRID's id of the title
  found once by its name), matches them to the Valorant matches PandaScore gave, and reads each
  finished one with a question of its own: each map's name and the rounds each team won, and
  every player's kills, deaths, assists and agent. It goes into the same `official` table
  (marked `game: "valorant"`), is shown only on the match and event pages, with the same credit
  "Official Riot Esports Data powered by GRID", and names the maps where PandaScore numbers them.
  About as many requests again as League's. **Not tried against GRID's real API**: the queries
  follow GRID's reference, and Valorant's map and round-score fields (`map { name }`, a team's
  `score`) and which Valorant tiers Open Access holds are unverified. Before switching it on:
  `npx convex run grid:probe '{"title":"valorant"}' --prod`.

## OpenDota (Dota 2)

Since 2026-11-30 (`convex/opendota.ts`, mapped by `packages/domain/src/sources/opendota.ts`).
[OpenDota](https://docs.opendota.com/) is an open-source project (MIT) that parses Valve's match
data. No key: 60 requests a minute and 3,000 a day (checked 2026-11-30:
`X-Rate-Limit-Remaining-Day: 2999`). No terms page was found beyond the API's own; it is named
as the source on every match page that shows what it gave (the match's `also`, linked).

- What it gives Kiming: for each finished Dota 2 game of tiers S to B, the heroes each side picked
  and banned, every player's hero, kills, deaths, assists, net worth, last hits and damage to
  heroes, each side's kills, who played Radiant, and the length.
- How a game is found: `/proMatches` lists every professional map, a hundred a page, newest
  first (about ten days a page in November 2026, amateur leagues without teams among them). A
  PandaScore series is matched to the maps of the same two teams whose first map began between
  two hours before and eight hours after the series was due, grouped by OpenDota's series id; it
  is filled in only if there are as many maps as the store has finished games and every map's
  winner agrees. Otherwise it is left alone. Then `/matches/{id}` once per map.
- When: every three hours (`dota lines`), for the series of the last four days that still lack
  their lines: two to five pages of the list, the heroes, and one request per map, at most 60 a
  run, 1.1 s apart; about 10 to 40 requests a run, under 400 a day. A 429 ends the run.
  `npx convex run opendota:enrich '{"days":30}'` fills in further back.
- Pictures: none are copied. A hero is kept by its name and the name its picture is filed under
  on Valve's servers (`antimage`); the page loads the picture from
  `cdn.cloudflare.steamstatic.com`, as League's champions come from Data Dragon.
- Not used: the course of a game (gold and experience leads by the minute, teamfights, the
  objectives' times) is in the same answer and could be drawn later; positions (OpenDota's
  `lane_role`) are guessed by OpenDota and not shown.
- Cost on Convex: one query a run and one write per series filled in.

## Nadeo (Trackmania)

Trackmania's own web services, documented by the community at webservices.openplanet.dev.
Kiming signs in with a service account the owner made (`NADEO_LOGIN`, `NADEO_PASSWORD`, set on
production only); without it the job does nothing. Requests carry the User-Agent
"Kiming esports schedule / https://kiming.vincentmay.com", go out one at a time and a second
apart (Nadeo's ceiling is about two a second in bursts), and the session is refreshed rather
than signed in again (`convex/nadeo.ts`, mapped by `packages/domain/src/sources/nadeo.ts`).

- **Which cups.** Cup of the Day (three a day; the evening one is tier B, the night and morning
  ones tier C and kept out of the shared snapshot) and Cup of the Week (tier B; tier A where its
  name says Elite Cup or Black, which is unconfirmed). Only the crossplay cup, not the
  platform-only copies. Of each: the qualifier's 64 fastest and Division 1. The other divisions
  (dozens a cup) are not read. The LAN events of 2026 (EWC, ENC) are not in these services.
- **When.** Once an hour at twenty past (`nadeo.sync`): two lists, then each cup whose Division 1
  has begun, at most four a run. The evening and weekly cups are read as their knockout begins
  and looked at every five minutes while it runs (`nadeo.refresh`, from `ingest.tick`, one
  request each); the others once, after they end. A cup is not read again once it is over and
  read. Older cups by hand: `nadeo:backfill`.
- **Names.** Nadeo's game services name nobody: the display-name endpoint of the core API was
  removed in September 2023. Names come only from Trackmania's OAuth API at api.trackmania.com,
  which needs an app registered there by a Ubisoft account (`TRACKMANIA_OAUTH_ID`,
  `TRACKMANIA_OAUTH_SECRET`; the job uses them where set). Without it a driver is called by the
  start of their account id ("Driver 3fa2c1").
- **Cost.** About 110 requests a day; on Convex one action an hour, one look every five minutes
  for an hour or so a day, and writes only of what changed (fingerprints in `digests`).
- **The professionals' events (since 2026-11-29).** The online events the professionals race
  are competitions on the same Meet API: the OverDrive League and its Major, TM Summit, the
  qualifiers of the Esports World Cup and of the Esports Nations Cup. Nadeo's own list of
  competitions is every community event, newest first, so they are found in trackmania.io's
  list of the notable ones (`trackmania.io/api/competitions/0`, one request an hour) by name
  (`PRO_EVENTS`), and read from Nadeo: the competition once, its rounds, each begun round's
  matches and each match's results until it is complete, at most 60 requests a run; an event
  is not read again once it is over and read. Each round is a stage and each match a field of
  drivers in their finishing order; Nadeo does not say how a round is raced, so no format is
  claimed. In a team event who raced for which team is not kept. Events that ended over 60
  days ago by hand: `npx convex run nadeo:pros '{"days":365}'`. The event's own mark is the
  competition's `logoUrl` (also for the cups, where Nadeo gives one).
- **Countries.** Nadeo's results carry a zone ("World|Europe|France|…") only now and then; on
  2026-11-29 none of the 252 drivers in the store had a country. A driver without one is looked
  up once on trackmania.io (`/api/player/<account>`, twenty an hour, two seconds apart, only
  drivers new to the store), and keeps the country when Nadeo writes them again without one.
- **trackmania.io's terms** ([openplanet.dev/tmio/api](https://openplanet.dev/tmio/api)): use
  allowed; a User-Agent that names the project; at most 40 requests a minute; cache; say so
  before any bulk use; credit "Powered by Trackmania.io" wherever what it gave is shown. Kiming
  shows the countries it gave and the events it found: the Trackmania event page and player
  page should carry the credit.
- **Pictures of drivers: none.** Nadeo, trackmania.io and the OAuth API have no pictures of
  drivers. Wikidata has a handful by their Liquipedia page; the daily picture job asks.

## Valve's regional standings

[github.com/ValveSoftware/counter-strike_regional_standings](https://github.com/ValveSoftware/counter-strike_regional_standings).
Valve writes Counter-Strike's ranking there about once a month, on the first Monday so far, as
tables: place, points, team, roster.

- Access: public files, no key. The files are asked for by their likely names
  (`live/<year>/standings_global_<date>.md`), because GitHub rations the listing of a folder
  per address and a shared server runs out of it.
- Licence: the repository has no licence file. The ranking is a set of facts Valve publishes
  for everyone to see; no terms forbid showing it. Not checked beyond that.
- How it is used: once a day. The top sixty are kept; a team Bearing has is linked, the others
  are shown by name. Places gained are against the ranking before.
- Since 2026-11-28 the lineup files of the ranked teams are read when a new ranking is out:
  they list every counted match with its day and the five who played it, which dates when each
  player began playing in a lineup (a day played, not a signing).
- Not used yet, and there: the regional rankings, and each team's winnings.

## Wikipedia, for the Counter-Strike Majors

Since 2026-11-28 (`convex/wikipedia.ts`): the article of each Major that has begun is found once
by its name and read every three hours while the event goes on, and once a day after it ends.
Each `{{Esports match}}` template gives a map's name and its score in rounds; they are written
into the matches the store has where the two agree on who won (34 of 34 did when first checked).
An article that has not changed causes no write. No key. Licence CC BY-SA 4.0, credited.
Outside the Majors Wikipedia rarely has maps.

## start.gg (Rocket League)

Since 2026-11-29 (`convex/startgg.ts`), when the deployment has `STARTGG_TOKEN`. Once a day the
Rocket League tournaments around now are listed and the ones worth following read whole: an
event PandaScore already has gets each game's goals added; one it lacks (the RLCS open
qualifiers, big community events) is made from start.gg as tier C or D. While such an event is
on, its changed sets are asked for every five to fifteen minutes. At most eighty requests a
minute are allowed; Kiming asks one at a time, 0.8 s apart, and hands on only what changed. The
licence, as quoted in a search result (the full text could not be read by program), allows using
the data to run a website and forbids using it for advertising.

Since 2026-11-30 only events played three against three in the usual mode are followed: the first
event made from start.gg (2026-11-28) was a Heatseeker cup played one against one, its 32
"teams" single players. Once a followed event is over its finished sets are also kept in
`results` (`source: "start.gg"`), with each entrant's players read once (one request per fifty
entrants): an entrant counts as a PandaScore team only by the same name and two of that team's
players, else by its own players; an event PandaScore has gives only the phases PandaScore has
none of. The ratings count them since 2026-12-15 (`STARTGG_RATINGS=on`), after a backtest with
start.gg's own data (docs/research/RATINGS.md §15.6); `startgg:history` reads the RLCS events of
a stretch of the past, once, by hand.

## ballchasing.com (Rocket League)

Since 2026-11-29 (`convex/ballchasing.ts`), when the deployment has `BALLCHASING_KEY`. Fans upload
replays; for each finished series of tiers S to B that lacks its lines, Kiming looks for a group
that names both teams around its day and reads each game's replay, only where the replays tell
the same story as Kiming (as many games, each won by the same team). It keeps goals, assists,
saves, shots, score, boost and demolitions per player. API use is allowed since 2026-11-18; the
terms ask that the archive is read through the API and not copied, so only the series Kiming
shows are looked for and only the lines a page shows are kept. Allowance: two requests a second,
500 lists and 1,000 replays an hour; Kiming asks one at a time.

## Wikidata and Wikimedia Commons

Pictures of players no other source has (`convex/wikidata.ts`): chess players by their FIDE
number, others by their Liquipedia page. Once a day, each player asked about once; each picture is
shown with who took it and its licence. Wikidata is CC0; Commons pictures are freely licensed,
file by file. The daily job reads the store in the order players came into it, about 3,000 chess
players a day, so a well-known player can wait weeks (Hikaru Nakamura had no picture on
2026-12-01); the chess people of note get theirs at once from the importer's people step (below,
"Wikidata's chess people").

## Broadcasts and recordings

Researched on 2026-11-29. The rule: **a "watch again" link is a recording or a page that keeps
showing the match, never a channel**, because a channel shows something else by the time anyone
looks. Where there is no recording, nothing is offered.

| Source                                                    | Live broadcasts                                                                                            | Recordings                                                                                                                                           | What Kiming uses                                                                                        |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| PandaScore (free)                                         | `streams_list[]`: `raw_url`, `embed_url`, `language`, `main`, `official` (the main one is always official) | None as a field. A YouTube `raw_url` is one video, which YouTube keeps after the broadcast, so it stands as the recording                            | Every entry, as `Match.streams`                                                                         |
| lolesports feed                                           | `getEventDetails` → `streams[]` while live                                                                 | **Yes**: `match.games[].vods[]` with provider (YouTube, Twitch, AfreecaTV/SOOP), video id, language, and where the game starts and ends in the video | Each game's recordings in every language, from where the game begins. Live streams come from PandaScore |
| start.gg                                                  | `Set.stream` (name and platform); `Tournament.streams`                                                     | `Set.vodUrl`: free text the organiser enters, for the whole set                                                                                      | Twitch set streams; `vodUrl` on game 1 when it is a video, not a channel                                |
| Lichess broadcasts                                        | No stream field in the public API                                                                          | Each game's own page is its permanent replay                                                                                                         | The game's page as its stream and its recording                                                         |
| Nadeo, trackmania.io, GRID, Valve, Wikipedia, ballchasing | Nothing Kiming reads                                                                                       | Nothing (ballchasing has replay files, not video)                                                                                                    | Nothing                                                                                                 |

Checked on real answers: the Worlds 2026 final had 16 recordings a game on lolesports (YouTube
for most languages, Twitch for Hungarian, SOOP for Korean); some have no start offset (the video
starts at its beginning), a game that was not needed has none, and they appear some hours after
the match.

Not added, because each needs a new credential the owner would have to make: Twitch Helix
(`/helix/videos?type=archive`, a channel's past broadcasts, from which a recording and its offset
could be worked out) and the YouTube Data API (to confirm a video still exists; 10,000 units a
day free). Nothing built needs either.

**Watching inside the app.** A player is put in the page only when the viewer taps; until then
nothing of another site loads and no third-party cookie is set. One player keeps going while the
viewer browses (`WatchDock` in `apps/web/src/parts/streams/streams.tsx`): inline on the match's page, in
a dock above the tab bar elsewhere. Moving between the two reloads the player.

| Platform                    | Embed                                                                              | Rules that matter                                                                                                              | In Kiming                                                            |
| --------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| YouTube                     | `youtube-nocookie.com/embed/<id>?playsinline=1&start=<s>`                          | At least 200 × 200 px; nothing over the player or its controls; one autoplaying player at most; the Referer must reach YouTube | Live videos and recordings, from the game's start, inline on iPhone  |
| Twitch                      | `player.twitch.tv/?channel=<name>` or `?video=v<id>&time=…`, with `&parent=<host>` | **At least 400 × 300 px**; `parent` must name the host (Kiming passes `location.hostname`); mobile browsers never autoplay     | Only where the player can be 400 px wide; otherwise opened on Twitch |
| Kick                        | `player.kick.com/<channel>`                                                        | None published beyond the help article                                                                                         | Live channels                                                        |
| SOOP, Huya, Douyu, Bilibili | No documented embed                                                                | —                                                                                                                              | Opened on their own sites                                            |
| Lichess                     | `lichess.org/embed/broadcast/...`                                                  | —                                                                                                                              | Not used: Kiming draws the board itself                              |

- On an iPhone home-screen app, inline playback needs `playsinline=1` and the iframe's
  `allow="autoplay; fullscreen; picture-in-picture; encrypted-media"`; video never starts without
  a tap. Checked in Chrome at iPhone size, not yet on a real iPhone.
- Spoilers: Kiming never fetches or shows a recording's title or picture. The player itself shows
  the title before it starts; lolesports' titles name who played, not who won. With scores hidden,
  only game 1's recordings are offered, so the number of games played stays unsaid.
- Headers: `apps/web/public/_headers` needs no change. If a `Content-Security-Policy` with
  `frame-src` is ever added, it must allow `https://www.youtube-nocookie.com`,
  `https://player.twitch.tv` and `https://player.kick.com`; a `Referrer-Policy: no-referrer` would
  break YouTube's embeds.

## What Lichess's written games carry

The written games of a broadcast round (`/api/broadcast/round/<id>.pgn`) note beside every
move how an engine judges the position (`[%eval 0.17]`, `[%eval #-3]`) and the mover's clock
(`[%clk 1:30:10]`), and name the opening with its code. Bearing reads all of it since
2026-11-16; before, only the moves. Of forty games of one round, thirty-nine had judgements
and all had clocks.

The chess pieces are three sets as Lichess publishes them (`apps/web/public/chessmen`, with
who made each and under which licence): Maxime Chupin's (GPLv3 or later), Colin M.L.
Burnett's and Armando Hernandez Marroquin's Merida (both GPLv2 or later). The engine is
Stockfish 19 as stockfish.js builds it for the browser (GPLv3), and the rules are chessops
(GPLv3 or later). This project's licence can take all of them in.

## Lichess's list of FIDE players

`lichess.org/api/fide/player/<id>` and `...?q=<name>`, open and usable from any page.

- A photograph for most known players, with who took it and its licence (most are from
  Wikimedia Commons). Bearing asks once per player, a second apart, and credits the picture on
  the player's page. The picture itself is loaded from Lichess's own picture host.
- The search is asked by the viewer's own browser when they type three letters or more, so a
  player who is in no event can still be found; nothing of it is stored.
- Since 2026-11-29 a player Lichess had no picture of is asked again after sixty days: Lichess
  adds pictures all the time (Brandon Jacobson had none when first asked, and has one now).
  Most of the 1,117 chess players without a picture are untitled or FM/IM players of whom no
  free picture exists anywhere Kiming may read (Lichess, Wikidata, Commons); FIDE's own
  profile photos are only on its rating pages, which have no API.

### FIDE's top lists (since 2026-12-01)

The Rankings show for chess FIDE's top 100 by standard, rapid and blitz rating, a tab each,
standard first (`convex/fide.ts`). Until then the chess table ranked only the players of the events
at hand, so anyone not playing one (Hikaru Nakamura, on 2026-12-01) was missing from a table
called "FIDE rating". FIDE's own rating files are not read or stored (see the permission request
below): each candidate is asked of `lichess.org/api/fide/player/<id>`, which answers with all
three ratings at once, one request a second, in the turns the chess jobs share.

- **Who is asked.** Everyone with 2550 or more in any of the three last month, every chess player
  in the store with a FIDE rating of 2550 or more from an event (of any speed), and, on the first
  run or with `discover`, every grandmaster among the archive's search rows (`finds`). A
  candidate is kept by their best list, so a blitz specialist with a lower classical rating is
  not lost. Measured on 2026-12-01 with December's lists: 1,965 grandmasters asked, 1,936
  answered, 560 with 2550 or more somewhere (113 of them inactive), 271 with 2600 or more. The
  hundredth place came out at 2630 (standard) and 2613 (rapid, blitz). Every player of FIDE's own
  standard top 100 was among those asked.
- **Requests.** The first run about 2,000; each month after about 600 (last month's 560 and the
  store's newcomers). Forty a turn, fifteen seconds apart: about a quarter of an hour, longer
  while rounds are played (eight a turn then).
- **Inactive players.** Lichess says `inactive` only when FIDE counts a player inactive in every
  time control they are rated in. Those are left out of all three lists, as FIDE leaves the
  inactive out of its own. Inactivity in one list alone is not in the answer, so such players
  stay in, and each list says so in its line under the title. Against FIDE's own top 100 of
  December 2026 (read on ratings.fide.com to check, not stored): 6 of the standard list differ
  (Karjakin, Svidler, Tomashevsky, Ipatov, Vallejo Pons, Guseinov are inactive in classical
  alone; Grischuk, Kollars, Korobov, Dardha, Vokhidov and Xu Xiangyu are in FIDE's instead), and
  about 40 of the rapid and of the blitz list, where many strong players have not played for a
  year and FIDE's hundredth place is below 2500. Lichess knows the inactivity of each list
  (`FidePlayer.inactive` in lila) but does not give it in the API: a field there would make all
  three lists exact.
- **Kept.** One row of `fide` (`top`: the day, the 166 players once, three lists of id, place and
  rating, about 46 KB), one of who to watch next month (`watch`, about 560 numbers), and one for
  a refresh under way (`run`). The Rankings read `top` with one query (`fide:top`); the search
  engines' chess ranking page shows all three.
- **When.** Monthly, on the third at 06:00 UTC (cron "fide top"): FIDE publishes on the first,
  Lichess reads it every night at four (the lists of 2026-12-01 were there by 06:40 UTC that
  day). By hand: `npx convex run fide:refresh` (with `'{"discover": true}'` to go through the
  archive's grandmasters again, `'{"also": [<id>, ...]}'` to add players). The day shown is the
  day the lists were put together.
- **Database.** One write of the `run` row a turn and three rows at the end; once a month the
  store's chess players read by the discipline index, a page of 1,000 at a time; on the first
  run only, the whole of `finds` (about 42,600 rows), a page of 1,000 at a time.

### Kiming live chess ratings (built 2026-12-04, not deployed yet)

Kiming's own chess rating per time control (`convex/chessLive.ts`; the model is
`packages/domain/src/predict/chess-live.ts`, tested in `docs/research/RATINGS-V2.md` §8). No new
source: FIDE's ratings come from Lichess as above (the top lists, and each game's own FIDE
ratings in the broadcast), the results from the Lichess broadcasts the store already reads.

- **What counts.** A game over between two players with a FIDE id, with at least one FIDE rating
  in the game, not in an online event (event name with "online", "chess.com", "Titled Tuesday"
  or "Lichess Titled": FIDE does not rate those), and read within two weeks of being played.
  The name rule is the only test of "online"; Lichess has no field for it.
- **Rule.** K = 45, halved from 2400; FIDE's rating of the game's list is the base, and the
  change since resets when the base changes; rapid and blitz are half their own list and half
  the standard one, plus their own change. Active in a control: a game in it within 365 days, or
  on FIDE's current top list (above) within 45 days. Overall: standard 4/7, rapid 2/7, blitz 1/7
  of the active controls only.
- **Kept.** `chessLive`: one row per player (the three lists, the shown ratings for the
  indexes). `chessLiveTop`: one row with the four tables (top 120 kept, 100 shown) and their
  players' names.
- **When and what it costs.** A game over: two reads and two writes, plus one read and write of
  the tables per round read when a player of the tables played (about 1,200 of each on a day of
  the big events). Daily at 04:40 UTC (cron "chess live tables"): about 1,050 reads and one
  write, and about 170 reads and writes more on the day after FIDE's lists are new. The screens
  read the one row of tables, or one or two player rows.
- **FIDE's monthly archive** (ratings.fide.com/download, checked once on 2026-12-04: the standard
  list 12.9 MB as text, the three lists together 43–49 MB): not read. FIDE's terms forbid
  storing the lists without written permission, asked for below. Until then the live rating
  starts from the ratings Lichess gives.

## Lichess's broadcast archive: chess history (since 2026-11-30)

[database.lichess.org/#broadcasts](https://database.lichess.org/#broadcasts): every broadcast
game since January 2020, one file a month (PGN, zstd), published early the next month with
`sha256sums.txt`. **CC BY-SA 4.0**, not CC0 like the rest of Lichess's database: every file
Kiming serves from it carries an `attribution` (who, licence, what was changed), and every page
that shows the games says "Games from Lichess broadcasts · CC BY-SA 4.0" with links. Downloads,
not API calls. Design and measurements: `docs/research/HISTORY-SPIKE.md`.

- **Where it lives.** Not in Convex. The canonical archive (gzipped NDJSON, one game a line, `id`
  = source and Lichess's game id, `schema`, `license`, partitioned
  `canonical/lichess-broadcast/<yyyy>/<yyyy-mm>.ndjson.gz`, with `canonical/MANIFEST.json` of
  counts and sha256) and the untouched raw files are on the owner's machine alone: Lichess keeps
  the raw files, with checksums, and the canonical ones are made from them.
  The files the app reads are in the public R2 bucket `kiming-history`, served at
  `https://history.kiming.vincentmay.com/chess/lichess-broadcast/v1/`; the layout is in
  `packages/domain/src/chess-history.ts`. Convex holds only slim search rows (below).
- **What it holds** (first run, 2026-11-30): 82 months, 2020-01 to 2026-10. 1,195,382 standard
  games in the canonical archive (skipped: 90,101 empty boards, 11,654 variants, 2,206 set-up
  positions); 1,187,519 served after 7,863 games broadcast twice; 169,197 players, 52,196 of them
  with ten games or more, 76,183 known by name alone; 92,715 rounds. Of October 2026's games, 97 %
  have clocks and 85 % engine judgements, and both are kept. Moves are replayed with chessops and cut at the first
  illegal one (arbiters setting the kings in the middle after a game).
- **Players.** By FIDE id (`fide-<id>`, the app's own id) where the game gives one. Otherwise by
  normalised name, and federation where known, marked unresolved; a name that two FIDE players
  carry, or a thin one ("Kumar, A"), is kept apart event by event. Names are never merged into a
  FIDE player; Abdusattorov, for one, has 452 games under his name without the id, which his
  page links to and does not add up.
- **Run it** (owner's machine; data in `~/kiming-history-data`, outside the repository):

      pnpm --filter @bearing/history history run

  It fetches what Lichess has published since, writes the new canonical months, builds,
  uploads what changed and takes away what it replaced, inside the R2 budget (below). Each
  step resumes where it stopped. `--max-writes <n>` stops a run after so many R2 writes.
  `history serve` shows the latest build on `localhost:5830`
  (`VITE_HISTORY_URL=http://localhost:5830`).

- **Each month.** Run the command once Lichess has published the month (early in the next one).
  Measured for 2026-10 (34,193 games): **29,377 writes** (2,838 rounds, 12,496 lists, 7,897
  numbers, every directory shard and header block, two manifests), about 265 MB uploaded, 24,361
  replaced files taken away; the build takes about 2 minutes.
- **The first upload** was 203,253 files, 962 MB: about 204,000 class A writes with the files
  of two trial builds, a fifth of the free million a month. Alone on the line the writer took
  about 120 files a second (the last 17,943 in 149 s), so a whole upload is about half an hour;
  sharing the line with another upload it fell to about 25.
- **Writes go through a Worker**, `kiming-history-writer` (`scripts/history/writer`, on
  workers.dev). The Cloudflare API lets a token write about four objects a second (1,200 requests
  in five minutes), which made the first upload half a day; the Worker writes through its
  binding. It accepts only batches signed with an HMAC secret (kept in
  `~/kiming-history-data/state/writer.json` and as the Worker's secret), at most five minutes
  old, only under `chess/` and `ratings/`, and deletes only files named by a hash. On the free plan it has 10 ms
  of CPU a request; a batch it cannot finish is sent again in halves. No S3 keys and no SDK.
- **Cost.** R2, with Lumbra's files and the position indexes: 8.6 GB (December 2026; the parts are
  in `scripts/history/README.md`) of the 10 GB free, about 40,000 of the free million writes a
  month, and reads, free up to 10 million. The importer keeps to a budget for both, counted for the
  whole account and by its billing period: it stops at 900,000 writes, and does not start an upload
  that would take the storage past 9.5 GB. The archive has no room beside that. Workers: the writer's few
  thousand requests a month are inside the free 100,000 a day. Convex: the search rows, about
  35,660 small rows of `finds` with their search index, once loaded.
- **The cache rule (still to make; the tokens at hand may only read the zone).** Without it every
  read is an R2 read: free, but slower than the edge. Every file is stored with its own
  `Cache-Control` (a year and `immutable` for files named by a hash, five minutes for
  `players.json` and `games.json`), so one rule does it. Dashboard → vincentmay.com → Caching →
  Cache Rules → Create rule: name "History files"; custom filter expression
  `(http.host eq "history.kiming.vincentmay.com")`; Cache eligibility: **Eligible for cache**;
  Edge TTL: **Use cache-control header if present, bypass cache if not**; Browser TTL:
  **Respect origin TTL**; Deploy. Then Caching → Tiered Cache → **Smart Tiered Caching** on. To
  check: `curl -sI https://history.kiming.vincentmay.com/chess/lichess-broadcast/v1/players.json`
  twice; the second answer says `cf-cache-status: HIT`.
- **Search.** The FIDE players with ten games or more and the chess people of note can be found
  by name: one slim row of `finds` each, with name, title, federation and games, and for a person
  their other names and picture (`history:loadPlayers`, internal, 300 rows a run at most,
  idempotent; a player Kiming already has keeps their own record). Since 2026-12-01: 42,646 rows,
  9,620 of them people (33,026 plain FIDE players). Run by the owner, never by an agent:

      pnpm --filter @bearing/history history convex --prod

  A batch is cut at 24,000 characters of command line (Windows allows 32,767), so about 320 runs
  of `npx convex run`, about twenty minutes. Deploy the schema change first (`finds.person`,
  optional, so no table is scanned). `--people-only` loads the people alone, for a development
  deployment; there the sample world is reloaded every three hours, and `finds` with it.

## Wikidata's chess people (since 2026-12-01)

Who the great players are, by every name they go by, with their picture: a step of the history
importer, `pnpm --filter @bearing/history history people` (`scripts/history/src/people.ts` decides,
`wikidata.ts` asks). Wikidata is **CC0**; each Commons picture keeps its own licence and author,
and is shown with them.

- **Who is in.** Every human Wikidata knows as a chess player (occupation Q10873124), or with a
  FIDE id (P1440) or a chessgames.com id (P1665), who has an article on at least one Wikipedia:
  the article keeps the list to people of note (Wikidata holds tens of thousands of FIDE players
  nobody has written about). Measured 2026-12-01: 9,931 candidates with any sitelink, **9,620 with
  a Wikipedia article**; 5,898 of them with a FIDE id, 3,722 without (the players before FIDE's
  ids: Morphy, Steinitz, Capablanca, Tal, Fischer), 3,539 with a year of death.
- **What is kept.** QID, FIDE id, chessgames.com id, birth and death years, a country (the one
  they played for, P1532, else the citizenship of the country they were born in, else the lowest
  QID of their citizenships), the highest chess title (P2962), the family name (P734), every label
  and alias in every language (63,096 names) and of those the Latin ones each once whatever the
  accents (27,403: Mikhail, Michail, Mihail Tal; "Bobby Fischer", "Robert James Fischer"), the
  number of Wikipedias with an article (how well known), their article (English first), and the
  Commons picture: **3,909 people have one**, each with author and licence from Commons's
  `extmetadata` (a picture without a named licence is left out; none was).
- **Ids.** A person with a FIDE id is `fide-<id>`, the id the app already uses, so no address
  changes; two items of one FIDE id (none today) leave it to the better known. Everyone else is
  `wd-<QID>` ("wd-Q41314" is Fischer), which phase C (Lumbra's historic games) attaches games to.
  The build gives every FIDE player who is a person their `qid`, and a seat without FIDE id whose
  name is one dead person's alone, at a game of their lifetime, their `wd-` id.
- **Asking politely.** One question at a time, at least 1.5 s apart, User-Agent
  "Kiming/1.0 (https://kiming.vincentmay.com; non-commercial)", Retry-After honoured and a growing
  wait on 429, 502, 503 and 504. 123 SPARQL questions (three lists, one per way of being a chess
  player, since one list with an order to page by runs close to the endpoint's minute; then facts,
  names and articles 250 people at a time) and 78 Commons questions (50 pictures each,
  `maxlag=5`). Every answer is kept in `~/kiming-history-data/people/` (`wikidata/`, `commons/`),
  so a run that stops carries on, and a second run asks nothing again. A whole run is about ten
  minutes.
- **Served.** `chess/wikidata-people/v1/people.json` (manifest) and 256 shards
  `chess/wikidata-people/v1/q/<shard>.<hash>.json`, a card per person (name, family, years,
  country, title, picture and credit, article), written by `history build` beside the games and
  uploaded with them: 257 writes when they change. A player's page reads one shard
  (`usePerson`), and so does a game's page for each player; a player's list carries each
  opponent's picture.
- **Search.** Every person is a row of `finds` (`history:loadPlayers`, with `person`: the QID, up
  to 24 other names, how well known, the picture and years). Their names are words of the row
  (`searchTerms(c, aka)`, at most 48 words), the screen ranks a name by every name the person goes
  by and, among equals, the better known first. A competitor Kiming already has keeps its own
  record, gains the names, and, where it has no picture, gains the person's.
- **Thumbnails.** Wikimedia serves thumbnails only at its standard widths (20, 40, 60, 120, 250,
  330, 500, 960, 1280, …); any other width is answered with HTTP 400 (checked 2026-12-01: 240
  pixels is refused, 250 is served). Commons's API answers a request for 240 pixels, which the
  daily picture job made, with a 250-pixel address today; it now asks for 250 itself, and the app,
  the colour reader and the share pictures ask any address of another width at the next standard
  one (`commonsThumb`), in case an older one was stored.

## Games that do not count (since 2026-12-01)

The build marks a game (`GameMark`, the thirteenth field of a list row and the nineteenth of a
header) that is on record but must not count towards a player's score or peak:

- **"e", an exhibition**: the broadcast, the event or the tour names it a simul, a "Simultan", an
  exhibition, a show match, or Casablanca Chess (whose games start from famous games' positions).
- **"s", a set position**: a game of such an exhibition without a result or a clock, which is no
  game but the moves to the position the exhibition was played from (Casablanca Chess 2024's
  "Kasparov v Karpov, 8 moves, no result" is the opening of their 1987 game), or a game naming
  someone of note who had died before the year it is dated (an old game shown again).

Marked games are listed and opened like any other, with the mark on the row and the game's page,
and are left out of every count but the days on record and `marked` in the numbers. The build of
2026-12-01 marked **137 games**: 127 exhibition games (simuls, exhibition matches, Casablanca
Chess 2024's twelve played games) and 10 set positions (Casablanca Chess's six, four simul boards
without result or clock). Reading names was tried and dropped for games that were played: a seat
named after someone long dead turned out, every time, to be a living namesake without FIDE id
(Evgeny Romanov, a "Robert J Fischer" in a 2024 open). Six seats are a dead player's by name, at
games of their lifetime: Jan Przewoźnik (1957–2023) in the Polish league of 2021.

The rebuild of 2026-12-01 (people, pictures in lists, marks) was **22,141 writes**: 16,581 lists,
2,686 numbers, 2,048 directory shards, 561 header blocks, 256 people shards, 6 rounds, 3
manifests.

## Lumbra's Gigabase: the older games (since 2026-12-01)

[Lumbra's Gigabase](https://lumbrasgigabase.com/en/) by Michael Jansen, "OTB Complete": every
over-the-board game Lumbra has, from the fifteenth century to October 2026, cleaned and
deduplicated by Lumbra, one PGN. **CC BY-NC 4.0**: free for non-commercial use with credit;
**Lumbra sells a commercial licence** (`business@lumbrasgigabase.com`), which Kiming needs the
day it earns money (HISTORY-PLAN §8). Kiming is non-commercial today. The download is by hand
(the site asks for it); the owner unpacks the 7z with 7-Zip into
`~/kiming-history-data/raw/lumbra/`. Edition read: **2026-11-11** (12.3 GB PGN, 2.57 GB 7z).

- **A source of its own, so it can be licensed or taken out cleanly.** Canonical archive
  `canonical/lumbra/<edition>/<year>.ndjson.gz` (a decade a part before 1900, `undated` apart,
  with `MANIFEST.json`), served files under `chess/lumbra/v1/` in the broadcasts' layout, never a
  file shared with the broadcasts (CC BY-SA 4.0). Every served file carries Lumbra's
  `attribution`, and every page that shows its games says "Games from Lumbra's Gigabase by
  Michael Jansen · CC BY-NC 4.0" with the changes made (comments, side lines and move marks
  removed, moves checked, correspondence games and the games the broadcasts already have left
  out, players matched to FIDE ids and Wikidata). Taking it out: delete `chess/lumbra/v1/`; the app
  shows the broadcasts alone (a root without a manifest is empty).
- **What it holds** (edition 2026-11-11): 13,450,696 games read, all readable; 1,611,822 correspondence games left out; 771,469 the broadcasts already have (750,614 same moves, 20,855 cut short); 387,000 copies of one game; about 10.67 M served (49,966 undated, 3,944 exhibitions). About 359,000 players with a page: 8,458 people of note, 267,000 FIDE players, 83,000 known by name alone (20 games or more; 335,000 names below that have none).
- **Which source shows a game.** The broadcasts' copy, where both have it: it has clocks and the
  engine's judgements. A Lumbra game is the broadcasts' when the same moves were played within two
  days by the same pairing (each side the same FIDE id or family name), or the same pairing played
  within a day and one record is the other cut short (twenty plies or more). Lumbra's own copies
  of one game under two spellings of a name ("Tal, Mikhail N", "Tal, Mihail") or two
  transcriptions (one move written otherwise) are kept once: the same player, year and moves; or
  the same pairing, year and result, the same first thirty plies and as long within two plies; or,
  for games of twenty to forty plies, the same first twenty plies, as long, and one day the other
  made more precise.
- **Who played** (`scripts/history/src/lumbra-identity.ts`; a wrong merge is worse than a split).
  A FIDE id Wikidata gives a person is theirs. An id Wikidata does not know is a person's
  ("adopted") where four fifths of its games give their whole name in their life (and, for a
  person with an id of their own, their second given name too, or a grandmaster's rating):
  Fischer's games of 1970–72 and 1992 carry 2000016, Tal's 59021; such an id counts as theirs only
  within three years of their firm games and at a rating that can be theirs, elsewhere it is its
  own player. Without an id, a whole name (family name and first given name among the names
  Wikidata has, a second given name agreeing where Wikidata says one, so "Petrosian, Tigran L" is
  not Tigran V. Petrosian) is a person's where exactly one person of note fits, the game is in
  their life from eight years old on, no FIDE player of that exact name who is someone else was
  playing within five years (unless the seat is rated a master and the namesake never was), the
  rating is not 400 points under their best, and either the name is theirs (nine tenths of its
  games in their life and the main way their games are written, or nine tenths within three years
  of their firm games) or the game is within three years of their firm games. Firm games: their
  own FIDE ids, distinctive names ("Fischer, Robert James"), whole names at a master's rating
  from 1970. An initial or a family name alone ("Fischer, R.", "Capablanca") is a person's only
  where the same event has them firmly, or where nineteen of twenty whole-name games of that name
  within ten years are theirs. Everyone else is their name alone (`name-<slug>`), and a name that
  is thin ("Kumar, A"), carried by two FIDE players, or no one ("NN") has no page.
- **Pages and search.** A player known by name alone has a page from **20 games** and is found by
  search from **100**; a FIDE player who is no person of note is found from 10 games, as in the
  broadcasts; every person of note is found. Opponents without a page are shown by name, with no
  link, and are not counted as opponents.
- **Numbers.** The peak is classical: games from 1970 on only (an Elo written on an older game is
  someone's estimate), at least two games at that rating, dated by the year most of them were
  played in. A Lumbra game is classical where Lumbra's control says so, rapid or blitz where it
  or the event's name says so ("World Blitz", "Rapidplay", "Schnellschach", tie-breaks), and
  otherwise taken as classical, as chess databases do. An exhibition (a simul, an exhibition, a
  show match) is marked and not counted, as for the broadcasts.
- **Files and writes.** 336,345 files, 3.7 GB: moves files, players' lists, 4,096 directory shards,
  16,384 header blocks and 2 manifests; its position index is 65,537 files, 3.5 GB. All of it is up
  since 2026-12-07. A new edition replaces nearly every file: about 402,000 writes, and for a day 3.7 GB
  more than usual. The 7z (2.6 GB) and the canonical parts (2.4 GB) are on the owner's machine
  alone. Lumbra publishes a new edition each month and offers only the newest.
- **Run it**: `scripts/history/README.md`. `history continue` is the monthly run: the broadcasts'
  new month, then a new Lumbra build where there is one, as far as the R2 budget goes.

## Organisers of events (since 2026-12-07)

No source Kiming reads names who runs an event: PandaScore and Lichess leave it out, and only
Trackmania's own rules say it. So the organisers are Kiming's own list
(`packages/domain/src/organizers.ts`): an event is tied to one or more of them by the series its
source files it under, its game and its year. The rules were checked against Liquipedia's pages
on 2026-12-07 (one page each, read by hand); those pages taught two things a guess would have got
wrong: the LPL is run by TJ Sports, not Riot Games, and events often have two organisers (The
International 2025: Valve and PGL; RLCS since 2024: Epic Games and BLAST; Esports World Cup 2025:
the EWC Foundation and ESL). On 2026-12-07 the rules covered 43% of PandaScore's series (by count),
every large organiser among them; the regional long tail has no organiser. The organiser's mark is
the one its namesake series carries (PandaScore's "PGL" league), else its letters.

The organisers are set on the event when a source writes it (`ingest.ts`, `lichess.ts`), and each
event is kept small once per organiser in the `hosted` table (`hosted.ts`), written only when the
small copy changes. An organiser's page reads its rows and the winners' teams, never the events.
After the rules change, `npx convex run hosted:backfill` walks every event once (about 5,200).

## Organisations' marks and their teams (since 2026-11-29)

No source says which teams an organisation fields: PandaScore's teams carry no organisation,
and Wikidata knows few esports organisations and fewer of their marks (NAVI, Team Spirit and
Gen.G had one on Commons on 2026-11-29). So the daily job (`seasons.linkOrgs`) links a team to
an organisation the store knows by the name it plays under, made plain the way the Club
Championship reads it ("Liquid" and "Team Liquid" are Team Liquid's; "Liquid Academy" is not),
and gives the organisation the mark of its team under its own name, or of any of its teams.
An organisation none of whose teams Kiming has is looked for once a month among PandaScore's
teams of every game it covers (one request each). A link set this way outlasts the next write
of the team by its source.

## Reachable, and not permitted (2026-11-16)

An independent look at every source found two that answer without a key and have what Bearing
lacks, and that have not allowed it:

- **BLAST** (`api.blast.tv`, `data.blast.tv`): Rocket League's championship in full since
  2021 (brackets, goals per game, player statistics, rosters with dates), and BLAST's own
  Counter-Strike events with map names and scores. Undocumented; BLAST's terms forbid copying
  what its site contains.
- **bo3.gg** (`api.bo3.gg/api/v1`): Counter-Strike maps, every round, economy and player lines
  since 2020. Undocumented; its robots file disallows `/api/`.

The owner asks both in writing. Until one says yes, nothing is built on it. Also found:
trackmania.io allows use of its API with the credit "Powered by Trackmania.io", for online
community cups only; the lolesports feed also has per-player statistics during a game
(`livestats/v1/details`). Bearing does not need that address: the looks it already takes
at a game (`livestats/v1/window`) name the ten players and carry each one's kills, deaths,
assists, gold and minions, and that is what the match page shows while a game is played.

## Leaguepedia

[lol.fandom.com](https://lol.fandom.com), the League of Legends wiki on Fandom. It is not
Liquipedia and has nothing to do with it. Found on 2026-11-16, after Liquipedia's refusal.

- Access: open, no key, through the wiki's query interface ("Cargo",
  `api.php?action=cargoquery`). Tables used: `ScoreboardGames` (teams, sides, picks, bans,
  totals, length) and `ScoreboardPlayers` (champion, kills, deaths, assists, gold, minions,
  damage, role).
- Licence: CC BY-SA 3.0, as the site states. That allows use in a product that earns money, as
  long as the source is named and what is taken stays under the same licence. Fandom's own
  terms of use could not be read by program and were not checked beyond that.
- Etiquette: a visitor without an account may ask only a few questions in a row; the wiki then
  answers "ratelimited". The adapter asks one question every three seconds, waits and asks
  again when told to, and needs about fifteen questions for twenty series.
- How it is used: every six hours, the finished League games of the last four days that still
  lack their lines are looked up by their two teams and their day. A series whose winners do
  not agree with what the store has is left alone. `npx convex run leaguepedia:enrich
  '{"days":60}'` fills in further back.
- Volunteers enter the games, usually within hours. Until then a game shows what the other
  sources give.
- The champions' pictures are Riot's own public files (Data Dragon,
  `ddragon.leagueoflegends.com`); only the name a picture is filed under is stored.
- `TenuresUnbroken` gives the day each player joined their team; Kiming reads it once per
  League team, for the stints PandaScore gives without a date, and for every stretch of the
  team's players with the role from `RosterChanges`. Until 2026-11-29 this was `Tenures`, which
  starts a new stretch at every new contract or change of standing: Bin "joined" Bilibili
  Gaming on 2026-01-13 (in truth 2022-06-01), Faker T1 on 2023-08-01 (in truth 2019-12-08).
  Every team is asked again since.
- A League player's whole career (`rosters.careers`, ten players a day, about seven questions):
  every team with dated days and role (`TenuresUnbroken` with `RosterChanges`), renames of
  those teams (`TeamRenames`: Suning becoming Weibo Gaming is one stretch), every event played
  with the sums of the player's games (`ScoreboardPlayers` grouped by the wiki, with
  `Tournaments`), and the events they were entered for with the team's final place
  (`TournamentPlayers` with `TournamentResults`). A career is asked again after a month, or
  as soon as the wiki records a move of the player.
- A League team's roster as it stands now (`squads.ts`, since 2026-11-30): who is in it with
  the role and standing of their latest change (`TenuresUnbroken` with `Tenures` and
  `RosterChanges`), the end of each contract (`Contracts`, with the news it came from, so that a
  contract of an earlier stretch is not taken for the one now; an extension announced later with
  no new end is said as "extended"), and the changes of the last six months with their kind (the
  wiki's `Preload`: join, extension, contract run out, role swap, loan…) and the announcement the
  wiki cites. The wiki gives one day per change, the day it was announced or became known; it
  gives no separate day a move takes effect, and Kiming makes none up. Three questions for six
  teams, at most three batches a day (9 requests): the teams the day's changes touched first,
  then those never asked, then those asked more than a week ago. A row is written only when the
  answer changed. `NewsItems` holds the same changes as sentences and is not needed.
- `TournamentResults` gives every final place of an event and what it paid; Kiming reads it
  once per League event that is over.
- Not used yet, and there: player pictures (whose licences differ file by file), and games
  going back years one by one (the careers carry their sums, not the games).
- Nothing like the roster now exists for Counter-Strike or Rocket League on a free source:
  PandaScore lists each team's players now, with no contracts and no announcements; Valve's
  files list the five a team played each counted match with. Their pages show those, and no
  contract.
- Nothing like this exists for Counter-Strike or Rocket League on a free source Kiming may use:
  no join dates (only the first match of a run in Valve's files, which is a day played, not a
  join), no careers before Kiming's own matches, and no roles. Checked on 2026-11-29: PandaScore's
  free players have no Counter-Strike role, Valve's files none, and of 308 Counter-Strike
  players on Wikidata one has a position ("captain").

## Liquipedia

Read from [the API terms](https://liquipedia.net/api-terms-of-use). The page with the plans
([liquipedia.net/api](https://liquipedia.net/api)) refuses automated readers; what follows about
plans is from a search result quoting it and from third-party summaries, and must be confirmed in
a browser.

- There are two APIs. The wiki's own (MediaWiki) API is **not allowed** for this: "Use of the API
  for non-editing purposes is not supported". Reading the HTML pages by program is forbidden too.
- The data API (LiquipediaDB) is granted "upon approved request", with a rate limit by plan.
- Plans, confirmed by the owner in a browser on 2026-11-16: only "Enterprise" is open to new
  customers; "Basic" and "Premium" are "temporarily unavailable". The application form offers two
  choices, "Free (check FAQ first)" and "Enterprise".
- The free plan is for educational use, for public websites that are not monetised and do not
  repeat what Liquipedia itself does, and for community features. The project's code must be open
  source. It is usually granted for a limited time. Never accepted: betting, and copies of
  Liquipedia. Bearing fits as long as it earns nothing; the owner has agreed to open the source.
- Licence: CC-BY-SA 3.0. Liquipedia must be named as the source, which the provenance line does.

What Liquipedia would add that nothing else has:

- **Trackmania**, which has no other source at all.
- Prize money by place, organisers and venues.
- Transfers and line-up history with dates, which the team page's "who played when" needs.
- For Counter-Strike: map names and map scores, without paying PandaScore.
- Swiss stages and groups as structures, not only as lists of matches. (Since 2026-11-28 these
  are read from the matches themselves; see [FORMATS.md](FORMATS.md).)

**Refused on 2026-11-16.** The owner applied for the free plan that day; the answer came
within the hour: "Unfortunately, we do not provide free API access for projects looking to
replicate core features of Liquipedia." Schedules, brackets and results are what Liquipedia
itself is, so a free plan is not to be had for Bearing however it is worded. What is left is
the paid "Enterprise" plan, whose price is not published, and doing without:

- Trackmania: since 2026-11-29 from Nadeo's own services (above).
- Counter-Strike map names and scores: no free source is known.
- Rocket League game scores: start.gg (above).
- Prize money by place and transfers: Leaguepedia for League; for the other games no source.

## Considered and not used

| Source                       | Why not, for now                                                                                                                                                                                                                                                                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Octane (octane.gg)           | Was the open source of Rocket League statistics, goals included. Its API no longer answers, and its domain is for sale                                                                                                                                                                                                                       |
| GRID, for Counter-Strike     | Had a free "Open Access" programme for Counter-Strike and Dota 2, and since 2025 holds ESL's data exclusively. On 2026-11-16 the programme's address shows commercial plans only, "custom-priced". (Riot's League data on GRID is free and in use, above)                                                                                    |
| BALLDONTLIE (Counter-Strike) | Not free: 39.99 US dollars a month. Has what nothing free has: map names and scores, every round with how it ended, economy, player lines per map. Its terms allow any use, paid products included, without naming it, but give no clearance from third parties; where it gets its data is not said. **Declined by the owner on 2026-11-16** |
| PandaScore Historical        | From 400 € a game a month: map names, scores and player lines after each map. Clean terms, data deleted when the plan ends. Declined (no paid plans)                                                                                                                                                                                         |
| FACEIT Data API              | Free key. Map scores and player statistics for FACEIT-run Counter-Strike (ESL Challenger League, ESEA), tier 2 and 3. Its terms pages refuse automated readers and must be read in a browser before building on it                                                                                                                           |
| CS2 demos                    | Would give everything (rounds, economy, player lines), parsed with free tools. No legal supply: Valve and organisers do not publish them; HLTV hosts them and licenses them privately                                                                                                                                                        |
| HLTV                         | No API, and reading its pages by program is against its terms                                                                                                                                                                                                                                                                                |
| chess-results.com            | The organiser's own standings with tie-break values for nearly every event. No terms found; ask before reading it by program. Kiming links to it where Lichess names it as the official standings                                                                                                                                            |
| Chess.com PubAPI             | Players, clubs and Chess.com's own online events, not over-the-board events. Its terms forbid copying its features                                                                                                                                                                                                                           |
| FIDE rating lists            | Monthly lists of every rated player. "No reproduction or storage without FIDE's written permission". Lichess's list of FIDE players already gives each player's three ratings                                                                                                                                                                |
| gol.gg, Oracle's Elixir      | League statistics. No API and no terms found; Kiming can compute the same from Leaguepedia                                                                                                                                                                                                                                                   |

## What the store costs to keep fresh

Convex's free plan counts what functions read. On 2026-11-16 the account was reported above
its limits. Two jobs read most and were cut down: the hourly PandaScore run compared every
match with the store, and now sends only the pieces whose fingerprint has changed
(`digests`); and the League feed looked through five days of matches every thirty seconds
while anything at all was live, and now does that only every half hour. The sample on the
development deployment re-read every match every 2.4 seconds while a screen was open, which was
the largest reader of all; it now reads only what is being played, a third as often. Lichess's
hourly run still compares what it fetches. Database I/O stood at 2.09 GB of the plan's 1 GB
for November when this was written.

Since 2026-11-28 the shared data (the last sixty days and what is settled) is one snapshot,
`/data/world.json`, kept at Cloudflare's edge in five-minute buckets with one copy in R2 that every
location shares, so that visitors do not each read the store; only the live overlay and account
data are Convex subscriptions. Built whole every five minutes it still read about 12 MB each time,
three quarters of all the store's reading on a quiet day, as a change to one match had a week or
two of matches read again. Since 2026-12-22 it is put together whole once a day, and every five
minutes only what changed since is read and added to it: each write to one of its tables is noted
in `changes` with the write itself (`convex/changes.ts`), and the app lays the changes over the
whole (`withChanges` in the domain's `freshness.ts`).

The jobs that look through many matches to find a few (the job of every minute, the alerts, the
calendars, the League and Dota details, the head-to-head) read a short row of each instead of the
match with every move and line in it: `fixtures`, one row of about 300 bytes for each match of
the weeks around now, written only when what it says changes (`convex/fixtures.ts`). It took the
place of four indexes on `matches`, each of which was a full copy of the table and was written
with every move.

A calendar, which its owner's calendar app asks for all day long, reads its own entries and nothing
else: `fixtureSides` says who is in which of those matches, and `eventFacts` has the events of the
same weeks without their standings, pairings and players.

The job of every minute reads what is due and nothing else: a chess event whose next round begins
and a start.gg event while it is on stand in `looks` with the time they are due
(`convex/looks.ts`), and what the job has read goes along to the reader it starts, which so asks
the store nothing before it asks the source. A game of chess still under way after half a day was
not seen to end; the hourly look reads its round once more (`lichess.left`), three events an hour,
instead of the minute's look chasing it for good.

In December 2026 crawlers reading page after page became the largest reader: each page asked the
store about ten questions, and had a picture drawn that was then kept for good. Since 2026-12-22 a
page and its preview are one question (`seo.page`), a team's or a player's coming matches come from
one small row (`seo.coming`), the pages every other one leads to are asked for once for all of
Cloudflare's locations, and link pictures are drawn ahead, 48 a day at most, and read from R2.

## Before going public

Licensing decides what can be shown publicly, and most sources Kiming has are free only while
Kiming earns nothing: PandaScore's free plan, GRID's Open Access, the lolesports feed (which has
no terms at all) and Nadeo's services. A Kiming at `kiming.vincentmay.com`, free and open source,
is inside all of them. A Kiming that earns money is not, and would need a paid agreement with
PandaScore and GRID and Riot's word on the feed; that is a cost to weigh against whatever it
would earn, when the time comes. Lichess, Leaguepedia and Wikipedia (CC BY-SA, with credit) would
still hold. Team marks and player pictures are shown from the addresses the sources give;
nobody has licensed them to Kiming.

## Permission requests

Sent from the owner's address on 2026-11-30. Nothing is built on any of them until a written yes.

| To                           | Address                                      | Asked                                                                                               | Answer       |
| ---------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------ |
| PandaScore                   | sales@pandascore.co                          | Donations to cover costs on the free plan; a hobby rate for history that may stay after a plan ends | —            |
| HLTV                         | maria@hltv.org                               | A non-commercial licence for map results, or access to demos                                        | —            |
| FIDE                         | admin@fide.com                               | The monthly rating lists and ratings over time; whether today's "FIDE, by way of Lichess" is fine   | —            |
| TWIC (Mark Crowther)         | mdcrowth@btinternet.com (from an older page) | TWIC's games since 1994 on player and event pages                                                   | —            |
| chess-results (Heinz Herzog) | h.herzog@swiss-manager.at                    | Reading standings by program where Lichess has none                                                 | —            |
| Nadeo / Ubisoft              | trackmania-esports@ubisoft.com               | Whether the cups' API use is fine; a source for TMWT, TMGL and World Cup results                    | —            |
| BLAST                        | partnerships@blast.tv                        | RLCS results from blast.tv, with credit                                                             | —            |
| octane.gg's former team      | Discord or GitHub, by the owner              | The archived RLCS data                                                                              | not sent yet |
| Liquipedia                   | —                                            | Free access refused on 2026-11-16; ask the price of paid access only if money comes in              | —            |
| Esports Earnings             | sign-up on esportsearnings.com/dev           | API key; registered twice on 2026-11-30, login refused so far (probably approval by hand)           | pending      |
