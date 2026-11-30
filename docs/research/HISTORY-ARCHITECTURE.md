# Where full history should live: one database plus files

Research of 2026-11-30, for the owner. It reviews the "one database + files" proposal that replaces
HISTORY-PLAN §3.3. Nothing in code or deployments was changed. Marks: **[read]** official page read
today, **[forum]** Discord or third-party, **[assume]** my estimate, **[unverified]** not confirmed.

## Recommendation (confidence: about 75 %)

**Adopt the proposal, with six changes.** Convex holds every queryable row for every game and year.
R2 holds moves, the position index and raw downloads. Nothing moves when an event ends. This is
the common pattern: a primary database for structured history, object storage for large files, and
a separate position index. Lichess works this way, and the MediaWiki-based esports wikis do too.
The earlier R2-shards plan is cheaper, but no comparable site uses that design for its main history.

What I would change:

1. **Budget for indexes.** Convex charges every index as "another copy of the table" [read]. So
   8–12 GB of rows is billed as **about 33–50 GB**: roughly **$7–11 a month** for storage instead
   of about $2. Keep the archive tables slim and give them few indexes. Put large payloads in
   tables that only have `by_key`. **Never put archive games into `matches`.** It has 8 indexes
   and keeps the whole `doc`.
2. **Use two chess tables instead of one.** `chessGames` keeps a slim header (~300 B) with
   `by_key` and `by_event`. `chessSides` has one row per player per game (~160 B) with
   `by_player_and_date` and `by_player_and_opponent_and_date`. Player pages paginate over it. A
   precomputed `playerStats` document per player holds the counts by year, opening, opponent and
   result, so filters show numbers without scans. Opening and result filters scan within one
   player's range. No over-the-board player has more than 32,000 games, so this stays inside the
   per-query limit [assume].
3. **Build the position index the way lila-openingexplorer does** (§3 below). It splits positions
   into warm and cold, keeps a base plus deltas, and runs the lookup in the browser.
4. **Use two buckets.** A public one on `history.<zone>` holds content-hashed immutable files plus
   one short-lived manifest. It needs a "Cache Everything" rule, because JSON is not cached by
   default [read]. A **private** bucket holds raw downloads. Lumbra's NC licence and GRID's terms
   rule out public raw dumps.
5. **Freeze the archive schema.** Add indexes with `staged: true` and validator changes with
   `.staged()`. Without that, a deploy blocks while Convex scans or backfills tens of millions of
   rows [read]. Dev and preview deployments get a sample, not the archive.
6. **Bulk-load with `npx convex import` into empty tables.** That load is atomic. Do not use
   `--append` or mutation loops. Later increments go through mutations.

## 1. How comparable sites do it

| Site                                            | Structure                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lichess                                         | MongoDB holds over 12 billion games, indexed by Elasticsearch [read]. Monthly dumps are files on database.lichess.org. The explorer is a separate Rust service using SST/LSM storage, keyed by a 96-bit Zobrist `PositionKey`. Positions reached once go to `cold_positions` and are checked by replaying the games. Masters and lichess data is built offline and swapped blue/green; player data merges live with periodic rollover [read] |
| Liquipedia                                      | MediaWiki plus LPDB, a structured layer with match, placement, player, team, tournament and transfer records [read]. Storage engine not documented                                                                                                                                                                                                                                                                                           |
| Leaguepedia                                     | MediaWiki plus Cargo: template data in SQL tables [read]                                                                                                                                                                                                                                                                                                                                                                                     |
| SCID / ChessBase                                | Position search is a filtered scan. SCID filters with "home pawn" signatures. ChessBase uses a "search booster" file that it says makes searches about 100× faster [read]                                                                                                                                                                                                                                                                    |
| chessgames.com, 365chess, chess-db, HLTV, op.gg | Internals not public [unverified]. All show filterable player game lists, and the chess sites have opening explorers                                                                                                                                                                                                                                                                                                                         |

## 2. Convex at this size

- **Limits** [read]: 32 indexes per table and 4 search indexes. Per function: 32,000 documents
  scanned, 16 MiB read, 16,000 writes. Documents up to 1 MiB, arrays up to 8,192 items. No
  per-table row limit is published. Search scans at most 1,024 results, has no typo tolerance,
  matches only the last term as a prefix, and ranks by BM25. Every search is billed for the
  **full size of the search index**.
