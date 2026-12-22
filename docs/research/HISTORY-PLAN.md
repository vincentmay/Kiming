# History: everything, back to the start, done well

Research and plan of 2026-11-29, for the owner, to decide from. Nothing was changed in the code or
the deployment while writing it. Read with
[DATA-SOURCES.md](../DATA-SOURCES.md).

What the owner asked: "We should have all the historic data for everything if possible", for power
ratings, season performance and "all sorts of stuff"; "you should be able to get all the information
about anything in this space you would want to have". Then: it "should be cheap on Convex and
Cloudflare too", and, made clearer, "I don't want to cheap out here, but filling in the data … should
be done in a smart way". So in this plan **completeness and correctness come first**. Cost is kept
down by how it is built, not by leaving data out. Where a small payment is clearly the smart choice,
it is recommended and priced, and the owner decides.

How evidence is marked:

- **[ran]** checked today by calling the endpoint or reading the store, read-only.
- **[read]** read today on the page linked.
- **[code]** read from this repository's code.
- **[assume]** my estimate or inference. Treat it as a hypothesis; section 6 says how to firm it up.

## The short answer

1. **Kiming holds about two years of history today, at series level, and almost nothing older.**
   [ran] The store has events and matches of 2025 and 2026 for CS2, League and Rocket League (IEM
   Katowice 2025, Worlds 2025, every LEC split of 2025, every RLCS Major of 2025), and none from
   2024 or earlier. Chess reaches back a few months. Trackmania starts this week. The ratings are
   worked out from two years of series. Maps, player lines and dated rosters are thin outside
   League. Section 1 has the details.
