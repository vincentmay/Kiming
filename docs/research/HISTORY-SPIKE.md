# Where chess history lives: measured

Spike of 2026-11-30, for the owner. It builds the candidate designs from HISTORY-ARCHITECTURE.md
on **1,187,567 real games**, measures them on a phone profile against a real R2 bucket, and
extrapolates to 14 million games. Nothing in the app, its deployments, DNS or other buckets was
changed. Marks: **[ran]** measured today, **[read]** official page read today, **[assume]** my
estimate, with the assumption stated.

## Built (phase A, 2026-11-30)

The owner approved the design below, with two changes: the canonical archive is gzipped NDJSON
(no new library), and players' list files carry content hashes behind a short-lived manifest per
kind. What exists now:

- **Bucket.** `kiming-history` (public, on `history.kiming.vincentmay.com`, CORS for GET and
  HEAD from Kiming and local ports, `scripts/history/r2/cors.json`). The archive stays on the
  owner's machine (since December 2026: `scripts/history/README.md`). The cache rule could not be made with the tokens at hand; its steps are in
  DATA-SOURCES.md, "Lichess's broadcast archive". Until it exists, every read is an R2 read.
- **Importer, `scripts/history`** (`@bearing/history`, no new dependency: Node's zlib for zstd and
  gzip, chessops for the moves). `pnpm --filter @bearing/history history run` does all that is
  left, in order, and can be stopped and run again: fetch the months Lichess has published
  (one at a time, checked against `sha256sums.txt`), write the canonical months, build, upload,
  prune. The data lives in `~/kiming-history-data` (`raw/`, `archive/`, `served/`,
  `state/`), outside the repository.
- **Layout** (`packages/domain/src/chess-history.ts`): `chess/lichess-broadcast/v1/` with
  `players.json` → 2,048 directory shards → a list (`p/`) and numbers (`s/`) per player of ten
  games or more, the rest inside their shard; `r/` a round's moves with clocks and judgements;
  `games.json` → 4,096 header blocks (`h/`), which also serve `/game/<id>`.