- **Deploys**: changing a schema validates every existing document, and "the deploy blocks until
  that expensive scan finishes". A new index backfills during the deploy unless it is staged
  [read]. How long either takes is not documented. One user reports importing 16 M rows in 2 h
  40 min [forum].
- **Import**: JSONL is limited to 16 MiB per line. Imports are atomic except with `--append`. The
  feature is in beta and its I/O shows as `_cli/import` [read].
- **Player search** (~1 M names): reuse the slim `finds` table, at about 0.1 GB of search storage
  [assume]. The 0.5 GB included is enough. Relevance cannot be sorted by fame, so add a `notable`
  filter field and search notable players first.
- **Backups**: Starter has manual backups only, at most two kept, for 7 days. Scheduled backups
  need Pro. A backup reads the data (I/O) and is stored as file storage [read]. **The archive's real
  backup is the raw files plus the importer**: everything can be rebuilt from them.
- **Cache**: a cached query result still counts as a call but costs no I/O [forum]. History never
  changes, so its queries are almost always served from the cache.

## 3. "Games that reached this position"

- **Keys**: Polyglot-style 64-bit Zobrist hashes, not FEN. A hash is 8 bytes against ~56 for a FEN.
  FEN's move counters break transpositions. Lichess uses Zobrist too [read]. A collision is
  unlikely but possible [assume], so verify each candidate by replaying it, as lila does.
- **Warm shards** (positions reached by ≥2 games): W/D/L counts plus game ids. If more than 20
  games reach a position, store the top 20 by average Elo. Lichess also caps `topGames` at 15
  [read]. Common positions show counts and the top games, plus "filter by player" through
  `chessSides`.
- **Cold shards** (positions reached once): a 32-bit key fragment and the game index, checked by
  replay.
- **Layout**: 65,536 files per tier, keyed by hash prefix, about 20–150 KB gzipped each. The
  browser fetches one warm and one cold shard, binary-searches them, and reads the headers from
  Convex. No Worker runs.
- **Size** [assume: 14.3 M games, 80 plies on average, each game in shared positions for ~22
  plies]: warm holds ~60–100 M positions at ~25 B, about **1.5–3 GB**. Cold holds ~830 M
  occurrences at ~6 B delta-coded, about **5–7 GB**. **Full depth: ~7–10 GB. To ply 30 only: ~3
  GB.** Recommendation: build full depth. R2 storage costs $0.015 per GB.
- **Updates**: a base is rebuilt each quarter on the owner's machine. Each night a delta covering
  the current month is rebuilt: 256 small files. The reader merges base and deltas, the way
  lila's player database "hits both and merges". A manifest names the live set.
- **Licences**: Lumbra (BY-NC) and Lichess (BY-SA) should get separate index sets, merged when
  read [assume; not legal advice].
- **Not recommended**: D1 has a 10 GB limit per database [read], and the cold tier alone is about a
  billion rows. A self-hosted lila-openingexplorer needs a server (AGPL). The masters API needs an
  OAuth token, holds only ~3 M games and does not know Kiming's ids, so it suits move statistics
  only.

## 4. Alternatives

| Option                                                                                   | Monthly cost (steady)                              | New tech                                     | Verdict                                                |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------ |
| **Proposal as amended** (Convex + R2)                                                    | **~$12–25**                                        | none                                         | **Recommended**                                        |
| Everything in Convex, including moves                                                    | +$4–9 for moves; the position index is impractical | none                                         | No                                                     |
| Postgres history store (Neon: $0.35/GB-mo, $0.106/CU-h; Supabase Pro $25 including 8 GB) | ~$15–30                                            | **Postgres, Neon or Supabase**               | Two databases and identity sync; no gain worth it      |
| D1 history store                                                                         | ~$10–13 (Workers Paid $5 + $0.75/GB above 5 GB)    | in family, but a second DB and an API Worker | 10 GB cap per database, so sharding by era             |
| R2 shards (earlier plan)                                                                 | ~$0–1                                              | none                                         | Cheapest, but every new filter needs a new file format |

**Crossover**: Pro costs $25 per developer and includes 50 GB of storage, 50 GB of I/O, 25 M calls
and scheduled backups [read]. Switch to Pro once storage passes ~55 GB or scheduled backups are
wanted.

## 5. Lifecycle of new data (standard: raw → normalised → served, idempotent)

- **Live → finished → file**: the header row is updated in place. Once a round is final plus a
  grace period, write `chess/round/<id>.<hash>.json` (headers and moves, immutable) and set
  `movesFile` on the rows. After that, `records` is only a cache and can be pruned. Pre-1971
  events without rounds get one file per event.
