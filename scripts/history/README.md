# Chess history importer

Builds Kiming's chess history and puts it on R2: the files the player and game pages read
(`kiming-history`, public at `https://history.kiming.vincentmay.com`) and the archive they are
built from (`kiming-archive`, private). The layout of the served files is the contract in
`packages/domain/src/chess-history.ts`; sources, licences and measurements are in
`docs/DATA-SOURCES.md`.

Everything runs on the owner's machine. Data lives outside the repository, in
`~/kiming-history-data` (or `--data <dir>`, or `KIMING_HISTORY_DATA`):

| Folder           | What                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------ |
| `raw/`           | Downloads as they came: Lichess's monthly broadcast files, Lumbra's 7z and its PGN   |
| `archive/`       | The canonical archive: one game a line, gzipped NDJSON, a source a root              |
| `served/`        | Builds of the broadcasts' served files (two kept)                                    |
| `served-lumbra/` | Builds of Lumbra's served files (or wherever `--lumbra-served` says; remembered)     |
| `people/`        | Wikidata's chess people and Commons's pictures, every answer kept                    |
| `state/`         | What is up (`uploaded-*.txt`), the writer's secret, R2 writes by month, Lumbra state |

## Sources

- **Lichess broadcasts** (CC BY-SA 4.0), 2020 on: `chess/lichess-broadcast/v1`.
- **Lumbra's Gigabase** (CC BY-NC 4.0, by Michael Jansen), over-the-board games from the
  nineteenth century on: `chess/lumbra/v1`. Non-commercial only; Lumbra sells a commercial
  licence. Its files never mix with the broadcasts': it can be licensed or taken out on its own
  (delete `chess/lumbra/v1/` and `canonical/lumbra/`, and the app shows the broadcasts alone).
- **Wikidata** (CC0) and **Commons** (each picture its own licence): the people of note,
  `chess/wikidata-people/v1`.

## The monthly run

One command, safe to run again and again, meant for a scheduled task early each month:

    pnpm --filter @bearing/history history continue

It fetches the month Lichess has published since, writes it to the canonical archive, builds
and uploads the broadcasts' files, takes away the files no build names any more, copies the
archive, and then uploads as much of the Lumbra build as the month has left, the best-known
players first. It never makes more than 900,000 R2 writes in a calendar month (UTC): every
write is counted in `state/r2-writes.json`, and `--max-writes <n>` lowers the cap of one run.
A run that stops part way carries on where it stopped. When a month's Lumbra share is used up it
says how many files are left; the next month's run sends them.

Measured: the broadcasts' month is about 30,000 writes; the rest of the month is Lumbra's.

## Lumbra's Gigabase, step by step

The download is by hand (the site asks for it): "OTB Complete" from
[lumbrasgigabase.com](https://lumbrasgigabase.com/en/), unpacked with 7-Zip into
`raw/lumbra/LumbrasGigabase_OTB_Complete.pgn`, the 7z kept beside it.

    pnpm --filter @bearing/history history lumbra-canonical   # the PGN to canonical parts (15 min, 14 threads)
    pnpm --filter @bearing/history history lumbra-build --lumbra-served D:/kiming-history-data/served-lumbra
    pnpm --filter @bearing/history history lumbra-upload      # as much as the month allows
    pnpm --filter @bearing/history history lumbra-archive     # the 7z to kiming-archive (--canonical: the parts too)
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

## Other commands

    pnpm --filter @bearing/history history run        # the broadcasts: fetch, canonical, build, upload, prune, archive
    pnpm --filter @bearing/history history people     # Wikidata's chess people and their pictures
    pnpm --filter @bearing/history history serve      # the latest broadcasts build on localhost:5830
    pnpm --filter @bearing/history history writer     # deploy the writer Worker and give it a new secret

`history convex` needs `--prod` or `--deployment <name>`; it never picks a deployment itself.

## Tests

    pnpm --filter @bearing/history test
