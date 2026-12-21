# Chess history importer

Builds Kiming's chess history, and the years of Kiming's team ratings, and puts the files the
player and game pages read on R2 (`kiming-history`, public at
`https://history.kiming.vincentmay.com`). The archive they are built from stays on the owner's
machine: beside the served files it does not fit R2's free storage, and it can be made again (see
"The archive"). The layout of the served files is the contract in
`packages/domain/src/chess-history.ts`; sources, licences and measurements are in
`docs/DATA-SOURCES.md`.

Everything runs on the owner's machine. Data lives outside the repository, in
`~/kiming-history-data` (or `--data <dir>`, or `KIMING_HISTORY_DATA`):

| Folder           | What                                                                               |
| ---------------- | ---------------------------------------------------------------------------------- |
| `raw/`           | Downloads as they came: Lichess's monthly broadcast files, Lumbra's 7z and its PGN |
| `archive/`       | The canonical archive: one game a line, gzipped NDJSON, a source a root            |
| `served/`        | Builds of the broadcasts' served files (the latest kept)                           |
| `served-lumbra/` | Builds of Lumbra's served files (or wherever `--lumbra-served` says; remembered)   |
| `people/`        | Wikidata's chess people and Commons's pictures, every answer kept                  |
| `state/`         | What is up (`uploaded-*.txt`), the writer's secret, the R2 budget, Lumbra state    |

## Sources

- **Lichess broadcasts** (CC BY-SA 4.0), 2020 on: `chess/lichess-broadcast/v1`.
- **Lumbra's Gigabase** (CC BY-NC 4.0, by Michael Jansen), over-the-board games from the
  nineteenth century on: `chess/lumbra/v1`. Non-commercial only; Lumbra sells a commercial
  licence. Its files never mix with the broadcasts': it can be licensed or taken out on its own
  (delete `chess/lumbra/v1/`, and the app shows the broadcasts alone).
- **Wikidata** (CC0) and **Commons** (each picture its own licence): the people of note,
  `chess/wikidata-people/v1`.

## The monthly run

One command, safe to run again and again, meant for a scheduled task early each month:

    pnpm --filter @bearing/history history continue

It fetches the month Lichess has published since, writes it to the canonical archive, builds
and uploads the broadcasts' files, takes away the files they replaced, does the same for their
position index, and then for Lumbra's build and index where there is a new one. A run that stops
part way carries on where it stopped.

Measured: the broadcasts' month is about 30,000 writes and its index 8,200.

## The R2 budget

R2's free plan gives the account 1,000,000 writes (class A operations) a **billing period** and
10 GB of storage, as the average of each day's peak over the period. Both count every bucket of the
account and everyone who writes to it, and the period starts on a day of its own, not on the
first. Every upload keeps to a share of both (`src/budget.ts`):

|         | Share                                                                                       | What happens at the end of it                                         |
| ------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Writes  | 900,000 a period, others' included                                                          | the upload stops there; the next period's run sends the rest          |
| Storage | 9.5 GB, others' included: both on average for the period and left in the buckets afterwards | the upload does not start, and says what it would have added and made |