2. **Full history is available for free for every game except CS2 map detail.** [ran/read] League
   from 2011 (Leaguepedia: 138,851 games with drafts and player lines), chess from January 2020
   (Lichess's broadcast archive: 1,299,343 games, CC BY-SA 4.0, one file a month), Trackmania from
   July 2020 (Nadeo's cups), and CS2, League and Rocket League series results from PandaScore's free
   plan, back to the start of its records. What has no free source is the same as before: CS2 map
   names, scores and player lines outside the Majors, and Rocket League before start.gg and
   ballchasing.
3. **Full history does not fit in Convex's free plan, and should not live there anyway.**
   [read/assume] It comes to about 3.9 GB as JSON, about 1.2 GB gzipped, and three quarters of it is
   chess moves. Convex's free plan holds 0.5 GB and allows 1 GB of database I/O a month.
   **Recommended architecture:** Convex keeps what is live and recent, every team and player (for
   search), a slim index of every event, the derived numbers (ratings, coverage) and the jobs'
   cursors. Everything sealed (an event over for a week and checked) is written **once** as
   immutable, gzipped JSON shards to **Cloudflare R2**. The shards are served from Cloudflare's
   cache, so a visitor reading history causes **no Convex call** and usually no R2 read either.
   Derived numbers are built by reading shards, never by re-reading Convex tables.
4. **The backfill is small in requests if it is done in the right order.** [assume] Series results
   for all three team games, all years, all tiers: about 2,000 PandaScore requests (a day). League
   depth since 2011: about 4,000 Leaguepedia queries (a week, gently). Chess since 2020: 82 file
   downloads instead of 200,000 API calls. Whole events with brackets and line-ups take the
   longest: about three weeks inside PandaScore's free allowance. Everything is done in about
   **six to eight weeks** of jobs running in the background, with about a week of building
   beforehand.
5. **Money.** Recommended: **Convex's pay-as-you-go plan** (no base fee; about $0–2 a month at
   Kiming's size, and it removes the free plan's hard stop on writes). **R2** stays inside its free
   tier (10 GB, 1 M writes and 10 M reads a month); it is a new Cloudflare product and probably
   needs a payment method on file. Not recommended now: PandaScore Historical (400 € a month per
   game, and the data must be deleted when it ends), BALLDONTLIE (39.99 $ a month, CS2 from 2023,
   rights unclear), Liquipedia Enterprise (no published price; the free plan was refused on
   2026-11-16).

---

## 1. What Kiming holds today

Read from the code and from the store on 2026-11-29: the shared snapshot (`/data/world.json`,
generated 22:10 UTC, kept at `.local/ux/world.json`) and a handful of calls to the public queries
`world:search`, `ratings:top`, `rosters:team` and `meetings:history`. The snapshot holds only the
weeks the screens read at once (events ending 2026-10-02 onwards, matches 2026-10-15 to
2026-12-13); older years were found through search.

### 1.1 The jobs that write history [code]

| Job (file)                                            | What it reads                                                                                                                                                                                                                                | How far back                                                                                                                                                                                                                             |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pandascore.history` (hourly, minute 35)              | Whole editions that are over: stages, matches with series score and map winners, brackets, line-ups. All tiers; this year first, then the year before; the top tier first within a year. At most 350 requests an hour, a request every 1.2 s | From this year back to 2012 "as far as the plan answers". **Stops when history has written 200 MB** (`HISTORY_MB`, shared with the chess breadth, "live data must always have room on the free plan"). It has reached 2025 [ran: search] |
| `ratings.backfill` (hourly) and `recompute` (daily)   | `/{game}/matches/past`, 100 a page, at most 120 requests a run, into `results` (one small row per series, all tiers)                                                                                                                         | **Two years** (`REACH = 730 days`). The daily recompute reads the whole `results` table again                                                                                                                                            |
| `meetings.sync` (every 3 h)                           | A team's finished series, 3 pages, for pairs about to meet; also the team's latest 100 in `histories`                                                                                                                                        | Years, but only for pairs and teams around now. Vitality's 100 go back to 2025-09-06 [ran]                                                                                                                                               |
| `lichess.sync`, `lichess.breadth`, `lichess.backfill` | The top five broadcasts hourly; past broadcasts of tier 3 and up from `/api/broadcast/top` pages 1–5; rounds the store lacks                                                                                                                 | A few months: the listing stops at about page 5 ("too old"). Shares the 200 MB cap. Moves, clocks and evaluations are kept (`records`)                                                                                                   |
| `nadeo.sync`, `nadeo.backfill` (by hand)              | Cup of the Day and Cup of the Week: the qualifier's 64 fastest and Division 1                                                                                                                                                                | From 2026-11-29; older cups only by hand, up to 20 a call                                                                                                                                                                                |
| `leaguepedia.enrich`, `places`, `tenures`             | Drafts and player lines of finished League games; final places and prize; dated stints                                                                                                                                                       | The last four days on each run (60 by hand); events and teams the store has                                                                                                                                                              |
| `lolesports.enrich`, `grid.sync`                      | What happened in each League game; GRID's official record                                                                                                                                                                                    | Games the store has; GRID since 2026-11-28                                                                                                                                                                                               |
| `wikipedia.sync`                                      | Map names and round scores of CS2 Majors                                                                                                                                                                                                     | Majors the store has, any year                                                                                                                                                                                                           |
| `valve.sync`                                          | Valve's ranking, the top 60; each ranked team's counted matches with the five who played                                                                                                                                                     | The current ranking plus five older ones; the files begin in 2024 [ran: GitHub listing]                                                                                                                                                  |
| `startgg.daily`, `ballchasing.enrich`                 | RLCS opens and big community events; goals; player lines from uploaded replays                                                                                                                                                               | Days around now; series of the last days                                                                                                                                                                                                 |
| `rosters.daily`                                       | Works out stints and moves from `lineups` (PandaScore per event, Valve, Leaguepedia)                                                                                                                                                         | As far as the line-ups reach                                                                                                                                                                                                             |

### 1.2 Per game and per kind of fact

| Game          | Events and stages                                                                                       | Matches and games                                                                                                                                                                      | Player lines                              | Rosters and stints                                                                                                                                                                                | Rankings and ratings over time                                                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CS2           | 2025–2026, all tiers, with stages and brackets [ran: IEM Katowice 2025 found, none of 2024]             | Series score and the winner of each map. Map names and round scores only for Majors, from Wikipedia. Of 827 games in the snapshot, 194 have a score [ran]                              | None                                      | Per-event line-ups from the history import; Valve's match files from 2024. Vitality's history in the store begins 2026-01-13 [ran], so the derivation does not yet reach as far as its sources do | Valve's latest ranking only (no series of past rankings kept). Kiming's ratings from two years of series; no history of the ratings themselves                                                                |
| League        | 2025–2026 (every LEC split, Worlds 2025 and 2026) [ran]                                                 | Series and games. Draft, player lines, objectives and length for games of the recent weeks (100 % of 339 finished games on 2026-11-28 [ran]); not for the imported 2025 games [assume] | Recent weeks only                         | Dated (Leaguepedia `Tenures`, `RosterChanges`) for teams the store has                                                                                                                            | Ratings from two years. **T1 Academy is rated first in the world** [ran: `ratings:top`]: closed academy leagues inflate a rating without cross-tier history, a sign that more years and tier links are needed |
| Rocket League | 2025–2026, every RLCS Major and Worlds [ran]                                                            | Series; goals from start.gg and lines from ballchasing for recent S–B series only                                                                                                      | Recent, where replays exist               | Per-event line-ups, undated                                                                                                                                                                       | Ratings from two years, 14 teams ranked [ran]                                                                                                                                                                 |
| Chess         | The current top broadcasts and a few months of tier 3+ ones. No Tata Steel, no Candidates [ran: search] | 3,926 matches in the snapshot's weeks; moves, clocks, evaluations kept for games read whole                                                                                            | Not applicable; the organiser's standings | Not applicable; clubs from Wikidata                                                                                                                                                               | Players' current FIDE rating only                                                                                                                                                                             |
| Trackmania    | Cups since 2026-11-27, Division 1 and qualifier [ran]                                                   | Finishing orders and times                                                                                                                                                             | Not applicable                            | Not applicable                                                                                                                                                                                    | None                                                                                                                                                                                                          |

The snapshot's size per record, used for the estimates below [ran]: a PandaScore series 554 bytes
(2.4 games each), a chess game without its moves 704 bytes, a Trackmania cup match 4.6 KB, an
event 2.7–8.6 KB, a team or player 230–320 bytes, a stint 100 bytes.

---

## 2. Sources of history, per game

Only what matters for history is repeated here; terms and the rest are in
[DATA-SOURCES.md](../DATA-SOURCES.md).

### 2.1 Counter-Strike

| Source                              | History it has                                                                                                                                                                                                                                                                                                                   | Limits and terms                                                                                                                      | Use                                                            |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| PandaScore free (in use)            | Every series and edition back to the start of its records: score, map winner, brackets, line-ups per event. Past matches are "All plans" ([plan reference](https://developers.pandascore.co/docs/plan-reference.md)) [read]. How far back per game is not published; `pandascore:census` measures it in about 30 requests [code] | 1,000 requests an hour, no bursts. Credit "Source: PandaScore"; data only on Kiming's own site                                        | **The backbone of CS2, League and RL history.** Phases 1 and 2 |
| Valve's regional standings (in use) | Rankings since 2024 (`live/2024/…`, earliest seen 2024-08-06) [ran]; each team's counted matches with the five players                                                                                                                                                                                                           | Public GitHub files, no licence file                                                                                                  | Ranking history since 2024; dated line-ups. Phase 6            |
| Wikipedia (in use for Majors)       | Every Major since 2013 with every map and score; some big events                                                                                                                                                                                                                                                                 | Free API, CC BY-SA 4.0                                                                                                                | All Majors back to 2013. Phase 6                               |
| HLTV, bo3.gg, BLAST, Liquipedia     | Everything                                                                                                                                                                                                                                                                                                                       | Not permitted (DATA-SOURCES.md). Liquipedia refused the free plan on 2026-11-16                                                       | No                                                             |
| PandaScore Historical               | Map names and scores, player stats per map                                                                                                                                                                                                                                                                                       | 400 € a month per game; data must be deleted when the plan ends (terms 6.5), so it cannot be bought for one month to fill the archive | Not recommended                                                |
| BALLDONTLIE GOAT                    | Maps, rounds, player lines, from 2023                                                                                                                                                                                                                                                                                            | 39.99 $ a month; "not legal clearance from any third party" (terms §11); declined on 2026-11-16                                       | Owner's decision (section 7)                                   |

### 2.2 League of Legends

| Source                            | History it has                                                                                                                                                                                                                                                        | Limits and terms                                                                                                                                                                                                                  | Use                                      |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Leaguepedia (in use, bot account) | `ScoreboardGames`: **138,851 games from 2011-06-18 to today** [ran]; `ScoreboardPlayers` about ten rows a game (about 1.4 M) [assume]; `Tournaments`: 10,603 events from 2009 [ran]; `TournamentResults`, `RosterChanges`, `Tenures`, `MatchSchedule`, picks and bans | CC BY-SA 3.0. Logged-out queries are refused after a few in a row (two of five were refused today at 4 s apart [ran]); the jobs sign in with Kiming's bot password [code]. Rows per query capped (500 for most accounts [assume]) | **All League depth since 2011.** Phase 3 |
| PandaScore free                   | Series and editions since the start of its League records                                                                                                                                                                                                             | As above                                                                                                                                                                                                                          | Phases 1 and 2                           |
| GRID (Riot Open Access)           | Official series data; whether it reaches before November 2026 is not stated ([page](https://grid.gg/riot-open-access/)) [read]                                                                                                                                        | Non-commercial; **may not be handed on raw or in bulk** (terms 5.2)                                                                                                                                                               | Never into public shards; checks only    |

### 2.3 Rocket League

| Source          | History it has                                                                                      | Limits and terms                                                                                                                                 | Use                     |
| --------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| PandaScore free | Series and editions since the start of its RL records                                               | As above                                                                                                                                         | Phases 1 and 2          |
| start.gg        | Brackets and game scores of events run there (RLCS opens, community events); no age limit is stated | 80 requests a minute on average, at most 1,000 objects per request ([limits](https://developer.start.gg/docs/rate-limits)) [read]                | Phase 5                 |
| ballchasing.com | Player lines from replays fans upload; RLCS groups exist for recent seasons [ran 2026-11-28]        | Free key: 2 a second, about 500 lists and 1,000 replays an hour; API use allowed since 2026-11-18; read through the API, do not copy the archive | Phase 5, S–A tiers only |
| octane.gg       | Was the RL statistics archive                                                                       | Dead: domain for sale, API host gone [ran 2026-11-28]. Whether a dump of its data survives elsewhere was not checked                             | No                      |
| BLAST           | RLCS in full since 2021                                                                             | Copying forbidden                                                                                                                                | No                      |

### 2.4 Chess

| Source                              | History it has                                                                                                                                                                                                                                                                     | Limits and terms                                                                                                                     | Use                                                                      |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| **Lichess broadcast archive** (new) | **1,299,343 games**, one file a month from 2020-01 (952 games) to 2026-10 (35,430 games), 767 MB as `.pgn.zst` ([database.lichess.org](https://database.lichess.org/#broadcasts)) [ran]. Players' ratings and FIDE ids are in each game's headers [assume: to confirm on one file] | **CC BY-SA 4.0** for broadcast games (not CC0 like the rest of the site) [ran]. Downloads, not API calls: the polite way to get bulk | **All chess history.** Phase 4                                           |
| Lichess API (in use)                | Each broadcast's name, tier, dates, organiser, rounds; the organiser's standings                                                                                                                                                                                                   | One request at a time; a minute's pause on 429                                                                                       | Event metadata for the archive's broadcasts, a request each              |
| FIDE rating lists                   | Monthly lists back to February 2015, TXT or XML, 13–49 MB each ([downloads](https://ratings.fide.com/download_lists.phtml)) [read]                                                                                                                                                 | The site's footer forbids reproduction "without the written permission of FIDE" [read]                                               | **Ask FIDE first.** Until then, ratings over time come from game headers |
| chess-results.com                   | Organisers' standings for nearly every event                                                                                                                                                                                                                                       | Ask before reading by program (email drafted 2026-11-28)                                                                             | Links only                                                               |

### 2.5 Trackmania

| Source                     | History it has                                                                                                     | Limits and terms                                                          | Use                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ------------------------------------- |
| Nadeo Meet API (in use)    | Every Cup of the Day since July 2020 and the weekly cups, listed by offset (`/api/cups-of-the-day?offset=`) [code] | Under two requests a second; a service account; non-commercial, tolerated | Phase 7                               |
| Trackmania OAuth API       | Display names, by account id                                                                                       | Needs an app registered by a Ubisoft account (`TRACKMANIA_OAUTH_ID`)      | Names for every driver in the archive |
| trackmania.io              | The same cups                                                                                                      | Its robots.txt disallows `/api`; email drafted                            | No, unless the maintainer agrees      |
| The LAN events (EWC, ENC…) | No feed anywhere but Liquipedia                                                                                    | —                                                                         | By hand, or marked as missing         |

### 2.6 Across games

- **Wikidata** (in use for pictures): founding dates, organisations' other teams, players' birth
  dates and nationalities. CC0. Useful for careers; a few hundred queries in total.
- **Wikipedia**: season articles (LCK, LEC, RLCS seasons) list prize pools and final standings; a
  check for events, not a primary source.

---

## 3. How much it is, and where it should live

### 3.1 Volume of full history [assume, from the record sizes in 1.2]

| Game          | Units, full history                                                                    | JSON        | Gzipped                                  |
| ------------- | -------------------------------------------------------------------------------------- | ----------- | ---------------------------------------- |
| CS2           | ~90,000 series, ~9,000 editions (PandaScore since about 2016; `census` will say)       | ~75 MB      | ~12 MB                                   |
| League        | ~60,000 series; 138,851 games × ~4 KB with draft, ten lines, objectives; 10,603 events | ~630 MB     | ~110 MB                                  |
| Rocket League | ~30,000 series; lines for ~50,000 games                                                | ~90 MB      | ~15 MB                                   |
| Chess         | 1,299,343 games × (0.7 KB game + ~1.5 KB moves, clocks, evaluations)                   | ~2.9 GB     | ~1 GB (767 MB as zstd PGN at the source) |
| Trackmania    | ~7,000 cups × (qualifier and Division 1)                                               | ~40 MB      | ~8 MB                                    |
| Derived       | Team-year, player-career, rating-per-month and coverage shards                         | ~150 MB     | ~25 MB                                   |
| **Total**     |                                                                                        | **~3.9 GB** | **~1.2 GB**                              |

Teams, players and a slim row per event (id, name, game, tier, dates, where its shard is), the
part that must stay searchable: about 60 MB in all [assume].

### 3.2 The free plans [read 2026-11-29]

| Plan                                                                                                 | What counts                                                                                               | Free                                                                                  | Paid                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Convex](https://www.convex.dev/pricing) ([limits](https://docs.convex.dev/production/state/limits)) | Function calls; action compute; database storage; database I/O; file storage and egress                   | 1 M calls/month; 20 GB-h; **0.5 GB storage; 1 GB I/O/month**; 1 GB files, 1 GB egress | Starter: no base fee, then $2.20 per 1 M calls, $0.22/GB-month stored, $0.22/GB I/O. Professional: $25 per developer a month, 50 GB stored, 50 GB I/O |
|                                                                                                      | On the free plan, past a limit "new mutations that attempt to commit more insertions or updates may fail" |                                                                                       | Starter and up: usage is billed instead                                                                                                               |
| [Workers / Pages Functions](https://developers.cloudflare.com/workers/platform/pricing/)             | Requests (Pages Functions count as Workers requests); CPU per request                                     | 100,000 requests a day; 10 ms CPU; 50 subrequests                                     | $5 a month: 10 M requests, then $0.30 per M                                                                                                           |
|                                                                                                      | **Static assets**                                                                                         | **Free and unlimited**; 20,000 files per site, 25 MiB each                            |                                                                                                                                                       |
| [R2](https://developers.cloudflare.com/r2/pricing/)                                                  | Storage; class A (writes, lists); class B (reads); egress                                                 | **10 GB-month; 1 M class A and 10 M class B a month; egress free**                    | $0.015/GB-month; $4.50 per M class A; $0.36 per M class B                                                                                             |
| [KV](https://developers.cloudflare.com/kv/platform/pricing/)                                         | Reads, writes                                                                                             | 100,000 reads and 1,000 writes a day; 1 GB                                            | Not needed                                                                                                                                            |
| [Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/)                           | Per data centre, objects up to 512 MB                                                                     | No quota of its own                                                                   |                                                                                                                                                       |

Known use today: database I/O was 2.09 GB in November before the jobs were trimmed (DATA-SOURCES,
"What the store costs"); the current figures were not read (the Convex dashboard and its tool were
not reachable from here). **Read the usage page before phase 1 starts**; every estimate below is an
addition to it.

### 3.3 Where each part lives

```
                    sources (PandaScore, Leaguepedia, Lichess, Nadeo, start.gg, …)
                                         │  paced, resumable jobs (Convex actions)
                                         ▼
  ┌───────────────────────── Convex: hot, small, reactive ─────────────────────────┐
  │ live and recent matches (≈ 90 days and the current season)                     │
  │ every team and player, slim (search), every event as a slim index row          │
  │ derived: ratings now, coverage per entity, season tables of the current season │
  │ the jobs' cursors, budgets and the shard manifest                              │
  └────────────────────────────────────────┬───────────────────────────────────────┘
               seal: an event over 7 days  │  and checked → written once
                                           ▼
  ┌──────────── Cloudflare R2: cold, immutable, gzipped JSON shards ───────────────┐
  │ event/<id>.<hash>.json            whole event: stages, matches, games, lines   │
  │ team/<id>/<year>.<hash>.json      a team's series of a year (form, h2h)        │
  │ player/<id>/career.<hash>.json    stints, events, lines summed                 │
  │ chess/round/<id>.<hash>.json      a round's games with moves, clocks, evals    │
  │ ratings/<game>/<yyyy-mm>.json     every team's rating at each month's end      │
  │ index/<kind>/<id>.json            small, mutable: which shards exist, coverage │
  └────────────────────────────────────────┬───────────────────────────────────────┘
                                           │ served by Cloudflare's cache
                                           ▼
                        the app: an old team, event or player page
                        (no Convex call; R2 read only on a cache miss)
```

The rules that make it cheap without leaving anything out:

1. **Write once.** A shard is written when its event is sealed, under a name that carries a hash of
   its content, with `Cache-Control: public, max-age=31536000, immutable`. It is never written
   again unless a correction changes it, and then under a new name.
2. **One small mutable file per page.** `index/team/<id>.json` lists the team's year shards with
   their hashes and says what Kiming has (coverage, section 5). It is cached for an hour. A page
   reads the index, then the immutable shards it needs. Corrections change only the index.
3. **No visitor reads history from Convex.** The world snapshot and the slim entity rows already
   tell the app that a team exists; its past comes from the shards.
4. **No job re-reads a whole table.** Derived numbers that span years (ratings over time, careers,
   season tables of past seasons) are worked out from shards, read by an action, which costs
   no Convex database I/O. Daily updates apply only what is new (ratings: one rating period at a
   time; see phase 0).
5. **Batch the writes.** A Convex action hands shards to the writer fifty at a time, so the
   backfill is a few thousand writer requests a day, not hundreds of thousands.
6. **Nothing is lost.** Moving a sealed event's matches out of the hot tables to its shard is not a
   deletion: the event's row stays and points to its shard. This changes the 2026-11-28 decision
   ("nothing removed") in letter, not in spirit, so it is the owner's call (section 7).

Two ways to serve the shards; the first is recommended:

- **R2 on a custom domain** (for example `history.kiming.vincentmay.com`) with the cache in front:
  no Worker runs at all, so history never touches the 100,000 requests a day. Needs the domain's
  zone on Cloudflare [assume: to check in the dashboard], and a CORS rule on the bucket.
- **A Pages Function** `/data/h/*` reading an R2 binding through `caches.default`, the same way
  `world.json` is served today. Works without the zone; each request counts against the 100,000 a
  day.

How shards get into R2 without a new library: a Pages Function `POST /data/h-put` that takes a
batch of shards with an HMAC signature made from a secret shared with Convex, and writes each with
the R2 binding. The R2 credentials never leave Cloudflare. (Signing S3 requests from Convex by
hand with WebCrypto is the alternative; more code, no gain.)

Alternatives considered:

- **Everything in Convex on the paid plan.** In money it is small (≈ 4 GB at $0.22 = ~$1 a month),
  but every history page would be a Convex query per visitor, the owner asked for exactly that not
  to happen, and Convex's per-function limits (16 MiB read, 32,000 documents) make career-long
  queries awkward. Not recommended.
- **Convex file storage behind the edge cache.** No new product, but 1 GB of storage and 1 GB of
  egress a month on the free plan, and egress paid beyond. The fallback if R2 is refused.
- **Shards as static files in the Pages deploy.** Free and unlimited to serve, but 20,000 files
  per site, data mixed into code deploys, and 500 builds a month. Only for small, rarely changing
  files (for example the yearly event lists).
- **D1 (Cloudflare's SQLite).** Would allow ad-hoc questions across all history. A second
  database; not needed for the pages planned. Revisit if a feature needs queries no shard answers.

---

## 4. The plan

### 4.1 How every backfill job works

- **One unit of work** per job: a page of results, an edition, a Leaguepedia query of 500 rows, a
  month's chess file, a cup. Each unit has a key; a row in a `backfill` table holds the job's
  cursor, what is done, retries and the last error.
- **At least once, idempotent.** A unit is fetched, mapped by the existing adapters in
  `packages/domain/src/sources`, written as shards (same content gives the same name, so a second
  write changes nothing), and only then marked done. A crash repeats a unit; it never skips one.
- **Paced by the source, budgeted by the day.** Each source gets a daily request budget (table
  below) in a single counter row, checked before every request, on top of the pacing the jobs
  already do (`Allowance`, `politely`, `BREATH`). A 429 ends the run and doubles the wait.
- **Live first.** Every backfill yields when anything is live (as `lichess.breadth` does), and
  PandaScore's backfill keeps 250 requests an hour in reserve, as `pandascore.history` does now.
- **Short actions in a chain.** A run reads for at most four minutes, then schedules the next
  (the pattern of `pandascore.history`). One switch per source (an environment variable) stops it.
- **Progress is visible.** `history:state` (internal) lists per source and year what is done, what
  is left and the requests spent today.

### 4.2 Phases, in order of what they unlock

| #   | Phase                                                        | Unlocks                                                                                                                          | Source and requests                                                                                                                    | Calendar time   |
| --- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 0   | **Foundation** (no source requests)                          | Shards, the writer, the seal job, coverage, incremental ratings                                                                  | —                                                                                                                                      | ~1 week of work |
| 1   | **Every series, every year, every tier** (CS2, LoL, RL)      | **Power ratings over all history**, head-to-head, form, streaks, upsets, a team's record per year                                | PandaScore `/{game}/matches/past`, 100 a page: ~1,800 pages [assume]. At 300 an hour: **about 6 hours**                                | 1–2 days        |
| 2   | **Every edition whole** (stages, brackets, places, line-ups) | **Season performance** (where a team finished in each event of a season), careers by event, roster history to PandaScore's start | PandaScore, ~8 requests an edition, ~23,000 editions [assume] ≈ 180,000 requests. At 400 an hour, tiers S–B first (~4 days), C–D after | ~3 weeks        |
| 3   | **League depth since 2011**                                  | Drafts, every player's line, champion pools, careers with numbers, prize by place, dated moves                                   | Leaguepedia: ~4,000 queries of 500 rows [assume]; at most 1,000 a day, 3 s apart                                                       | ~5 days         |
| 4   | **Chess since 2020**                                         | Every game of every broadcast with moves, players' records and ratings over time, head-to-head                                   | Lichess: 82 monthly files (767 MB) once, plus ~20,000 broadcast descriptions [assume] at one a second, ≤ 4,000 a day                   | ~1 week         |
| 5   | **Rocket League depth**                                      | Goals and game scores (start.gg), player lines for S–A series (ballchasing)                                                      | start.gg ≤ 2,000 a day; ballchasing ≤ 5,000 a day; ~40,000 requests [assume]                                                           | ~2–3 weeks      |
| 6   | **CS2 depth that is free**                                   | Every Major since 2013 with maps and scores; Valve's rankings since 2024 as a series                                             | Wikipedia ~100 requests; GitHub ~300 files                                                                                             | 1–2 days        |
| 7   | **Trackmania since 2020**                                    | Every Cup of the Day and weekly cup: winners, Division 1, qualifier; drivers' names                                              | Nadeo ~50,000 requests [assume] at one a second, ≤ 3,000 a day; OAuth names ~600 requests                                              | ~2–3 weeks      |

Phases 3 to 7 use different sources and can run side by side once phase 0 is in. In all, about six
to eight weeks of background jobs.

Notes per phase:

- **0.** The pieces: the bucket and its domain; `functions/data/h-put.ts` (the writer); a shard
  format per kind with a version prefix (`v1/`); a `shards` manifest and a `backfill` table in
  Convex; `history.seal` (daily: events over seven days and checked → shards, the slim row points
  to them); redirect `pandascore.history` and `lichess.breadth` to write shards instead of hot
  rows, and lift their 200 MB cap, which then no longer guards anything; the app reads an old
  event, team or player from its shards; and **ratings made incremental**: today `recompute`
  reads all of `results` every day [code]. With two years that is an estimated 10–15 MB a day
  (0.3–0.45 GB of the 1 GB a month); with all history it would pass the free plan on its own.
  Incremental: each day applies only the new rating period to the stored ratings; a full
  recompute across all years runs monthly from shards in an action, which costs no database I/O.
- **1.** `ratings.backfill` already does this for two years. Raise `REACH` to everything, write
  each game-year as a results shard, then build the team-year shards and the monthly rating
  snapshots from them. Rating everything at once also fixes the academy problem in 1.2: tiers are
  linked through the teams that cross them. The domain's rating should weight tier and decay a
  rating on a roster change (phase 2 gives the rosters).
- **2.** `pandascore.history` already does exactly this; it needs only to write shards and to keep
  going past 200 MB. Line-ups per event feed `lineups` and so the roster history (`rosters.ts`).
- **3.** Leaguepedia is the record for League games before PandaScore and the check after it. Ask
  by date ranges, 500 rows a query, a bot session. Matches to PandaScore series by teams and day,
  as `leaguepedia.enrich` does; games with no PandaScore series (pre-PandaScore years, minor
  leagues) become series of their own with Leaguepedia as the source.
- **4.** The monthly files are the way Lichess asks people to take bulk data. They are `.zst`;
  Node 26's own `zlib` decompresses them with no new library [ran: `zlib.createZstdDecompress`
  exists], so a one-off importer under `scripts/history/` run once on the owner's machine is
  simplest: it reads each month, groups games by broadcast round, writes round and player shards
  through the writer, and asks Lichess once per broadcast for its description. After that, one
  file a month, the month after. (Convex's Node runtime could do the same if its version has zstd
  [assume: Node 22.15 or later], but a 30 MB file inflating to 200 MB is near an action's memory.)
  Ratings over time come from the `WhiteElo` and `BlackElo` of each game, under the same CC BY-SA
  licence, rather than from FIDE's lists until FIDE says yes.
- **5.** RLCS since start.gg hosted its qualifiers, community events of size; ballchasing only for
  series already in the store, as its terms ask (read through the API, do not copy the archive).
- **6.** Wikipedia for every Major article, through the existing `wikipedia.ts` matching. Store
  each ranking Valve publishes as a ranking shard, so CS2 has an official ranking over time.
- **7.** `nadeo.backfill` with the offset already exists; it needs a budget and a cron instead of
  being run by hand twenty cups at a time.

### 4.2a Phase 1 measured (2026-12-01)

Esports history lives in Convex (the owner's decision of 2026-11-30; chess stays on R2), so phase
1 was built as rows, not shards. Counted on the free token with `backfill:census` (one request a
game and year, `X-Total` of `/{game}/matches/past?filter[status]=finished&range[begin_at]=<year>`,
70 requests) [ran]:

| Game          | 2014 |  2015 |  2016 |  2017 |  2018 |  2019 |  2020 |   2021 |   2022 |   2023 |   2024 |   2025 | 2026 (to 12-01) |    All |
| ------------- | ---: | ----: | ----: | ----: | ----: | ----: | ----: | -----: | -----: | -----: | -----: | -----: | --------------: | -----: |
| CS2 (CS:GO)   |    – |     – |   441 |   489 | 1,167 | 2,834 | 8,748 | 12,047 | 13,114 | 11,968 | 15,784 | 14,290 |          14,371 | 95,253 |
| League        |  112 | 1,265 | 1,849 | 2,239 | 2,820 | 3,661 | 4,426 |  5,511 |  6,619 |  5,746 |  5,229 |  4,207 |           3,915 | 47,599 |
| Rocket League |    – |     – |     – |     – |     – |    89 | 1,853 |  1,429 |    966 |    638 |  1,005 |    885 |             382 |  7,247 |
| Valorant      |    – |     – |     – |     – |     – |     – |     – |  1,678 |  2,953 |  3,775 |  3,600 |  3,376 |           3,159 | 18,541 |
| Dota 2        |    – |   287 | 2,601 | 2,340 | 2,103 | 2,750 | 4,443 |  3,891 |  4,910 |  4,045 |  4,212 |  4,130 |           3,588 | 39,300 |
| Siege         |    – |     – |     – |     – |     – |     – |   948 |  1,642 |  1,618 |    870 |  1,167 |    906 |           1,337 |  8,488 |

- **216,428 finished series** in all, 57 game-years, **2,194 pages** of a hundred (CS2 957,
  League 485, Dota 2 400, Valorant 187, Siege 89, Rocket League 76), plus two empty years a game
  to find the start: **about 2,210 requests**. The store already had about 56,000 (two years);
  about 160,000 are new. PandaScore's records begin in 2014 (League), 2015 (Dota 2), 2016 (CS),
  2019 (Rocket League), 2020 (Siege) and 2021 (Valorant). Before 2019 CS is thin (441 series in
  2016): HLTV-era history outside PandaScore stays out of reach (§8.5).
- A page weighs about 300 KB from PandaScore (2.9 KB a series) and keeps 230–300 bytes a series
  [ran: LoL 2018 page 1, CS 2024 page 150]. Deep pages answer (page 150 of CS 2024).
- **What was built.** `backfill.run` reads year by year, the newest first, every game together,
  in the hourly slot of `pandascore.history` (minute 35) with its share, 210 requests an hour
  (`KIMING_BACKFILL_BUDGET`, at most 400), 1.2 s apart, and stops while PandaScore says 300 or
  fewer are left in the hour; the editions history waits until phase 1 is done. A cursor per game
  (`backfill:<game>` in `digests`) is written in the same transaction as its page. Every result
  goes through `results.writeResult`, which also writes one slim row per side (`teamResults`,
  for a team's page) and keeps each team's count per year (`teamYears`). Newest first was chosen
  so that what Kiming has is always one unbroken stretch back from today, the same for every game
  ("since 2019" is true at every moment), and so that the years that matter most to the ratings
  and to teams playing now come first.
- **How long.** About 2,210 requests at 210 an hour: **about 11 hours** (11 hourly slots); at 400
  an hour about 6.
- **Storage** [assume, from the measured row sizes]: `results` 216,000 rows × ~300 B ≈ 65 MB,
  `teamResults` 433,000 × ~170 B ≈ 74 MB, `teamYears` ≈ 6 MB: **about 145 MB of documents**,
  about 220 MB with index keys, at worst about 0.5 GB if every index were billed as a copy of its
  table (HISTORY-ARCHITECTURE §2). At $0.22 per GB-month: **$0.03–0.11 a month**.
- **Database I/O, once** [assume]: about 1.5 KB of writes and reads per new series (the row, two
  side rows, two year counts, the key lookups): **about 0.3–0.4 GB** for the backfill and the
  one-off pass that gives the 56,000 older rows their side rows (`results:sideAll`); the first
  daily ratings run after it reads the backfilled rows once more as "changed" (≈ 65 MB). In all
  **about $0.10**.
- **Database I/O, every day.** Ratings are now incremental (phase 0's part that phase 1 needs):
  each game's run keeps the last two years of its results as a gzipped copy in file storage and
  reads only the results written since its last run (`results.seen`, index `by_game_and_seen`);
  once a month, or when a result was removed, the copy is rebuilt from the table's last two years
  (`ratings.window`). The fit still reads two years (`REACH`; a map two years old weighs 1.5 %),
  so today's ratings do not change. Before: two years of `results` read every day, about 17 MB a
  day, and with all history about 65 MB a day (≈ 2 GB a month). After: a few hundred rows a day
  and one two-year read a month, **about 20 MB a month**, plus about 1.5 MB of file reads a day.
- **What the pages read.** A team's page reads its record per year from `teamYears` (a dozen
  rows), a year's series only when that year is opened (≤ 400 slim rows), and its latest 100
  from `teamResults` (`meetings.history`, also the form on match and compare pages). The
  head-to-head reads `results` by the pair (`by_teams_and_at`, at most 200 each way). Nothing
  reads a range with `.collect()`.
- **Coverage.** A team's page says "Kiming has Vitality's series since November 2018, from
  PandaScore." and, while the backfill reads, "It is still filling in 2019 and earlier."; the
  head-to-head says how far back the game's series are complete (`backfill.coverage`).
- **Not done here.** Rating history and seasons over past years (the weekly walk still writes 26
  weeks; a walk over ten years would write millions of points into the store: a decision of its
  own). Editions whole (phase 2) resume in the same slot when phase 1 is done. The backtest of
  Valorant, Dota 2 and Siege on the longer history (`scripts/research/ratings/gate.ts`,
  RATINGS.md §5.4) waits for the backfill.

### 4.3 What it costs: during the backfill and afterwards [assume, from 3.1 and 3.2]

Per day, added to today's use.

| Phase / state             | Source requests a day                                     |               Convex calls | Convex DB I/O                | Convex storage added (total)  |        R2 class A (writes) |        R2 stored (total) |                        Workers requests |
| ------------------------- | --------------------------------------------------------- | -------------------------: | ---------------------------- | ----------------------------- | -------------------------: | -----------------------: | --------------------------------------: |
| 0 Foundation              | 0                                                         |                          0 | −10 MB (ratings incremental) | ~5 MB (manifest)              |                          0 |                        0 |                                       0 |
| 1 Series, all years       | PandaScore ~1,800 in all, at 300 an hour                  |                       ~600 | < 5 MB                       | ~40 MB (teams, players, slim) |                    ~60,000 |                  ~0.1 GB |                                  ~1,200 |
| 2 Editions whole          | PandaScore ~9,600                                         |                     ~1,000 | < 10 MB                      | +20 MB (event rows)           |                    ~10,000 |                  +0.1 GB |                                    ~200 |
| 3 League since 2011       | Leaguepedia ≤ 1,000                                       |                       ~400 | < 5 MB                       | +5 MB                         |                     ~8,000 |                 +0.15 GB |                                    ~200 |
| 4 Chess since 2020        | Lichess 82 files once; ≤ 4,000 API                        |       ~100 (or 0 if local) | < 5 MB                       | +25 MB (players)              |   ~200,000 (over the week) |                    +1 GB |                          ~4,000 at peak |
| 5 Rocket League depth     | start.gg ≤ 2,000; ballchasing ≤ 5,000                     |                       ~500 | < 5 MB                       | +2 MB                         |                     ~2,000 |                 +0.02 GB |                                     ~50 |
| 6 CS2 free depth          | Wikipedia ~100; GitHub ~300 once                          |                        ~50 | < 1 MB                       | 0                             |                       ~500 |                       ~0 |                                     ~10 |
| 7 Trackmania since 2020   | Nadeo ≤ 3,000                                             |                       ~300 | < 5 MB                       | +5 MB (drivers)               |                     ~1,000 |                 +0.01 GB |                                     ~30 |
| **Afterwards, every day** | As today, plus ~20 Leaguepedia and 1 Lichess file a month |                    **~50** | **≈ −10 MB** (net saving)    | stays under ~0.3 GB           |             ~500 (sealing) | ~1.2 GB, +~20 MB a month | 0 (custom domain) or ~10,000 (Function) |
| **Free plan**             | —                                                         | 33,000 a day (1 M a month) | 33 MB a day (1 GB a month)   | 0.5 GB                        | 33,000 a day (1 M a month) |                    10 GB |                           100,000 a day |

What the table says:

- **Convex** stays far inside its free plan for the backfill itself: the jobs write to R2, and
  Convex holds only cursors, entities and slim rows. Steady state is cheaper than today, because
  the daily full read of `results` goes. The risk is not history; it is today's live jobs. If the
  usage page shows the free plan near its limits, the pay-as-you-go plan is the fix (section 7).
- **R2** writes peak during the chess week (one shard per round and per player); spread over a
  month it is about a fifth of the free million. Reads: with the cache in front, a few thousand
  class B a day at most for thousands of history page views; the free tier is 10 M a month.
- **Workers**: the writer adds at most a few thousand requests a day during the backfill. Served
  from a custom domain, history adds nothing after; through a Function, about one request per
  page view, cached or not.
- **Action compute**: a few minutes of action time an hour during the backfill, far inside the 20
  GB-hours a month [assume].

### 4.4 Checking that it is complete and right

| Check                                 | How                                                                                                                                                                                                                                                                                                                                                                                | When                                                      |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Counts against the source's own count | `pandascore:census` (editions per game and year, `X-Total`); Leaguepedia `COUNT(*)` per year; Lichess's game count per month on the download page; Nadeo's list length                                                                                                                                                                                                             | After each year of each phase; shown on the coverage page |
| Two sources on the same fact          | League: PandaScore vs Leaguepedia winners and days (as `leaguepedia.enrich` does). CS2: PandaScore vs Wikipedia for every Major (34 of 34 agreed on 2026-11-28); PandaScore vs Valve's match lists since 2024. RL: PandaScore vs start.gg game scores. Chess: archive results vs the organiser's standings (`/broadcast/{id}/players`), as `scripts/research/chess-check.mjs` does | Per event at sealing; disagreements to the health log     |
| Invariants on every shard             | A finished best-of-three has a winner with two games; every match id in a round exists; a player's games are in the dates of their stints; points sum to the round's scoring                                                                                                                                                                                                       | At sealing; a shard that fails is not sealed              |
| Identity                              | One team under one id across sources and years (a `sourceIds` table: source, its id, Kiming's id, who decided, when; it replaces matching by name and day and holds corrections of identity); renames kept as names by date                                                                                                                                                        | Before phase 3 merges Leaguepedia-only series             |
| Spot checks by hand                   | 20 random series a game a year against Liquipedia or HLTV in a browser (reading by program is not allowed there)                                                                                                                                                                                                                                                                   | Once per phase                                            |
| Integrity                             | The manifest holds each shard's hash and size; a weekly job reads 1 % of shards back and compares                                                                                                                                                                                                                                                                                  | Weekly                                                    |

### 4.5 Saying honestly what Kiming has

Coverage is worked out from the data at sealing, never written by hand, and stored in each
entity's index file and as a small row in Convex:

```json
{
  "team": "ps-team-3455",
  "game": "cs2",
  "series": { "from": "2016-03", "level": "results", "count": 1043, "of": 1043 },
  "maps": { "from": "2023-12", "level": "names-and-scores", "only": "Majors" },
  "lines": null,
  "sources": ["PandaScore", "Wikipedia", "Valve"]
}
```

What the pages say:

- On a team: "**Kiming has Vitality's matches since March 2016.** Maps for Majors only."
- On a player: "Career from 2018. Player numbers for League games only." — a missing kind of fact
  is named, not hidden behind an empty chart.
- On a rating or a record: "Over 1,043 series since 2016", so a number says what it rests on.
- Where a phase is still running: "Kiming is filling in 2019 and earlier", with no number that
  pretends to be final.
- One page per game, "What Kiming has": a grid of years against tiers, each cell the share of the
  source's count that is in, with the sources credited (PandaScore; Leaguepedia and Lichess under
  CC BY-SA, which the shards inherit; Wikipedia; Valve; Nadeo; start.gg; ballchasing).

---

## 5. Terms that bind the archive

- **CC BY-SA** (Leaguepedia 3.0, Lichess broadcasts 4.0, Wikipedia 4.0): shards built from them may
  be public; they carry the credit and stay under the same licence.
- **PandaScore**: its data only on Kiming's own site, credited. Public shards under a Kiming
  domain read by Kiming's app are the same standing as `world.json` today.
- **GRID**: may not be handed on raw or in bulk (terms 5.2), so **nothing of GRID goes into a
  shard**. League history comes from Leaguepedia and PandaScore; GRID stays a check and the live
  record on match pages.
- **ballchasing**: read through the API and do not copy the archive: only the series Kiming shows,
  and only the lines a page shows.
- **FIDE**: no reproduction without permission: ask before using its lists.

---

## 6. What was not verified, and how to settle it cheaply

| Open point                                                                       | How to settle                                                                                        |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| How far back PandaScore goes per game, and how many editions                     | `npx convex run pandascore:census` (about 30 requests); replaces every [assume] count in 3.1 and 4.2 |
| Convex use today (calls, I/O, storage)                                           | The usage page of the Convex dashboard                                                               |
| Whether R2 needs a payment method; whether `vincentmay.com` is a Cloudflare zone | The Cloudflare dashboard                                                                             |
| Leaguepedia's row cap per query for a bot                                        | One query with `limit=500` signed in                                                                 |
| What a broadcast archive game carries (FIDE ids, ratings, evaluations)           | Read the smallest month (2020-01, 629 kB)                                                            |
| Whether GRID Open Access has series before November 2026                         | One Central Data query for 2025                                                                      |
| Whether a dump of octane.gg's data survives                                      | A search; it would give Rocket League 2016–2023 in full                                              |

---

## 7. Decisions for the owner

| #   | Decision                                                                                                                                                                                                              | Recommendation                                                                                                                                                               |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Enable Cloudflare R2** for the archive (a new product in Cloudflare; probably needs a payment method on file, free up to 10 GB)                                                                                     | **Yes.** It is the cheapest place for cold data and serves through the cache Kiming already uses. Fallback: Convex file storage behind the cache                             |
| 2   | Serve history from a subdomain of the bucket (needs the zone on Cloudflare) or through a Pages Function                                                                                                               | **Subdomain** if the zone is there: no Worker requests at all                                                                                                                |
| 3   | Move sealed events' matches out of the hot tables into their shards ("nothing lost" instead of "nothing removed")                                                                                                     | **Yes.** The event row stays and points to its shard; nothing disappears from any page                                                                                       |
| 4   | **Convex pay-as-you-go (Starter)**: no base fee, $0.22 per GB beyond the free storage and I/O, $2.20 per million calls beyond one million                                                                             | **Yes, now.** On the free plan a limit makes writes fail, which would stop live data. At Kiming's size it costs about $0–2 a month. Professional ($25 a month) is not needed |
| 5   | Chess archive: a one-off importer run on the owner's machine (no new library), or inside Convex                                                                                                                       | **The local importer**, once; monthly files after that by a job                                                                                                              |
| 6   | FIDE rating lists                                                                                                                                                                                                     | **Ask FIDE** for permission; until then ratings over time from the games' own headers                                                                                        |
| 7   | CS2 maps and player lines outside the Majors: BALLDONTLIE at 39.99 $ a month (from 2023, rights not cleared), PandaScore Historical at 400 € a month per game (data deleted on cancelling), or wait for HLTV's answer | **Not now.** No option is both cheap and clean. Revisit if HLTV or PandaScore answers the drafted emails with a hobby rate                                                   |
| 8   | Liquipedia                                                                                                                                                                                                            | Free plan **refused on 2026-11-16**; only Enterprise, price not published. **Do not re-apply**; at most one email asking Enterprise's price, to know it                      |
| 9   | Trackmania names: register a Trackmania OAuth app with the Ubisoft account                                                                                                                                            | **Yes**, before phase 7, or 7,000 cups show account ids                                                                                                                      |
| 10  | Order of phases                                                                                                                                                                                                       | **0 → 1 → 2**, then 3, 4, 5, 6, 7 side by side. Phase 1 alone gives ratings and head-to-head across all years within days of phase 0                                         |

Nothing else here costs money or needs a new service. Workers' paid plan ($5 a month) is needed
only if visits push the Functions past 100,000 requests a day, which the subdomain avoids.

---

## 8. Historic chess before 2020, and the oldest esports history

Research of 2026-11-30, added after the owner asked: "Will I be able to view games from Robert James
Fischer? Will I be able to view games from Mikhail Tal? Will I be able to do that and view all sorts
of statistics in all the other games?" and then widened it: "in the best case we would have ALL the
historic data and all the current data for everything we support." Nothing in the code or the
deployment was changed. Evidence marks as at the top of this file. Nothing here is legal advice;
where the law decides, the reasoning is given so a lawyer could check it quickly.

### 8.0 The short answer

1. **Yes, Kiming can show Fischer's and Tal's games, with moves, legally and for free.** The best
   source is **Lumbra's Gigabase** (over 13 million over-the-board games back to the 19th century,
   free, **CC BY-NC 4.0**, made in Germany). [read] **PGN Mentor** has a ready file per player:
   **Fischer 827 games (1955–1972, three in 1977, the 1992 match)** and **Tal 2,431 games
   (1952–1992, every year)** [ran: downloaded and counted]. That is Fischer's competitive career
   nearly complete and the large majority of Tal's.
2. **The Lichess masters explorer is not the way to get them.** It holds 2,997,412 games, but only
   **988 before 1971** [ran], it cannot list games by player, and it answers one position at a
   time. It is right for an opening explorer on the board, not as the archive.
3. **The Week in Chess, chessgames.com, KingBase and Caissabase are out.** TWIC is "free for
   personal use only. All rights are reserved" [read]; chessgames.com refuses programs outright
   (HTTP 403/405 on every page) [ran]; KingBase's and Caissabase's domains are now a parked page
   and a casino advert [ran].
4. **One condition:** CC BY-NC means **non-commercial**. As long as Kiming has no ads, no paid
   tier and no sponsorship, it may publish the games with credit. If Kiming ever earns money,
   Lumbra's commercial licence is needed (price not published; ask `business@lumbrasgigabase.com`).
   This is decision 11 below.
5. **When:** after phase 0 (the shards in R2, about a week of building) and decision 11, the
   import itself is **about three days of work and one afternoon of running**: one file the owner
   downloads by hand (2.57 GB), no API calls. So, counted from the owner's yes on R2 and on
   "non-commercial", **Fischer and Tal are on Kiming in about two weeks**, with careers,
   head-to-heads, openings and results by year.
6. **Esports' oldest eras** (8.5): placements and prize money back to 2000 for every game are free
   from **Esports Earnings** (commercial use allowed, a free key). League is already complete
   from 2009 through Leaguepedia. Match-level CS 1.6, early CS:GO, RLCS seasons 1–4 and
   Trackmania's LAN events exist only at **Liquipedia** (a data plan of 49 $ a month per data type
   per game, if it is sold again) or by permission (HLTV, octane's former team, Nadeo).
7. **The map of everything** (every game × every kind of fact × every era) is 8.6; the cheapest
   path to 100 % per game is 8.7; the emails worth sending, ranked, are 8.8; the owner's decisions
   11–15 are 8.9.

### 8.1 Sources of historic over-the-board chess

| Source                                                                                                                                                                    | What it has                                                                                                                                                                                                                                                                                                                                                                                                                 | Terms, read today                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Verdict                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Lumbra's Gigabase** ([site](https://lumbrasgigabase.com/), [downloads](https://lumbrasgigabase.com/download-area-de/), [sources](https://lumbrasgigabase.com/quellen/)) | "OTB-Datenbank: Über 13 Millionen Partien", cleaned and deduplicated, a monthly release (2026-11-11 the latest). "OTB Complete" is **one PGN of 2.57 GB as 7z**; also "OTB Elite – ELO > 2400" (207 MB), "OTB 2020-2024" (367 MB), opening books by period including "Games until 1899" [read]. Each game has a `Source` tag; games in conflict (colours swapped, FIDE ids disagreeing) are quarantined, not guessed [read] | "Hauptdatenbank: CC BY-NC 4.0 \| Separate Lichess-Daten: CC BY-SA 4.0". "Du darfst die Daten nutzen und weitergeben, wenn du die Urheber nennst und die Daten nicht kommerziell verwendest. Für kommerzielle Nutzung ist eine gesonderte Lizenz erforderlich." The commercial licence forbids end users bulk-exporting PGN; free during development [read]. Downloads need a click of consent and a check "dass dieser Download nicht automatisiert gestartet wird" [read], so the owner downloads by hand. Made by Michael Jansen, in Germany [read: imprint page, German site] | **The source.** Non-commercial use with credit; the shards built from it carry CC BY-NC 4.0                                                                          |
| **PGN Mentor** ([files](https://www.pgnmentor.com/files.html))                                                                                                            | 250 player files with 499,021 games (players overlap), plus openings and events, e.g. every world championship match from 1886 [ran: page counted]. **Fischer 827, Tal 2,431, Morphy 211, Anderssen 681, Lasker 900, Capablanca 597, Alekhine 1,661, Botvinnik 891** [read]. Fischer's file: 540 kB of PGN, 827 games, every year 1955–1972, 1977 (3), 1992 (30) [ran]                                                      | "The files below are available for download, completely free. Enjoy!"; no licence stated; "Copyright © 2025 64 Squares"; contact sales@pgnmentor.com [read]                                                                                                                                                                                                                                                                                                                                                                                                                      | **A check, and a fallback.** Free to download, not licensed for republishing. Use to verify that Lumbra's career files are complete; ask before publishing its files |
| **Lichess masters explorer** (`explorer.lichess.ovh/masters`, `/masters/pgn/{id}`)                                                                                        | **2,997,412 games**, both players rated 2200+, 1952 to 2025: 988 before 1971, 56,028 in 1971–79, 153,183 in the 1980s, 465,390 in the 1990s, 743,649 in the 2000s, 898,371 in the 2010s, 679,803 since 2020 [ran]. Per position: move statistics and the top games; a game's PGN by id (headers and moves, `WhiteElo`, no annotations) [ran: Tal–Darga, Munich 1958]                                                        | Open, CORS for any origin, cached three hours [ran]. The API description now lists an OAuth token as its security, though calls without one answered today [read, ran]. Lichess's terms allow "personal or commercial use … in your own applications" within reasonable limits [read]. No player filter (`player=` is ignored [ran]); no bulk download; where the masters games come from and under which licence is not stated [read: README]                                                                                                                                   | **An opening explorer on the board**, read live by the visitor's browser. Not the archive: too thin before 1971 and cannot be listed by player                       |
| **The Week in Chess** ([archive](https://theweekinchess.com/twic))                                                                                                        | A weekly PGN since 1994, issue 1672 on 2026-11-23; the page lists issues 1600–1672; issue 1671 alone is 7,379 games (2.2 MB zipped) [ran]. "Over 4 million games" in all [read, quoted on Lumbra's site]                                                                                                                                                                                                                    | "TWIC magazine is free for personal use only. All rights are reserved." [read]. Lumbra removed TWIC's games from its own database out of respect for TWIC's donations [read]                                                                                                                                                                                                                                                                                                                                                                                                     | **No.** Not without Mark Crowther's written permission, which is worth asking only if Lumbra turns out to lack 1994–2019 games                                       |
| **chessgames.com**                                                                                                                                                        | The best-known site; about a million games [assume]                                                                                                                                                                                                                                                                                                                                                                         | Every page, including terms and robots.txt, answered 403/405 to programs [ran]; its terms claim "exclusive right, title and interest to the contents of Site" [read: search excerpt of chessgames.com/terms.html]                                                                                                                                                                                                                                                                                                                                                                | **No**                                                                                                                                                               |
| **KingBase** (2.1 M games, 1990–2019), **Caissabase** (about 5 M)                                                                                                         | Were the free databases of the 2010s                                                                                                                                                                                                                                                                                                                                                                                        | kingbase-chess.net is a parked domain; caissabase.co.uk now shows casino adverts [ran]. Their games survive inside Lumbra ("Historical Archive", e.g. "Kingbase im Jahr 2019") [read]                                                                                                                                                                                                                                                                                                                                                                                            | **Dead.** Covered by Lumbra                                                                                                                                          |
| **Lichess Elite Database**                                                                                                                                                | Lichess online games of players rated 2400+                                                                                                                                                                                                                                                                                                                                                                                 | CC0 [read: Lumbra's sources page]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Online blitz, not history; not needed                                                                                                                                |
| **FIDE rating lists**                                                                                                                                                     | Monthly since 2015 as files [read in section 2.4]; player pages with history                                                                                                                                                                                                                                                                                                                                                | "without the written permission of FIDE" [read in 2.4]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | **Ask FIDE** (unchanged)                                                                                                                                             |
| **OlimpBase** ([Elo lists](https://www.olimpbase.org/Elo/summary.html))                                                                                                   | FIDE's lists 1971–2001 scanned and typed, "source file with 1967-2001 data (5 MB)", names unstandardised, "hundreds of bugs" [read]                                                                                                                                                                                                                                                                                         | "provided for free download"; no licence; the lists are FIDE's publications [read]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | **With FIDE's permission**, the source for ratings 1971–2001                                                                                                         |
| **Wikipedia, Wikisource**                                                                                                                                                 | A few hundred famous games written out in articles (e.g. the "Game of the Century") [assume]                                                                                                                                                                                                                                                                                                                                | CC BY-SA 4.0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Not needed; Lumbra has them                                                                                                                                          |
| **ChessBase Mega Database**                                                                                                                                               | About 11 M games with annotations                                                                                                                                                                                                                                                                                                                                                                                           | Paid each year; licensed for personal use [assume]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | No                                                                                                                                                                   |

### 8.2 Copyright and database right, for an owner in the EU

- **The moves of a game are facts.** Who played, when, where, the moves and the result are not a
  work of authorship; Lumbra states the same ("Reine Partienotationen … sind Sachdaten und
  unterliegen weltweit keinem Urheberrecht") [read]. **Annotations are works**: comments and
  variations written by an annotator are protected. Kiming keeps headers, moves and the result and
  **strips every comment and variation** on import.
- **A collection can carry the EU database right** (Directive 96/9/EC art. 7; in Germany §§ 87a–87e
  UrhG): a maker who invested substantially in obtaining, checking or presenting the data can
  forbid taking all or a substantial part. It protects only makers who are nationals or residents
  of the EEA (art. 11) [assume: the directive's text, not read today]. So:
  - **Lumbra** (Germany) has the right, and grants it under CC BY-NC 4.0, whose section 4 licenses
    database rights on the same conditions [assume: CC 4.0 text]. Taking all of it is allowed,
    non-commercially, with credit, and the result stays CC BY-NC.
  - **TWIC** (United Kingdom): since 2021 UK makers can no longer claim the database right in the
    EU [read: commentary on the Commission's Brexit notice, e.g.
    [Pinsent Masons](https://www.pinsentmasons.com/out-law/news/brexit-no-deal-hit-copyright-database-owners)],
    but its terms ask for personal use only, and Kiming respects that.
  - **PGN Mentor, chessgames.com** (United States [assume]): no EU database right; US law protects
    a compilation only for original selection, which a career file hardly has. What binds is the
    sites' own terms and courtesy; chessgames.com refuses programs, PGN Mentor gives no licence.
- **Licences do not mix in one file.** Lichess broadcasts are CC BY-SA 4.0, Lumbra is CC BY-NC
  4.0; the two cannot be combined into one work. So historic games get **their own shards**
  (`chess/otb/…`) credited to Lumbra, and broadcast games keep theirs (`chess/round/…`). A player's
  page reads both and shows both credits. From 2020, where both have a game, the broadcast copy
  wins (it has clocks and evaluations).

### 8.3 Fischer and Tal, counted

|                         | PGN Mentor [ran]                                                                                                                                                                                                                                                                                                                                     | Lichess masters [ran]                                          | Lumbra                                                   | What is missing                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **Fischer** (1943–2008) | **827 games**: 1955 5, 1956 44, 1957 70, 1958 34, 1959 80, 1960 68, 1961 30, 1962 79, 1963 32, 1964 37, 1965 34, 1966 47, 1967 45, 1968 31, 1969 1, 1970 99, 1971 37, 1972 21, 1977 3, 1992 30. Events: US championships (90), the 1962 Candidates, Interzonals, Buenos Aires, Mar del Plata, Herceg Novi blitz 1970, the 1972 match, the 1992 match | A few hundred at most: only 988 games before 1971 in all [ran] | Not counted: the download is by hand. To count on import | Simuls, casual and many blitz games; nearly all serious games are in [assume]    |
| **Tal** (1936–1992)     | **2,431 games**, every year 1952–1992, the most in 1973 (112) and 1988 (107) [ran]                                                                                                                                                                                                                                                                   | As above, few before 1971                                      | To count on import                                       | Part of his many blitz games; collections elsewhere quote "about 2,800" [assume] |

The acceptance test on import: for each of Fischer, Tal and the other world champions, Lumbra's
games per year are at least PGN Mentor's (matched by the moves), and the 1972 and 1992 matches are
whole. A shortfall is written to the coverage file ("Kiming has 811 of Fischer's games"), never
hidden.

### 8.4 Phase 8: historic chess (proposed)

|                     |                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Prerequisites**   | Phase 0 (R2 and the writer); decision 11 (non-commercial)                                                                                                                                                                                                                                                                                                                                                                                |
| **Source requests** | **One** download of "OTB Complete" (2.57 GB 7z), by the owner in a browser; unpacked with 7-Zip (a desktop program, not a library in the code). Optionally PGN Mentor's world champions (about 15 small zips) for the check. **No API calls.** After that, Lumbra's monthly update file, by hand, a few times a year                                                                                                                     |
| **Scope**           | Recommended: **every game before 1971**, and from 1971 every game in which **both players are rated 2200 or more, or either is titled** (the masters line Lichess uses), up to 2019. About **3 million games** [assume: Lichess's masters count as a guide]. Everything (13 M+, mostly amateur games) is possible later at about three times the size                                                                                    |
| **Importer**        | `scripts/history/otb.mjs`, run once on the owner's machine, like the phase-4 importer: reads the PGN as a stream, strips comments and variations, drops games not in scope, maps names to Kiming players (FIDE id where the game has one; a name map for players before FIDE ids, seeded from Wikidata's chess ids), checks each game's moves with chessops (already used by the app), groups by event, writes shards through the writer |
| **Shards**          | `chess/otb/event/<id>.<hash>.json` (an event's games with moves and the standings worked out from them), `chess/otb/player/<id>/<decade>.<hash>.json` (a player's games without moves, for lists and statistics), `chess/otb/player/<id>/stats.<hash>.json` (derived), `index/chess-player/<id>.json` (coverage, credits). About 150,000 events and 60,000 players with ten games or more [assume]                                       |
| **Size**            | 3 M games × about 650 bytes of moves (Fischer's file averages 653 bytes a game [ran]) plus 300 bytes of headers: about 2.9 GB as JSON, **about 0.7 GB gzipped** [assume]. All 13 M games: about 3 GB gzipped                                                                                                                                                                                                                             |
| **R2**              | About **250,000 class A writes once** (a quarter of a month's free million; spread over a week) and **+0.7 GB stored**, so the archive is about 1.9 GB of the 10 GB free. **$0 a month.** All 13 M games would still fit (about 4.2 GB in all); past 10 GB it is $0.015 a GB-month                                                                                                                                                       |
| **Convex**          | Only the slim player rows of players Kiming does not know yet (about 60,000 × 300 bytes ≈ 18 MB) so that search finds Tal; a few hundred calls. Nothing per game                                                                                                                                                                                                                                                                         |
| **Workers**         | 5,000 writer requests (50 shards each), within one day's 100,000                                                                                                                                                                                                                                                                                                                                                                         |
| **Time**            | About **three days of building** (importer, two shard kinds, the player page's history section, the coverage line), **one afternoon of running**, one day of checking (8.3's test, 20 games by hand against a book or PGN Mentor)                                                                                                                                                                                                        |
| **Credit**          | On every page with historic games: "Historic games: Lumbra's Gigabase, CC BY-NC 4.0", linked; in the about page as well                                                                                                                                                                                                                                                                                                                  |

**What it enables** (all worked out from the shards, in an action or on the owner's machine,
never by reading Convex tables):

- **Every game on the board**, from the 1850s on: Morphy, Anderssen, Steinitz, Lasker, Capablanca,
  Alekhine, Botvinnik, Tal, Fischer, Karpov, Kasparov, with the existing board, and Stockfish in the
  visitor's browser on demand (nothing stored).
- **Careers**: games, wins, draws and losses per year; per event with place and score; with White
  and with Black; streaks (longest unbeaten run); best events by performance (from 1971, when
  ratings exist).
- **Opening repertoires**: what a player played with each colour, by ECO code and by the first
  moves, and how it changed by decade, with the score in each line. Worked out today from PGN
  Mentor's file as a sample [ran]: Fischer opened **1. e4 in 396 of his 433 White games (91 %)**;
  against 1. e4 he answered **1… c5 in 114 of 131**, and **72** of those were Najdorfs (B90–B99).
- **Head-to-head over a career**: Fischer–Spassky, Tal–Botvinnik, Karpov–Kasparov, every game
  between two players, by year and by event.
- **Ratings over time**: from 1971 from the games' own `WhiteElo`/`BlackElo` (each game says the
  rating at the time); FIDE's lists 1971–2001 (OlimpBase) and from 2001 only with FIDE's
  permission. Before 1971 there is no official rating; Kiming could compute its own historic
  rating from results with its rating model, shown as "Kiming's estimate", never as FIDE's.
- **The opening explorer** from Lichess's masters database, live per position, beside any game.
- **Links to today**: a current player's page runs on from their historic games (Lumbra up to 2019) into the Lichess broadcasts (2020 on), one career, two credits.

### 8.5 The oldest esports history, per game

What exists before the sources in section 2 begin. [read] marks pages read today (live, or a
Wayback copy where the live page is behind a captcha, said so).

- **One new free source for every early era: [Esports Earnings](https://www.esportsearnings.com/)**.
  Placements and prize money per team and player, **no match scores**: CS 1.6 1,029 events from
  2000-12-09, CS:GO 7,112 from 2012, League 3,041 from 2010-09-05, Rocket League 5,626 from
  2015-08-02, Trackmania Nations 18 (2006–2008), Nations Forever 86 (2008–2024), TM² Stadium 286
  (2013–2020) [read]. Terms: "You are granted permission to use the site's materials for both
  personal and commercial use" (not logos or images); the API needs a free key (a sign-up), at most
  one call a second, and asks that results be stored locally ([terms](https://www.esportsearnings.com/terms-of-use),
  [API](https://www.esportsearnings.com/apidocs)) [read]. **This fills "season performance" and
  "prize by place" back to 2000 for every game**, which nothing else free does.
- **Liquipedia's data API has published prices after all** [read: Wayback copy of
  liquipedia.net/api, 2026-06-18]: **Basic 49 USD a month per data type per game**, "Only
  available to non-commercial entities and NPOs", 1,000 requests an hour; Premium 199 USD per data
  type. On 2026-11-16 the owner saw Basic and Premium as "temporarily unavailable" (DATA-SOURCES),
  so whether Basic can be bought today must be asked. Its counts [read: siteinfo]: Counter-Strike
  19,711 tournaments, 360,174 matches, 555,536 games (map level), 2.8 M player rows; Rocket League
  14,485 tournaments, 394,087 matches; Trackmania 2,702 tournaments, 17,554 matches. Content is
  CC BY-SA 3.0; its wiki API is "not supported" for non-editing use and reading HTML by program
  "is not permitted" [read].

| Game, era                                                                                                         | What exists                                                                                                                                                                                                                                                                                                                         | Terms                                                                           | Verdict                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CS 1.6** (1999–2013)                                                                                            | Esports Earnings placements; Wikipedia (CPL, WCG, ESWC, IEM seasons, "Counter-Strike in esports") for winners and top places [read]; Liquipedia matches and maps                                                                                                                                                                    | Esports Earnings free; Wikipedia CC BY-SA 4.0; Liquipedia paid or by permission | **Placements: yes. Match results and maps: only through Liquipedia.** HLTV's terms forbid "data mining or web scraping" (clause 2.2, 2025-01-27) [read: Wayback]; the HLTV demo archives on archive.org (93 GB) and the Kaggle sets scraped from HLTV have no rights to give [read] |
| **CS:GO before PandaScore** (2012 to about 2016)                                                                  | PandaScore says "All from 2015 to now" across its games [read: pandascore.co/stats]; `pandascore:census` settles CS:GO's first match. Wikipedia Majors since 2013 with maps (in plan, phase 6)                                                                                                                                      | —                                                                               | **Majors: yes. Other series 2012–2015: only through Liquipedia.** Valve's Steam tournament API (Majors' layout) needs a free Steam key; its depth untested [read]                                                                                                                   |
| **League before 2011**                                                                                            | Leaguepedia has 42 tournaments before Worlds Season 1 (Baron Nashor Cup 2009-08-15, WCG 2010, ESL Major Series, IEM Hanover 2011, Go4LoL), 526 placements, 135 matches, 28 scoreboards [read: Cargo]                                                                                                                                | CC BY-SA 3.0 (in use)                                                           | **Complete already**; phase 3 takes it in by starting its date range at 2009                                                                                                                                                                                                        |
| **Rocket League before 2018** (RLCS 1–4, 2016–2017)                                                               | octane.gg is gone, but the **Wayback Machine holds about 8,400 match pages and 1,300 event pages**, with the data as JSON inside the page [read]. No dump survives (GitHub repositories hold code only) [read]. Kaggle: RLCS seasons 5–9 parsed from replays (from 2018), ODbL [read]. Wikipedia RLCS: seasons and champions [read] | octane published no licence [assume]; archive copies do not grant one           | **Placements: yes (Esports Earnings, Wikipedia). Series and games: ask octane's former team** (their Discord [assume]) to use the archived data, or Liquipedia. From season 5: Kaggle under ODbL                                                                                    |
| **Trackmania before July 2020** (Nations ESWC 2006–, Nations Forever, TM² Stadium 2013–2020, ZrT, TMGL 2020–2022) | Esports Earnings placements (390 events) [read]; Liquipedia; ManiaExchange has maps and records, no competitions; ManiaPlanet's web services answer partly, with no competition data; Dedimania records only [read]                                                                                                                 | ManiaExchange terms have no data licence and no ban on its API [read]           | **Placements: yes. Match results: Liquipedia only.** Map pictures and names from ManiaExchange for the maps of the TM2020 era                                                                                                                                                       |
| **VODs, every game**                                                                                              | Organisers' YouTube channels: ESL, DreamHack, PGL, BLAST (CS); LoL Esports; Rocket League Esports (RLCS from 2016); Trackmania; ZeratoR (ZrT) [assume]                                                                                                                                                                              | YouTube embedding is allowed unless the channel turns it off [assume]           | **Links and embeds, never copies**; 1.6-era videos are mostly fan uploads, so links only                                                                                                                                                                                            |

### 8.6 Completeness map: every game × every kind of fact × every era

Key: **F** free and permitted (source) · **P** paid (price) · **A** ask (whom) · **—** nothing
exists · ✓ in Kiming today or in phases 1–7.

**Chess**

| Kind                      | Before 1971                                                 | 1971–2019                                                  | 2020 on                        | Live      |
| ------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------ | --------- |
| Results, games with moves | F Lumbra (phase 8)                                          | F Lumbra (phase 8)                                         | ✓ Lichess broadcasts (phase 4) | ✓         |
| Events, standings         | F worked out from Lumbra's games (no official cross-tables) | F as before; A chess-results.com for organisers' tables    | ✓ Lichess                      | ✓         |
| Player statistics         | F derived (8.4)                                             | F derived                                                  | F derived                      | ✓         |
| Ratings over time         | — official ratings did not exist; Kiming's own estimate     | F game headers; A FIDE for its lists (OlimpBase 1971–2001) | ✓ headers; A FIDE              | ✓ current |
| Opening explorer          | F Lichess masters, live                                     | F Lichess masters, live                                    | F                              | F         |
| Video                     | —                                                           | Links only                                                 | Links (broadcasters' channels) | ✓ Lichess |

**Counter-Strike**

| Kind                         | 1.6 (2000–2013)                                                 | CS:GO to ~2015                              | CS:GO 2016–2023, CS2                                                                                                                | Live                            |
| ---------------------------- | --------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Series results               | A/P Liquipedia                                                  | A/P Liquipedia; F Wikipedia for Majors      | ✓ PandaScore (phase 1)                                                                                                              | ✓                               |
| Maps, scores                 | A/P Liquipedia                                                  | F Majors (Wikipedia) ✓; rest A/P Liquipedia | F Majors ✓; P BALLDONTLIE 39.99 $/month from 2023, or P PandaScore Historical 400 €/month (delete on cancel); A HLTV, bo3.gg, BLAST | ✓ PandaScore free (live scores) |
| Player statistics            | A HLTV (or Liquipedia's 2.8 M player rows, P)                   | A HLTV                                      | P BALLDONTLIE from 2023; P PandaScore Historical; A HLTV, bo3.gg                                                                    | P                               |
| Rosters with dates           | A/P Liquipedia                                                  | A/P Liquipedia                              | ✓ PandaScore per event (phase 2), Valve from 2024                                                                                   | ✓                               |
| Events, brackets, placements | F Esports Earnings (placements, prize); brackets A/P Liquipedia | same                                        | ✓ PandaScore (phase 2)                                                                                                              | ✓                               |
| Rankings over time           | A HLTV (since 2015 [assume])                                    | A HLTV                                      | ✓ Valve from 2024 (phase 6); A HLTV before                                                                                          | ✓ Valve                         |
| Video                        | Links                                                           | Links                                       | Links                                                                                                                               | Links                           |

**League of Legends**

| Kind                                   | 2009–2010                             | 2011 on                                  | Live                            |
| -------------------------------------- | ------------------------------------- | ---------------------------------------- | ------------------------------- |
| Series and games, drafts, player lines | ✓ Leaguepedia (phase 3, from 2009)    | ✓ Leaguepedia, PandaScore                | ✓ lolesports, GRID (check only) |
| Rosters with dates                     | ✓ Leaguepedia                         | ✓ Leaguepedia `Tenures`, `RosterChanges` | ✓                               |
| Events, placements, prize              | ✓ Leaguepedia; F Esports Earnings     | ✓                                        | ✓                               |
| Rankings over time                     | — (no official ranking exists)        | Kiming's own ratings (phase 1)           | ✓                               |
| Video                                  | Links (LoL Esports, partial for 2011) | Links                                    | ✓                               |

**Rocket League**

| Kind                        | 2015–2017 (RLCS 1–4)                                     | 2018–2020                                               | 2021 on                                       | Live  |
| --------------------------- | -------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------- | ----- |
| Series results              | A octane's former team (Wayback archive); A/P Liquipedia | ✓ PandaScore (if its RL reaches; census)                | ✓ PandaScore, start.gg                        | ✓     |
| Games, goals                | as above                                                 | F Kaggle RLCS 5–9 replays (ODbL); start.gg where hosted | ✓ start.gg, ballchasing (phase 5); A BLAST    | ✓     |
| Player statistics           | as above                                                 | F Kaggle (ODbL)                                         | ✓ ballchasing (only what pages show); A BLAST | ✓     |
| Rosters, events, placements | F Esports Earnings, Wikipedia; brackets A/P Liquipedia   | ✓ PandaScore                                            | ✓                                             | ✓     |
| Rankings over time          | — (none official)                                        | Kiming's ratings                                        | Kiming's ratings                              | ✓     |
| Video                       | Links (RLCS from season 1)                               | Links                                                   | Links                                         | Links |

**Trackmania**

| Kind          | Nations, Forever (2006–2012)                    | TM² (2013–2020), TMGL              | TM2020 cups (July 2020 on)         | LAN and pro events today (TMWT, EWC)                     |
| ------------- | ----------------------------------------------- | ---------------------------------- | ---------------------------------- | -------------------------------------------------------- |
| Results       | F Esports Earnings (placements); A/P Liquipedia | F Esports Earnings; A/P Liquipedia | ✓ Nadeo (phase 7)                  | A/P Liquipedia; A Nadeo (trackmania-esports@ubisoft.com) |
| Times, rounds | —                                               | —                                  | ✓ Nadeo                            | A Nadeo                                                  |
| Maps          | F ManiaExchange                                 | F ManiaExchange                    | ✓ Nadeo; F ManiaExchange           | F                                                        |
| Players       | F Esports Earnings                              | F Esports Earnings                 | ✓ Nadeo + OAuth names (decision 9) | A                                                        |
| Video         | Links                                           | Links (ZrT on ZeratoR's channel)   | Links                              | Links                                                    |

### 8.7 The cheapest path to 100 %, per game

| Game              | Free path, and what it leaves out                                                                                                                                                                                                    | Cheapest way to close the rest                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Chess**         | Phases 4 and 8: **every game with moves from the 1850s to today**, careers, openings, head-to-heads. Leaves out FIDE's official rating lists and organisers' cross-tables                                                            | **Free**: FIDE's permission (ratings), chess-results.com's permission (tables). **Commercial use later**: Lumbra's licence (price on request)                                                                                                                                                                                                                                                                                     |
| **League**        | Phases 1–3 and Esports Earnings: **effectively 100 %** from 2009                                                                                                                                                                     | Nothing to buy                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **CS**            | PandaScore series from about 2016, Majors with maps since 2013, Valve's rankings from 2024, placements and prize back to 2000. Leaves out: 1.6 and early CS:GO matches, maps outside Majors, player statistics, rankings before 2024 | **Liquipedia Basic, if it is sold again**: 49 $/month per data type (matches, then placements, then squads…) for CS = about 150 $/month for three types [assume], non-commercial only; a few months fill the past if the licence lets Kiming keep what it took (to ask). **HLTV permission** (maria@hltv.org) is the only route to historic player statistics and rankings before 2024. BALLDONTLIE (39.99 $) covers 2023 on only |
| **Rocket League** | PandaScore, start.gg, ballchasing, Kaggle from season 5, Esports Earnings placements. Leaves out: series and games of seasons 1–4                                                                                                    | **Ask octane's former team** (free if they agree: the archive exists on the Wayback Machine). Else Liquipedia Basic for RL. BLAST for 2021-on depth (partnerships@blast.tv)                                                                                                                                                                                                                                                       |
| **Trackmania**    | Nadeo cups since 2020, ManiaExchange maps, Esports Earnings placements back to 2006. Leaves out: LAN and pro events' matches (TMWT, TMGL, ZrT, ESWC)                                                                                 | **Ask Nadeo** (trackmania-esports@ubisoft.com) for TMWT and TMGL results; Liquipedia for the rest                                                                                                                                                                                                                                                                                                                                 |

### 8.8 Permissions worth asking for, ranked by what they unlock per email

1. **Lumbra's Gigabase** (`business@lumbrasgigabase.com`): only if Kiming may ever earn money;
   ask the price of the commercial licence and confirm that a public site showing games (with no
   bulk export) is allowed. Unlocks: chess history with no "non-commercial" condition.
2. **Liquipedia** (form at liquipedia.net/api): ask whether Basic (49 $/month per data type, per
   game) can be bought now for CS, RL and Trackmania, and **whether data taken during a paid month
   may be kept after it ends**. Unlocks: CS 1.6 and early CS:GO, RLCS 1–4, Trackmania LANs, rosters
   with dates and prize by place for all. The biggest single unlock.
3. **HLTV** (maria@hltv.org, sales and partnerships): a hobby licence for historic results, maps,
   player statistics and its ranking history. Unlocks the CS depth nothing else has. Likely paid or
   no; worth one email.
4. **FIDE** (its office, via fide.com): permission to show its rating lists, historic and current.
   Unlocks official ratings over time from 1971 (with OlimpBase's typed lists) and from 2001.
5. **octane.gg's former team** (their Discord or GitHub [assume]): permission to use the archived
   RLCS data. Unlocks Rocket League 2016–2020 in full, goals and player lines included.
6. **Nadeo / Ubisoft** (trackmania-esports@ubisoft.com): results of TMWT, TMGL and the World Cup.
7. **BLAST** (partnerships@blast.tv) and **bo3.gg**: already asked or drafted (DATA-SOURCES); RL
   since 2021 and CS maps since 2020.
8. **PGN Mentor** (sales@pgnmentor.com): only if Lumbra lacks games PGN Mentor has.
9. **TWIC** (Mark Crowther, via theweekinchess.com): only if Lumbra lacks 1994–2019 games.
10. **chess-results.com**: drafted on 2026-11-28 (organisers' tables).

Esports Earnings needs no permission, only a free key (a sign-up: the owner's).

### 8.9 Decisions for the owner, added to section 7

| #   | Decision                                                                                                                                                      | Recommendation                                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 11  | **Is Kiming non-commercial** (no ads, no paid tier, no sponsorship) for the foreseeable future? Lumbra's CC BY-NC, Liquipedia Basic and GRID all depend on it | **Yes, say so in writing in the about page.** It unlocks chess history for free. If that changes, ask Lumbra's price first |
| 12  | **Phase 8: historic chess** from Lumbra's Gigabase, scope "masters" (about 3 M games, 0.7 GB) or "everything" (13 M+, about 3 GB)                             | **Masters scope now**, everything later if wanted. The owner downloads one file by hand (2.57 GB)                          |
| 13  | **Esports Earnings key** (a free sign-up) for placements and prize back to 2000                                                                               | **Yes.** Small, permitted, fills season performance for every early era                                                    |
| 14  | **Send the Liquipedia question** (Basic per data type; may bought data be kept)                                                                               | **Yes, one email.** Decide on paying only with the answer; do not buy before                                               |
| 15  | **Send the HLTV, FIDE, octane and Nadeo emails** in 8.8's order                                                                                               | **Yes**, all free to ask; build nothing on them until a yes                                                                |

Order with the plan: phase 0 → 1 → 2, then 3–8 side by side. **Phase 8 needs only phase 0 and
decision 11**, so Fischer and Tal can be on Kiming about two weeks after the owner's yes on R2 and
on decision 11: one week for phase 0, three days for phase 8, a day to check.