- **Nightly**: rebuild the position index delta and update the manifest.
- **Corrections**: upsert by source key and content hash (today's `digests` pattern). Write a new
  file under a new hash, switch the pointer, and remove unreferenced files later. Keep a
  `corrections` log of who changed what and why.
- **Identity**: a stable Kiming player id. A `playerAliases` table holds name variants with date
  ranges and sources. `sourceIds` holds the FIDE id, Wikidata QID and Lichess ids. Match in this
  order: external id; then normalised name plus overlapping years, rating and federation; then an
  "unresolved" bucket. Never merge common names on the name alone. Merges and splits are logged
  and can be re-run.
- **Raw files**: kept forever in the private bucket (~4–5 GB), with checksums and dated paths.

## 6. Risks

- Deploys stall on the large tables, and a mistaken schema change blocks prod. Mitigate with
  staged changes and a frozen archive schema.
- Fat documents with many indexes multiply the storage cost, and this is already true of
  `matches`.
- Search ranking for common surnames, and the per-search query-GB cost if search runs on every
  keystroke. Debounce it.
- Import is beta. A failed `--replace` of a 28 M-row table costs about $5 of I/O each time.
- The position-index build (external sort of ~1.1 B entries) needs ~30 GB of scratch disk and
  hours [assume].
- Lumbra's NC licence: commercial use later needs its licence (HISTORY-PLAN §8).

## Cost table [assume, Starter, 10k page views a day]

| Item                                                                                                                                       | Amount      | $/month     |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------- | ----------- |
| Convex storage (chessGames 12.9 GB, chessSides 13.7 GB, players 1.2 GB, esports ~5 GB; +~17 GB if the built-in indexes count [unverified]) | 33–50 GB    | 7.2–10.9    |
| Convex DB I/O (≈50 KB per uncached view)                                                                                                   | 10–20 GB    | 2–4         |
| Convex calls (history's share)                                                                                                             | 1–2 M       | 0–2.2       |
| Search query-GB                                                                                                                            | 10–20 k     | 0.8–1.9     |
| R2 storage (raw 4–5, moves ~4, index 7–10 GB)                                                                                              | 15–20 GB    | 0.08–0.15   |
| R2 operations (cached reads)                                                                                                               | within free | 0           |
| **Steady total**                                                                                                                           |             | **~$12–25** |
| One-off: import I/O (rows and indexes)                                                                                                     | 30–50 GB    | 7–11 once   |
| One-off: R2 writes (1–2 M round files and index files)                                                                                     |             | 0–4.5 once  |

## Sources

- Convex: [limits and pricing](https://docs.convex.dev/production/state/limits) ·
  [pricing](https://www.convex.dev/pricing) · [schemas](https://docs.convex.dev/database/schemas) ·
  [indexes](https://docs.convex.dev/database/reading-data/indexes/) ·
  [text search](https://docs.convex.dev/search/text-search) ·
  [import](https://docs.convex.dev/database/import-export/import) ·
  [backups](https://docs.convex.dev/database/backup-restore) · forum:
  [16 M import](https://discord-questions.convex.dev/m/1388768462880641217),
  [cache and I/O](https://discord-questions.convex.dev/m/1289596926580363335)
- Cloudflare: [R2 pricing](https://developers.cloudflare.com/r2/pricing/) ·
  [R2 public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/) ·
  [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) ·
  [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- Chess: [lila](https://github.com/lichess-org/lila) ·
  [lila-openingexplorer](https://github.com/lichess-org/lila-openingexplorer) ·
  [masters API spec](https://github.com/lichess-org/api/blob/master/doc/specs/tags/openingexplorer/masters.yaml) ·
  [explorer requires auth](https://lichess.org/@/thibault/blog/the-opening-explorer-now-requires-authentication/FSWh9Zg3) ·
  [SCID search](https://scidvspc.sourceforge.net/doc/Searches.htm) ·
  [ChessBase search booster](https://help.chessbase.com/CBase/15/Eng/search_booster2.htm)
- Esports wikis: [LiquipediaDB](https://liquipedia.net/hub/Help:LiquipediaDB) ·
  [Cargo](https://www.mediawiki.org/wiki/Extension:Cargo)
- Postgres: [Neon pricing](https://neon.com/pricing) · [Supabase pricing](https://supabase.com/pricing)