- **Set it up once.** Write the day the period starts on into `state/r2.json`:
  `{ "billingDay": <1 to 31> }`. Cloudflare's dashboard has it under Billing, Subscriptions.
  (Its API tells it only to a sign-in that may read billing, which Wrangler's need not.) Without
  it nothing is sent. On that day itself nothing is sent either: the hour the period turns over is
  not known.
- **What is used** comes from Cloudflare at the start of a run (its GraphQL analytics, asked with
  Wrangler's sign-in): the writes of all buckets since the period began, each day's peak, each
  bucket's size. If Cloudflare does not answer, nothing is sent. Those figures lag by up to an
  hour, so the importer also keeps its own log (`state/r2-log.ndjson`): each batch as it is
  tried, since one that fails may have written its files all the same, and what was taken away.
- **Old beside new.** The files a build replaces stay until ten minutes after the new manifests are
  up (as long as a browser may hold the old ones), then go. So a day's peak holds both, and counts
  as one day of the period. An index made from an earlier build is read by nobody and goes before the
  new one is sent. A build the writes do not cover would keep both for weeks, and is counted so.
- **After a run that stopped.** Run it again: a build already begun may be finished in a full account
  where that leaves less than stopping half way, and a kind of files with no room waits for the
  others, which may make some.
- `history usage` says where the account stands; `--max-writes <n>` gives one run fewer writes.

What it comes to, in GB (December 2026): the broadcasts 0.97 and their index 0.39, Lumbra 3.67 and
its index 3.53, the ratings 0.01, and 0.06 for the files' names. A month of broadcasts adds about
0.3 while it goes up and about 0.04 for good. A new Lumbra edition peaks about 3.7 above that for
a day, which is 0.12 on the period's average.

## The archive

`raw/` and `archive/` are on the owner's machine alone. Lichess keeps its monthly files, with
checksums; Lumbra offers its newest edition; the canonical parts are made from them by the commands
below. An older Lumbra edition cannot be downloaded again, but a new one replaces it, and game ids
come from what a game is, so addresses stay.

## Lumbra's Gigabase, step by step

The download is by hand (the site asks for it): "OTB Complete" from
[lumbrasgigabase.com](https://lumbrasgigabase.com/en/), unpacked with 7-Zip into
`raw/lumbra/LumbrasGigabase_OTB_Complete.pgn`, the 7z kept beside it.

    pnpm --filter @bearing/history history lumbra-canonical   # the PGN to canonical parts (15 min, 14 threads)
    pnpm --filter @bearing/history history lumbra-build --lumbra-served D:/kiming-history-data/served-lumbra
    pnpm --filter @bearing/history history lumbra-upload      # as much as the budget allows
    pnpm --filter @bearing/history history lumbra-prune       # once a build is wholly up: the files it replaced
    pnpm --filter @bearing/history history convex --prod --source lumbra   # search rows (the owner runs it)

- `lumbra-canonical` reads the 12 GB PGN in as many byte ranges as there are threads, replays
  every move with chessops, drops comments, side lines and move marks, and writes
  `archive/canonical/lumbra/<edition>/<year>.ndjson.gz` (a decade a part before 1900) with a
  `MANIFEST.json`. The edition is the day the PGN was written (`--edition` to say it).
- `lumbra-build` leaves out correspondence games and the games the broadcasts already have,
  settles who played (`src/lumbra-identity.ts`: FIDE id, then whole names of people of note within
  their lives, then initials by the event; a wrong merge is worse than a split), packs the moves
  250 games to a file, and writes each player's list, the directory shards, the header blocks,
  the manifests, `search.jsonl` (the broadcasts' rows with Lumbra's games added, and the players
  only Lumbra has) and `order.txt` (the world champions' files first, then by fame). It reads the
  broadcasts' archive and latest build, so run it after a `history run`.
- A new Lumbra edition: download, unpack, `lumbra-canonical`, `lumbra-build`; the monthly run
  uploads it. Game ids come from what a game is (day, round, result, family names, moves), so an
  unchanged game keeps its address.

## The position index

"Games that reached this position", the novelty of a game, and the moves played from a position
on a game's page: an index per source under its own root (`<root>/positions.json`,
`<root>/x/`), built from that source's latest build. The layout is the contract in
`packages/domain/src/positions.ts`.

    pnpm --filter @bearing/history history positions --source lichess-broadcast   # about 4 min
    pnpm --filter @bearing/history history positions --source lumbra              # about 40 min, ~15 GB scratch on its disk
    pnpm --filter @bearing/history history positions-upload --source <s>          # the shards, then the manifest
    pnpm --filter @bearing/history history positions-prune --source <s>           # once it is wholly up: the indexes before

- Every position of every game from the start to move 30 (`maxPly` 60), once per game; set
  positions are left out. Positions two games or more reached are warm (counts, first and
  latest game, the best by classical rating, the moves played next); those one game reached are
  cold (the game alone). Broadcasts: 4,096 shards a tier (~21 KB warm, ~73 KB cold); Lumbra:
  32,768.
- A game is named by its place in its source's header blocks, so an index belongs to one build:
  the manifest carries a digest of the games manifest, and the app reads an index only while
  the two agree. The monthly commands keep the broadcasts' index with their build (built again once
  the build is up, the old one taken away, the new one sent), and Lumbra's after its build is up.
- Writes: the broadcasts' index is about 8,200 files a month, Lumbra's about 65,600 once.
- `history serve` serves the latest indexes beside the builds.

## Kiming's rating history

The team ratings' years before the store's last half year (`docs/research/RATINGS-V2.md` §9),
under their own root `ratings/v1/` of the same bucket. The layout is the contract in
`packages/domain/src/ratings-history.ts`. The builder reads a copy of the results and line-ups
(`results.jsonl`, `lineups.jsonl`, as `scripts/research/ratings/pull*.mjs` write them) from
`--ratings-data <dir>` (or `RATINGS_DATA`, or `~/kiming-ratings-data`) and writes its builds to
`served-ratings/` in the data folder. Once a month, after the month's first days:

    RATINGS_DATA=~/kiming-ratings-data node scripts/research/ratings/pull.mjs --prod           # results (the owner runs it)
    RATINGS_DATA=~/kiming-ratings-data node scripts/research/ratings/pull-lineups.mjs --prod   # line-ups (the owner runs it)
    pnpm --filter @bearing/history history ratings-build    # every game, all years (about 10 min, 14 threads)
    pnpm --filter @bearing/history history ratings-upload   # the new files, the manifests last
    pnpm --filter @bearing/history history ratings-prune    # once a build is wholly up: the files it replaced

- `ratings-build` walks every game "as known then" (a fit at the end of each day with a result,
  a point for each team that played, a weekly point while idle: the store's daily job, all years)
  and "as known now" (a two-sided fit at each month's end, each team read with its line-up of
  the month), cut into stretches that run on every thread but two. It writes one pack per build
  and `eras-<game>.json` and `report.json` beside it. `--games cs2,lol` builds some games only,
  `--at 2026-11-30` as of a day.
- `ratings-serve` serves the latest build on `localhost:5831`: run the app with
  `VITE_HISTORY_URL=http://localhost:5831` to read it.
- The files are named by their content: a month's upload puts up the years that changed and the
  manifests. The writer Worker must know the `ratings/` root (`history writer` once, after the
  change of 2026-12 that added it).
- A new model version (`teamModelOf`) needs nothing more: the build names it in every file, and
  the store's daily job rebuilds its own weeks when its version changes.

## Other commands

    pnpm --filter @bearing/history history run        # the broadcasts: fetch, canonical, build, upload, prune, index
    pnpm --filter @bearing/history history usage      # what R2's free plan has left this billing period
    pnpm --filter @bearing/history history people     # Wikidata's chess people and their pictures
    pnpm --filter @bearing/history history serve      # the latest broadcasts build on localhost:5830
    pnpm --filter @bearing/history history writer     # deploy the writer Worker and give it a new secret

`history convex` needs `--prod` or `--deployment <name>`; it never picks a deployment itself.

## Tests

    pnpm --filter @bearing/history test
