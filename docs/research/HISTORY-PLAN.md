# History: everything, back to the start, done well

Research and plan of 2026-11-29, for the owner, to decide from. Nothing was changed in the code or
the deployment while writing it. Read with [RESEARCH-NEXT.md](../RESEARCH-NEXT.md) and
[DATA-SOURCES.md](../DATA-SOURCES.md).

What the owner asked: "We should have all the historic data for everything if possible", for power
ratings, season performance and "all sorts of stuff"; "you should be able to get all the information
about anything in this space you would want to have". Then: it "should be cheap on Convex and
Cloudflare too", and, made clearer, "I don't want to cheap out here, but filling in the data … should
be done in a smart way". So in this plan **completeness and correctness come first**. Cost is kept
down by how it is built, not by leaving data out. Where a small payment is clearly the smart choice,
it is recommended and priced, and the owner decides.

How evidence is marked, as in RESEARCH-NEXT:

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

| Game          | Events and stages                                                                                       | Matches and games                                                                                                                                                                                   | Player lines                              | Rosters and stints                                                                                                                                                                                | Rankings and ratings over time                                                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CS2           | 2025–2026, all tiers, with stages and brackets [ran: IEM Katowice 2025 found, none of 2024]             | Series score and the winner of each map. Map names and round scores only for Majors, from Wikipedia. Of 827 games in the snapshot, 194 have a score [ran]                                           | None                                      | Per-event line-ups from the history import; Valve's match files from 2024. Vitality's history in the store begins 2026-01-13 [ran], so the derivation does not yet reach as far as its sources do | Valve's latest ranking only (no series of past rankings kept). Kiming's ratings from two years of series; no history of the ratings themselves                                                                |
| League        | 2025–2026 (every LEC split, Worlds 2025 and 2026) [ran]                                                 | Series and games. Draft, player lines, objectives and length for games of the recent weeks (100 % of 339 finished games on 2026-11-28, per RESEARCH-NEXT); not for the imported 2025 games [assume] | Recent weeks only                         | Dated (Leaguepedia `Tenures`, `RosterChanges`) for teams the store has                                                                                                                            | Ratings from two years. **T1 Academy is rated first in the world** [ran: `ratings:top`]: closed academy leagues inflate a rating without cross-tier history, a sign that more years and tier links are needed |
| Rocket League | 2025–2026, every RLCS Major and Worlds [ran]                                                            | Series; goals from start.gg and lines from ballchasing for recent S–B series only                                                                                                                   | Recent, where replays exist               | Per-event line-ups, undated                                                                                                                                                                       | Ratings from two years, 14 teams ranked [ran]                                                                                                                                                                 |
| Chess         | The current top broadcasts and a few months of tier 3+ ones. No Tata Steel, no Candidates [ran: search] | 3,926 matches in the snapshot's weeks; moves, clocks, evaluations kept for games read whole                                                                                                         | Not applicable; the organiser's standings | Not applicable; clubs from Wikidata                                                                                                                                                               | Players' current FIDE rating only                                                                                                                                                                             |
| Trackmania    | Cups since 2026-11-27, Division 1 and qualifier [ran]                                                   | Finishing orders and times                                                                                                                                                                          | Not applicable                            | Not applicable                                                                                                                                                                                    | None                                                                                                                                                                                                          |

The snapshot's size per record, used for the estimates below [ran]: a PandaScore series 554 bytes
(2.4 games each), a chess game without its moves 704 bytes, a Trackmania cup match 4.6 KB, an
event 2.7–8.6 KB, a team or player 230–320 bytes, a stint 100 bytes.

---

## 2. Sources of history, per game

Only what matters for history is repeated here; terms and the rest are in DATA-SOURCES.md and
RESEARCH-NEXT section 1.

### 2.1 Counter-Strike

| Source                              | History it has                                                                                                                                                                                                                                                                                                                   | Limits and terms                                                                                                                      | Use                                                            |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| PandaScore free (in use)            | Every series and edition back to the start of its records: score, map winner, brackets, line-ups per event. Past matches are "All plans" ([plan reference](https://developers.pandascore.co/docs/plan-reference.md)) [read]. How far back per game is not published; `pandascore:census` measures it in about 30 requests [code] | 1,000 requests an hour, no bursts. Credit "Source: PandaScore"; data only on Kiming's own site                                        | **The backbone of CS2, League and RL history.** Phases 1 and 2 |
| Valve's regional standings (in use) | Rankings since 2024 (`live/2024/…`, earliest seen 2024-08-06) [ran]; each team's counted matches with the five players                                                                                                                                                                                                           | Public GitHub files, no licence file                                                                                                  | Ranking history since 2024; dated line-ups. Phase 6            |
| Wikipedia (in use for Majors)       | Every Major since 2013 with every map and score; some big events                                                                                                                                                                                                                                                                 | Free API, CC BY-SA 4.0                                                                                                                | All Majors back to 2013. Phase 6                               |
| HLTV, bo3.gg, BLAST, Liquipedia     | Everything                                                                                                                                                                                                                                                                                                                       | Not permitted (RESEARCH-NEXT 1.2). Liquipedia refused the free plan on 2026-11-16                                                     | No                                                             |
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
| ballchasing.com | Player lines from replays fans upload; RLCS groups exist for recent seasons [ran in RESEARCH-NEXT]  | Free key: 2 a second, about 500 lists and 1,000 replays an hour; API use allowed since 2026-11-18; read through the API, do not copy the archive | Phase 5, S–A tiers only |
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
| Identity                              | One team under one id across sources and years (the `sourceIds` map RESEARCH-NEXT 2.1 proposed); renames kept as names by date                                                                                                                                                                                                                                                     | Before phase 3 merges Leaguepedia-only series             |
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