- **Identity.** `fide-<id>` (the app's own player id) where a game gives one; otherwise
  `name-<slug>` (with `.<federation>` where known), marked unresolved, and kept apart event by
  event when the name is thin or carried by two FIDE players or more. Never merged into a FIDE
  player by name; a rare name that one FIDE player carries links to them.
- **App.** A chess player's page (in an event, FIDE-listed only, or known by name alone) shows
  "Games on record": score, results, peak classical Elo, filters by year, colour, result, speed,
  opening and opponent with counts, a head-to-head, and the games 40 at a time. A game opens at
  `/game/<id>` on the existing board, with clocks and judgements. Credit and licence wherever
  games show.
- **Search.** `history:loadPlayers` gives the archive's FIDE players of ten games or more
  (35,660) a slim row of `finds`; `world.search` returns them as chess players. Not run on any
  deployment; the owner runs `pnpm --filter @bearing/history history convex --prod`.
- **Numbers of the first run.** 82 months, 732 MB raw; canonical 1,195,382 games, 603 MB
  (clocks and judgements kept); served 1,187,519 games after 7,863 duplicates, 169,197 players
  (52,196 with files of their own, 76,183 unresolved), 92,715 rounds: **203,253 files, 962 MB**.
  Canonical 2.6 min on 12 threads, build 2–3 min, upload about half an hour (about 120 files a
  second). Costs and
  monthly writes: DATA-SOURCES.md.
- **Seams left.** The position index (phase B) can read `h/` and `r/` as they are; Lumbra gets
  its own root (`chess/lumbra/v1`) and licence; the nightly writer would post to the same writer
  Worker.

## The answer

**Build it on files now, and keep a Parquet archive that loads into Convex or Postgres in one
step later.**

1. **Player pages: candidate A, one gzipped JSON file per player.** The 3,151-game test player is
   **72 KB** and his page shows in **0.30 s** on a throttled phone. Filters and head-to-head
   are then **1–2 ms** because they run in the browser. Opening a game is one more small file
   (**0.19 s**). Only Convex rows (D) matched it: 0.21 s for a 50-row page, with each filter
   being another round trip. D costs money, though, and on a 1.19 M-row table a non-staged
   index held a deploy for over 11 minutes before I stopped it (§6). [ran]
2. **Moves: one file per round** (195 bytes per game, gzipped). Every candidate used these. [ran]
3. **Positions: the warm/cold index of HISTORY-ARCHITECTURE §3 works.** It needs **393 bytes per
   game**, about **5.5 GB for 14 M games**. A lookup takes **0.9–1.3 s** on the phone and 0.2–0.3 s
   on a fast connection. [ran]
4. **Canonical archive: Parquet** (zstd): `games` with headers and SAN moves, plus `players`,
   `events` and `rounds`. One DuckDB statement turned it into Convex's import files in **5.7 s**
   for 1.19 M games. [ran]
5. **Money now: about $0–0.10 a month.** R2 holds ~10–16 GB at 14 M games, and the first 10 GB are
   free. The reads stay inside the free tier. Convex only gets slim player and event rows.
   **Convex rows for every game (D) cost ~$5–16 a month** and do not fit the free plan even at
   this sample's size. [ran sizes, read prices, assume traffic]
6. **Rejected:** SQLite over range requests (B) took **2.6 s** for the first page and **7.9 s**
   for a player's full list on the phone (42 requests in a row). A month of new games rewrote
   **21 of 26** of its chunks. DuckDB-WASM (C) took **10 s** for its first answer on the phone
   (6.8 MB of engine). Its two newest releases could not range-read Parquet over HTTP here, so I
   had to pin 1.29.0. [ran]

One condition for production: the files must be served from **a custom domain with a cache
rule**, not `r2.dev`. Cloudflare rate-limits `r2.dev` and does not cache it [read: R2 public
buckets]. That is a DNS change for the owner to make (§10, step 1).

## 1. Data and method

| What                | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source              | Lichess broadcast archive, all 83 monthly files 2020-01 … 2026-10 (767 MB `.pgn.zst`, CC BY-SA), downloaded to `C:\Users\vmay1\kiming-spike-data\`                                                                                                                                                                                                                                                                                                         |
| Lumbra's Gigabase   | **Not used.** Its download page puts each file behind a consent form and a check "dass dieser Download nicht automatisiert gestartet wird" [read]. I did not get around that check. The scripts take any PGN, so the owner can download "OTB Complete" by hand (2.57 GB 7z) and run them                                                                                                                                                                   |
| Games               | **1,187,567** standard games after removing 7,859 duplicates and skipping 103,917 others (Chess960, set-up positions, empty games). Average **86 plies**. 4,795 games (0.4 %) end in illegal king moves, which DGT boards record when arbiters set the kings in the centre after a game. They are cut at the first illegal move [ran]                                                                                                                      |
| Players             | 176,535 identities (FIDE id, else the normalised name). Caruana appears **twice**, once with his FIDE id and once without (731 games). Identity resolution is real work                                                                                                                                                                                                                                                                                    |
| "Kasparov" stand-in | The broadcasts have no player with ~3,000 games (the most is 823). Four top players (Praggnanandhaa, Abdusattorov, Erigaisi, Caruana) were merged into one **synthetic 3,151-game player**, the size of Kasparov's career. The head-to-head is this player against Carlsen: **111 games**                                                                                                                                                                  |
| Phone profile       | Playwright 1.65 with Chrome 158, iPhone 13 viewport and user agent. **CPU ×4 slower**, and DevTools "Fast 4G": 9 Mb/s × 0.9 down, 1.5 Mb/s × 0.9 up, 60 ms × 2.75 = **165 ms** latency. Every run uses a fresh context, so the HTTP cache is cold. Three runs, median shown. I checked that the throttling also applies to the workers' requests: B's 42 requests took 188 ms each. I did **not** check that the ×4 CPU limit applies to workers too [ran] |
| CDN                 | A temporary bucket `kiming-history-spike` with its `r2.dev` URL, from Düsseldorf. Unthrottled `curl` took **90–155 ms** to the first byte of a whole object and **140–190 ms** for a 4 KB range [ran]. `r2.dev` is the uncached origin, so these are worst-case numbers. A cached custom domain answers hits from the nearest data centre [assume: ~20–40 ms]                                                                                              |
| Scripts             | `scripts/spike/history/`, in git up to `c494c3a` (§11). They ran from a scratch folder outside the workspace that had its own `package.json` (`lab-package.json`)                                                                                                                                                                                                                                                                                          |

## 2. Measurements per candidate (1.19 M games)

Phone profile against R2, medians of three cold runs [ran]. "First result" includes everything the
candidate has to load before it can answer, such as WASM engines. B and C list 50 rows first, and
"all rows" is the full 3,151-game list for counts and facets. A always loads the full list.

| Operation                                    | A: per-player JSON                       | B: SQLite over ranges                | C: DuckDB-WASM + Parquet               | D: Convex rows (local backend)                |
| -------------------------------------------- | ---------------------------------------- | ------------------------------------ | -------------------------------------- | --------------------------------------------- |
| Kasparov-size page, first result             | **304 ms**, 72 KB, 1 request (all 3,151) | 2,621 ms, 495 KB¹, 11 req            | 10,098 ms, 6.79 MB², 12 req            | **205 ms**, 11 KB, 1 req (50 rows)⁵           |
| All 3,151 rows                               | (in the first result)                    | 7,889 ms, 191 KB, **42 req**         | 63 ms                                  | 851 ms, 619 KB, 1 req                         |
| Filter change (2024, Black, wins)            | **1 ms**, 0 B                            | 2 ms, 0 B (pages cached)             | 50 ms                                  | 204 ms, 10 KB, 1 req                          |
| Head-to-head (111 games)                     | **1 ms**, 0 B                            | 939 ms, 27 KB, 5 req                 | 34 ms                                  | 222 ms, 22 KB, 1 req                          |
| Open a game with moves                       | **189 ms**, 1.9 KB, 1 req                | 1,721 ms, 37 KB, 11 req³             | 2,360 ms, 296 KB, 11 req⁴              | 438 ms, 2.5 KB, 2 req (header + round file)   |
| Position lookup (shared index, §3)           | 0.94 / 1.05 / 1.32 s                     | same                                 | same                                   | same, or headers from Convex                  |
| "Most common opening in 2024" over all games | not possible without a precomputed file  | full-table scan (~100 MB), not tried | **23.3 s**, 3.4 MB, 110 req            | needs an aggregate                            |
| Same, unthrottled (desktop, R2)              | n/a                                      | n/a                                  | 6.9 s                                  |                                               |
| Kasparov-size page, unthrottled              | 176 ms                                   | 797 ms (all rows 2,567 ms)           | 2,068 ms                               | 2 ms (backend on the same machine)            |
| Stored, sample (headers only)                | 148.5 MB in 176,535 files                | 271 MB in 26 chunks                  | 57.4 MB in 4 files                     | 630 MB of documents; billed 1.87–3.13 GB (§6) |
| Moves, sample                                | 231.6 MB in 92,716 round files           | mv.sqlite 458 MB in 44 chunks        | round files                            | round files                                   |
| Build time, sample                           | 332 s (one thread)                       | 115 s                                | 12 s                                   | import 30 min (3.55 M documents)              |
| A month of new games (33,585)                | 12,295 player + 2,794 round files, 38 MB | **21 of 26** header chunks + 4 of 44 | rewrite sides.parquet (38 MB)          | ~100,000 row writes                           |
| Library to add to the app                    | none                                     | `sql.js-httpvfs` (last release 2022) | `@duckdb/duckdb-wasm` (**pin 1.29.0**) | none                                          |

¹ Includes the 1.2 MB sql.js engine (~450 KB with brotli). ² 6.2 MB DuckDB engine (brotli) plus the
0.7 MB Parquet extension, which DuckDB fetches from `extensions.duckdb.org`; that is a third-party
request on every cold visit. ³ A second worker for `mv.sqlite`. ⁴ A lookup in `games.parquet`, then
the round file. ⁵ D ran against a local backend through the same throttling: one round trip plus
server time, with the query already cached on the server (the first, uncached call took 1.07 s on
the server). A cloud deployment adds the real distance to its region, which the 165 ms only
partly covers. So D is about A's speed for one page, not faster.

**Where the time goes:** latency, not bytes. The 165 ms phone latency costs every request one round
trip. A is one request. B reads 4 KB pages one after another; its read-ahead grows too slowly
for a 140 KB range, so the full list made 42 requests in a row. C pays 7 MB of engine before it
can answer. After that it is fast and cached (34–63 ms).

## 3. The position index ("games that reached this position")

Built as HISTORY-ARCHITECTURE §3 describes. Every position after ply 1 is hashed with a 64-bit
Zobrist key and counted once per game. **Warm** holds positions reached by two or more games:
W/D/L and the top 20 games by average Elo. **Cold** holds positions reached once: a 32-bit key
fragment and the game id, checked by replaying the game. Both tiers are delta-varint binary,
gzipped, and sharded by the key's top 12 bits. That gives 4,096 shards per tier, which at this
sample size is about the per-shard size that 65,536 shards give at 14 M games [ran].

| Measure                                                        | Value                                                                                                     |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| (position, game) entries                                       | 101.4 M (85 per game)                                                                                     |
| Warm positions                                                 | 2.74 M, **48.0 MB** gz (17.5 B each)                                                                      |
| Cold positions                                                 | 76.5 M, **418.8 MB** gz (5.5 B each)                                                                      |
| Total, per game                                                | **466.8 MB, 393 B/game**, 8,192 files                                                                     |
| Largest shard                                                  | cold 105 KB, warm 14 KB                                                                                   |
| Build                                                          | 198 s on 12 worker threads (replay with chessops, external sort by top byte)                              |
| Scaling: 300 k / 600 k / 1.19 M games                          | 409 / 397 / 393 B per game; warm entries grow slightly faster than games (×2.24 for ×1.98), cold linearly |
| One month's delta (33,585 games)                               | 14.1 MB, 512 files, **7.6 s**                                                                             |
| Lookup, phone (1.e4 c5 2.Nf3 d6: 76,630 games)                 | **940 ms**, 363 KB, 10 requests (2 shards + 8 header blocks)                                              |
| Lookup, phone (a Najdorf line at ply 13: 3,249 games)          | **1,047 ms**, 477 KB, 14 requests                                                                         |
| Lookup, phone (ply 40 of one game: 1 game, verified by replay) | **1,323 ms**, 146 KB, 7 requests                                                                          |
| Same three, unthrottled                                        | 316 / 253 / 217 ms                                                                                        |
| CPU for hash, decode and search (Node)                         | 2–5 ms                                                                                                    |

Most of the bytes and requests are the **game headers** of the 20 games shown, not the index.
They come from 1,024-game header blocks of ~28 KB each. Putting the 20 games' headers into the
warm entry, or using smaller blocks, would bring a lookup down to 3–4 requests. With Convex
holding headers (D), one `games(keys)` query does it. The answer is correct: the ply-40 position
returned exactly its one game, and the replay confirmed it.

## 4. Extrapolation to 14 M games

Assumptions [assume]: Lumbra's 14 M OTB games average about as many plies as the broadcasts (86;
older games are shorter, so this errs high). Bytes per game stay as measured. Player count grows
slower than games: ~1–1.5 M identities, most with under ten games (in the sample, 70 % of
identities have under ten games). Factor 14 / 1.1876 = 11.8.

| Part                                       | Sample                    | 14 M games                                               |
| ------------------------------------------ | ------------------------- | -------------------------------------------------------- |
| Canonical Parquet (headers + moves)        | 195.9 MB                  | **~2.3 GB**                                              |
| Canonical NDJSON.gz (for comparison)       | 181.1 MB                  | ~2.1 GB                                                  |
| A: player files                            | 148.5 MB                  | **~1.75 GB**, ~1–1.5 M files (fewer with bucketing, §10) |
| Round files (moves)                        | 231.6 MB                  | **~2.7 GB**, ~1 M files                                  |
| Header blocks                              | 32.8 MB                   | ~0.39 GB, ~13,700 files                                  |
| Position index, full depth                 | 466.8 MB                  | **~5.3–5.8 GB**, 131,072 files                           |
| B: hdr.sqlite / mv.sqlite                  | 271 / 458 MB              | ~3.2 / ~5.4 GB                                           |
| C: sides + games Parquet                   | 54.9 MB                   | ~0.65 GB                                                 |
| D: Convex document bytes (games + sides)   | 630 MB                    | ~7.4 GB; billed ~22–37 GB                                |
| Convex import, D                           | 30 min (3.55 M documents) | ~6 h for ~42 M documents at the measured ~1,950 a second |
| Position index build                       | 198 s                     | ~45 min on this 16-thread machine, ~20 GB scratch        |
| Biggest player file (a 10,000-game player) | 72 KB at 3,151 games      | ~230 KB gz [assume linear]                               |

## 5. Build and update cost

| Candidate      | Full build (sample)              | Nightly increment (~1,100 games; a month's share)                                                                                                                    | Code complexity                                                                                      |
| -------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| A              | 332 s, one thread                | ~800 player files + ~90 round files + 1–2 header blocks rewritten, ~1.3 MB. ~27,000 class A writes a month                                                           | Low. Plain JSON, one fetch per page, filters in a few lines. A builder like `build.mjs` (~170 lines) |
| B              | 115 s                            | A month changed **21 of 26** chunks. In practice it is a full re-upload under a new prefix, because a browser that mixes old and new chunks reads a corrupt database | Medium. A worker, chunk config, cache-busting. The library is unmaintained                           |
| C              | 12 s                             | Rewrite `sides.parquet`, which is sorted by player, so every row group moves (~450 MB at 14 M)                                                                       | Medium. 7 MB engine, version pinning, the extension comes from a third party                         |
| D              | import 30 min (3.55 M documents) | ~1,100 game rows + ~2,200 side rows through mutations a night                                                                                                        | Low in code. High in operations: deploys with schema checks on 40 M rows (§6)                        |
| Position index | 198 s                            | Rebuild the month-to-date delta: 512 files, ~8 s. Rebuild the base each quarter (~45 min)                                                                            | Medium. ~250 lines, already written                                                                  |

## 6. Convex at 1 M+ rows (candidate D, local backend only)

Ran against `npx convex dev` in anonymous local mode (`CONVEX_AGENT_MODE=anonymous`, backend
binary precompiled-2026-11-21, `127.0.0.1:3210`). No command touched `gallant-raccoon-896` or
`fortunate-cassowary-371`.

| Measure                                                                 | Result [ran]                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Import (`npx convex import`, empty tables)                              | chessGames 1,187,567 docs **507 s** (an earlier run took 438 s); chessSides 2,375,134 docs **1,267 s**; chessPlayers 176,535 docs with a search index 46 s; chessEvents 3 s. **30 min for 3.55 M documents, ~1,950 a second.** The backend logged "Write throughput limit exceeded, retrying" throughout: imports are throttled                                                                                                                                   |
| A killed import                                                         | The first sides import was cut off at 1.73 M of 2.38 M documents when its CLI process was stopped. Nothing was committed, as documented (atomic), but the backend then timed out every query ("too many system operations") until it was wiped                                                                                                                                                                                                                    |
| Restart with 3.9 GB of data                                             | The local backend needed **168 s** before it accepted requests. The CLI's default wait is 30 s and failed; `CONVEX_LOCAL_BACKEND_STARTUP_TIMEOUT_SECS` fixed it                                                                                                                                                                                                                                                                                                   |
| Query latency, backend on the same machine (first call / cached repeat) | search 62 / 1.4 ms; 50-row player page **1,070 / 1.4 ms**; year page 19 / 0.7 ms; all 3,151 rows 1,252 / 8.7 ms (594 KB of JSON); filter 52 / 0.8 ms; opening filter scanning the player's range 824 / 0.7 ms; head-to-head 13 / 0.9 ms; one header 4 / 0.5 ms; 20 headers 25 / 0.6 ms                                                                                                                                                                            |
| Phone profile (cached on the server)                                    | 50-row page **205 ms**, 11 KB; full list 851 ms, 619 KB (the local backend does not compress; the cloud would)                                                                                                                                                                                                                                                                                                                                                    |
| **New index, not staged**, on chessGames (1.19 M rows)                  | The push **blocked**. After **11.8 min** about 5,000 rows were backfilled (~8 a second, "read-bound 100 %"). I stopped it by pushing the old schema back (18 s). At that rate it would have needed ~40 hours                                                                                                                                                                                                                                                      |
| **Staged index** on chessSides (2.38 M rows)                            | The push finished in **2.6 min**, and queries answered in 3–29 ms during the backfill. The backfill ran at ~3 rows a second (read-bound), which would take days locally                                                                                                                                                                                                                                                                                           |
| Widening validator (`src: v.optional(v.string())` on chessSides)        | Accepted without a table scan ("SupersetOfEnforced", "walking 0 table(s)"). The push took 2.5 min while the staged backfill competed for reads                                                                                                                                                                                                                                                                                                                    |
| Narrowing validator (`eco` required on chessGames)                      | Accepted from the table's tracked shape ("SupersetOfShape", no scan), 3.2 min. A change the tracked shape cannot prove would scan every document; I did not measure one                                                                                                                                                                                                                                                                                           |
| Size by Convex's own rule (`getDocumentSize`)                           | chessGames 221.4 MB (186 B per doc), chessSides 386.4 MB (163 B), chessPlayers 20.9 MB, chessEvents 1.5 MB: **630 MB of documents**                                                                                                                                                                                                                                                                                                                               |
| Physical size in the backend's SQLite                                   | documents 746 MB (stored as JSON); index entries **745 MB**. Each table carries 2 system indexes (`by_id`, `by_creation_time`) plus its own. An index entry is **34–73 B**, i.e. 16–37 % of its document, **not a full copy**. Per document over 4 indexes: games 181 B, sides 213 B                                                                                                                                                                              |
| "Each index is billed as another copy of the table"                     | That is the documented pricing rule, verbatim [read: limits page]. Physically an index is far smaller, so the rule bills ~2–2.5× the bytes actually stored. A local backend does not report billed storage, so I could not check it against an invoice (the cloud dashboards were off limits). **Billed, by the rule: 1.87 GB for this sample with the 6 user indexes, 3.13 GB if the 8 system indexes count too.** Either way the free plan's 0.5 GB is exceeded |

The local backend stores everything in one SQLite file. The cloud uses different storage, so the
backfill speed does not carry over. Two things do carry over. A non-staged index on a big table
holds the deploy until the backfill finishes. Staged indexes and widening validators do not.

## 7. Money

Prices [read 2026-11-30]: R2 $0.015 per GB-month above 10 GB, class A $4.50 per M above 1 M,
class B $0.36 per M above 10 M, no egress fees. Convex Starter: 0.5 GB storage included, then
$0.22/GB-month; I/O $0.22/GB above 1 GB; "each index is priced as another copy of the table".
Professional: $25 per developer a month, 50 GB stored and 50 GB I/O included. Traffic
[assume]: 2,000 chess history views a day, each a player page, a game and a third of a position
lookup.

**Monthly, at 14 M games**

| Item                                | A + index (recommended)                                | B + index                | C + index    | D (Convex rows) + files                                                                                            |
| ----------------------------------- | ------------------------------------------------------ | ------------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------ |
| R2 storage (public)                 | 10.2 GB (A 1.75 + rounds 2.7 + blocks 0.4 + index 5.5) | 14.6 GB                  | 9.2 GB       | 8.2 GB (rounds + index)                                                                                            |
| R2 storage (private: Parquet + raw) | ~5.6 GB (Parquet 2.3, Lumbra 7z 2.6, broadcasts 0.8)   | same                     | same         | same                                                                                                               |
| **R2 on the free tier (10 GB)**     | ~$0.09                                                 | ~$0.15                   | ~$0.07       | ~$0.06                                                                                                             |
| R2 reads (class B)                  | ~0.3 M, free                                           | ~1.5 M, free             | ~0.6 M, free | ~0.2 M, free                                                                                                       |
| R2 writes (class A), nightly        | ~45,000, free                                          | ~1,000 (re-upload), free | ~200, free   | ~16,000, free                                                                                                      |
| Convex storage                      | slim players + events only (§10)                       | same                     | same         | **22–37 GB billed → $4.70–8.00**                                                                                   |
| Convex I/O                          | ~0                                                     | ~0                       | ~0           | $0 with 50-row pages (~10 KB a view, <1 GB a month); up to ~$8 if every view loads the full list (0.6 MB) uncached |
| **Total, monthly**                  | **~$0–0.10**                                           | ~$0.15                   | ~$0.10       | **~$5–16**                                                                                                         |
| One-off: initial writes             | ~2.4 M class A → $0 if spread over 3 months, else ~$6  | small                    | small        | import I/O ~22–37 GB written, ~$5–8 [assume: import I/O billed like other writes]                                  |

**Free plans only:** A fits as long as the public set stays at or under 10 GB. To get there, cap
the cold index at ply 60 [assume: ~15 % smaller] or move the private copies off R2. D does not fit:
Convex's free plan has 0.5 GB of storage, and even this 1.19 M sample bills 1.87–3.13 GB.

**Paid, when Kiming earns money:** D on Starter costs ~$5–16 a month. On Professional
($25) the storage fits in the 50 GB. Postgres (Neon or Supabase) would be ~$15–30 a month
(HISTORY-ARCHITECTURE §4).

## 8. Later move: from files to a database

| To         | Step (measured where marked)                                                                                                                                                                                                                                                                                                                                            |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Convex     | `node reimport.mjs games.parquet out/` writes `chessGames.jsonl` and `chessSides.jsonl`. That took **5.7 s** for 1.19 M games, 143 MB and 245 MB [ran]. Then `npx convex import --table chessGames out/chessGames.jsonl` into an empty table (atomic), and the same for `chessSides`. This sample took 30 min (3.55 M documents) locally; 14 M games is ~42 M documents |
| Postgres   | The same `SELECT`s in DuckDB with `ATTACH 'postgres:…' AS pg (TYPE postgres)` and `INSERT INTO pg.chess_games SELECT …`. One statement per table [assume: not run, no Postgres here]                                                                                                                                                                                    |
| What stays | Round files and the position index stay on R2 in every target. No database stores moves or positions this cheaply                                                                                                                                                                                                                                                       |

**Canonical format: Parquet, not NDJSON.gz.** The two are about the same size (196 vs 181 MB). Parquet
carries a typed schema. DuckDB queries it directly for the "open questions" (most common opening
in 1972, longest games) on the owner's machine in seconds. It also turns into Convex JSONL or a
Postgres table in one SQL statement. NDJSON.gz would need a script to parse and retype it first.
Keep one table per entity (`games` with SAN moves and source ids, `players`, `events`, `rounds`),
and add a `source` and `licence` column so Lumbra (BY-NC) and Lichess (BY-SA) rows stay apart.

## 9. Risks

- **`r2.dev` is not for production.** It is rate-limited and uncached [read]. Production needs a
  custom domain on a Cloudflare zone with a Cache Everything rule. Without one, R2 reads every
  request (still free at this volume, but slower).
- **Many small files.** At 14 M games, about 2.4 M objects. The one-off upload exceeds the 1 M
  free class A writes in a month unless it is spread out. Bucket the players with fewer than ten games.
- **Immutable names and a manifest.** A player's file changes nightly. Use content-hashed names plus
  a short-lived manifest per player (or `max-age=300`), or browsers keep showing stale lists.
- **Identity.** The sample already splits Caruana in two. Every file layout is only as good as
  the player ids.
- **DuckDB-WASM regressions.** The npm "latest" (1.33.1-dev57, June 2026) downloaded whole Parquet
  files instead of ranges, or refused to open them when full reads were switched off. 1.32.0
  (December 2025) also refused them. 1.29.0 (October 2024) range-reads correctly [ran]. Any
  C-based feature needs a pinned version and a test.
- **sql.js-httpvfs** has had no release since 0.8.12 in 2022 [read: npm].
- **Position index build** needs ~20 GB scratch and about 45 minutes at 14 M games [assume, from 198 s
  for 1.19 M]. Run it on the owner's machine, not in Convex.
- **Licences.** Lumbra's BY-NC files and Lichess's BY-SA files need separate shards and credits
  (HISTORY-PLAN §8.2). The spike used only Lichess data.
- **The phone numbers rest on DevTools throttling.** It adds latency per request and does not
  model radio wake-up or packet loss. Real phones on 4G may be slower for B and C, which make many
  requests.

## 10. Recommended design now, and the path to the best one

**Now (≈ $0):**

```
Convex (free plan, as today)          R2 bucket "kiming-history" on history.<zone>, cached
  esports history, live data            chess/p/<pid>.<hash>.json      one file per player (≥ 10 games)
  chess players: slim, searchable       chess/pb/<pid % 4096>.<hash>.json  players with < 10 games, bucketed
  chess events, rounds index            chess/r/<round>.<hash>.json    moves, one file per round
  manifest: player → file hash          chess/gh/<id >> 10>.json       header blocks (position results)
                                        chess/pi/{warm,cold}/<shard>.bin  position index + monthly delta
                                      private bucket: archive/*.parquet (canonical), raw downloads
```

Exact steps:

1. **Owner:** pick the host name (e.g. `history.<zone>`), connect it to a new public bucket
   `kiming-history`, and add a Cache Everything rule and a CORS rule (GET, HEAD from Kiming's
   origins). Create a private bucket `kiming-archive`.
2. Add `scripts/history/` with the spike's `parse.mjs`, `build.mjs`, `posindex.mjs` and
   `zobrist.mjs`, hardened. Add content-hash names, bucketed small players and Lumbra input (7z
   unpacked by hand), and write the canonical Parquet. DuckDB stays a script-only tool on the owner's
   machine (`@duckdb/node-api`, new dependency to approve) or is replaced by a Parquet writer.
3. Import players and events into Convex as slim rows (`chessPlayers`: pid, name, FIDE id, games,
   file hash; `chessEvents`). Search uses the existing pattern. Only players with ≥ 10 games are
   searchable at first, so the table stays at roughly 100–150 k rows at 14 M games [assume].
4. Upload once, spread over days to stay inside 1 M class A writes a month. Write `index.json`.
5. App: the player page fetches its file, and filters and head-to-head run in memory. A game fetches
   its round file. The board's "games with this position" hashes the position in the browser
   (`zobrist.mjs` plus chessops, already in the app), fetches two shards and shows the headers.
6. Nightly (owner's machine or a Convex action calling a signed upload endpoint): append new games
   to the Parquet archive, rewrite the touched player and round files, and rebuild the month's
   index delta. Rebuild the index base each quarter.
7. "Open questions": precompute the aggregates the app shows (openings by year, longest games,
   most games) into small JSON files in the nightly job. Ad hoc questions wait for the database.

**Later (when money arrives), to Convex rows (D):**

1. Upgrade to Starter (or Professional when backups or 50 GB matter).
2. Add `chessGames` and `chessSides` to the schema **with their indexes, in empty tables**. Deploy.
3. `node reimport.mjs archive/games.parquet out/` (seconds), then
   `npx convex import --table chessGames out/chessGames.jsonl` and the same for `chessSides`
   (hours, atomic, into empty tables, never `--append`).
4. Switch the player page from the file to the paginated query behind a flag. Compare both for a
   week. Then stop writing player files. Round files and the position index stay on R2.
5. From then on, every index added to these tables is `staged: true`, and every validator change is
   `.staged()` (§6 shows why).

Postgres instead: steps 2–3 become one DuckDB `INSERT … SELECT` per table into a database with the
same columns. The app then needs an API (a Worker or Convex action) in front of it.

## 11. What ran, and what did not

- Scripts in `scripts/spike/history/` (removed since; in git up to `c494c3a`): `src/parse.mjs` (PGN → canonical NDJSON), `build.mjs` (A
  and the flat rows), `build-b-sqlite.mjs`, `build-c-parquet.mjs`, `build-d-convex.mjs`,
  `build-gh.mjs`, `posindex.mjs` + `zobrist.mjs` + `lookup.mjs`, `measure.mjs` (Playwright phone
  profile), `server.mjs`, `upload.sh`, `reimport.mjs`, `increment.mjs`, `chunkdiff.mjs`,
  `convex-import.sh`, `deploy-test.sh`, `convex-latency.mjs`, `convex-storage.mjs`, `cleanup.sh`; `pages/src/*.js` (one page per
  candidate); `convex/` (D's schema and queries). They need the libraries in `lab-package.json`,
  run from a folder outside the workspace. **The app would need none of them for the recommended
  design**: chessops is already there, and `zobrist.mjs` and `lookup.mjs` are plain code. B would
  add `sql.js-httpvfs`, and C would add `@duckdb/duckdb-wasm`.
- **Not done:** Lumbra data (its download blocks automation). A Postgres import (no server here).
  A cached custom-domain test (no DNS changes allowed). A real phone. Checking whether the ×4 CPU
  limit applies to web workers.
- The bucket `kiming-history-spike` and its 106 objects were deleted at the end (`wrangler r2 bucket list` afterwards shows only the account's earlier bucket).

Sources: [R2 pricing](https://developers.cloudflare.com/r2/pricing/) ·
[R2 public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/) ·
[Convex limits and pricing](https://docs.convex.dev/production/state/limits) ·
[Convex value sizes](https://docs.convex.dev/database/types) (`getDocumentSize` in
`convex/values`) · [Lumbra downloads](https://lumbrasgigabase.com/download-area-de/) ·
[Lichess broadcasts](https://database.lichess.org/#broadcasts) ·
[sql.js-httpvfs](https://github.com/phiresky/sql.js-httpvfs) ·
[DuckDB-WASM](https://github.com/duckdb/duckdb-wasm) ·
[lila-openingexplorer](https://github.com/lichess-org/lila-openingexplorer)
