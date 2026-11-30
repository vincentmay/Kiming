# Full history on (almost) free plans

Desk research of 2026-11-30 for the candidate design: esports history, chess players, chess events
and live data in Convex; the 14 M chess games only as files on R2. No code, deploys or cloud
commands. Marks: **[read]** official page read today, **[forum]** third-party, **[assume]** my
estimate, **[unverified]** not confirmed.

## Recommendation

**Adopt the candidate on Convex Starter, with usage limits set on prod.** Expect **about $1–3 a
month** in steady state and **$1–2 once** for the import. R2 stays at or near $0.

1. **Convex Free cannot hold it.** Free includes 0.5 GB of storage for the whole team, indexes
   included [read]. Full esports history alone comes to 4–8 GB billed (table below), so Starter
   is needed, and it requires a card. The CLI already warned on 2026-11-16 that the projects were
   "above the Free plan limits".
2. **Make surprises impossible where Convex allows it.** Set *disable* thresholds on the prod
   deployment for calls, database I/O, search and egress. Set warnings at about half of each.
   Storage cannot be capped, but it grows only when Kiming imports something.
3. **Keep archive rows slim.** Never put archive data in `matches`, which has 7 indexes and the
   full `doc`. That choice alone roughly doubles the bill.
4. **R2: public bucket on a custom domain, with a Cache Rule.** The `vincentmay.com` zone is
   already on Cloudflare. Keep public files under 10 GB, for example by building the position
   index to ply 30 first, or accept about $0.05–0.15 a month above that. Pack per-player files
   so that writes stay under 1 M a month.
5. **Not now:** D1, which is too small and too slow to load on the free plan; in-browser
   SQL/Parquet, which is new technology and not needed for the pages planned; and other hosts.
6. **Canonical archive: NDJSON, gzipped, partitioned by source and month**, built from the raw
   files. Every serving layer is rebuilt from it.

## 1. Convex billing

| Question             | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Index cost           | "Each index is priced as another copy of the table", and storage "includes database rows and indexes" [read]. A table with *n* indexes is billed at about (1 + *n*) × its data, however few fields the indexes cover. Whether the built-in `by_id` and `by_creation_time` count is **[unverified]**. Search indexes are billed separately as *search storage*                                                                                                                                                                                                                                                     |
| Document size        | Convex's own encoding [read, `convex/values/size.ts`]: a string costs 1 + UTF-8 bytes + 1, a number 9, an object 1 + Σ(field name + 1 + value) + 1, an array 1 + Σ items + 1. `_id` and `_creationTime` add about 61 B. Field names are stored in **every** document, so short names save storage in every copy                                                                                                                                                                                                                                                                                                  |
| Free plan            | 1 M calls, 20 GB-h of actions, **0.5 GB storage, 1 GB I/O a month**, 1 GB files, 1 GB egress, 0.5 GB search storage, 3,000 search query-GB; 40 deployments [read]. At the caps, "new mutations that attempt to commit more insertions or updates may fail" [read]. Past them "for an extended period", the deployment "may return HTTP errors" [read: FAQ]                                                                                                                                                                                                                                                       |
| Scope                | "Limits are applied per team"; usage is "the sum of all your projects' individual usage" [read]. Dev and preview deployments therefore count against prod's allowance **[assume: the docs do not say "dev" in so many words]**. Keep the dev deployment on the sample world                                                                                                                                                                                                                                                                                                                                      |
| Starter              | Same allowances included, then $2.20 per M calls, **$0.22/GB-month stored, $0.22/GB I/O**, $0.33/GB-h, $0.033/GB files, $0.132/GB egress, $0.55/GB search storage, $0.11 per 1,000 query-GB [read]                                                                                                                                                                                                                                                                                                                                                                                                               |
| Caps and alerts      | **Usage limits, per deployment** [read]: calls, action compute, database I/O, search, egress, AI Gateway. Not storage. Above a *disable threshold* the deployment returns errors until the window resets (daily or monthly, UTC) or the limit is raised. *Warnings* are emailed for prod and preview deployments, not dev. **Team spending limits** in dollars, with warn or disable, need "an active Convex subscription" [read]. They were announced for Pro [read, 2025], and whether Starter has them is **[unverified: check Team settings → Billing]**. Emails are sent when a deployment nears its caps [read] |

### Full esports history on Starter [assume: volumes from HISTORY-PLAN §3.1, sizes from §1.2]

| Part                                                    | Raw     | Indexes in the current schema → billed | Slim archive table → billed |
| ------------------------------------------------------- | ------- | -------------------------------------- | --------------------------- |
| 180k series (CS2 90k, LoL 60k, RL 30k), ~0.7 KB each    | 0.13 GB | `matches`, 7 → 1.0 GB                  | 2 indexes → 0.4 GB          |
| LoL game detail, 138,851 × 4 KB                         | 0.56 GB | inside `matches.doc` → 4.4 GB          | `by_key` only → 1.1 GB      |
| RL lines, Trackmania cups                               | 0.1 GB  | in `matches` → 0.8 GB                  | `by_key` → 0.2 GB           |
| `results`, one row per series                           | 0.05 GB | 4 → 0.27 GB                            | same                        |
| ~30k events, 2.7–8.6 KB each                            | 0.15 GB | `tournaments`, 5 → 0.9 GB              | same                        |
| Teams, players, stints, tenures                         | 0.06 GB | ~4 → 0.25 GB                           | same                        |
| Derived (ratings over time, careers)                    | 0.15 GB | ~1 → 0.3 GB                            | same                        |
| **Esports total**                                       | ~1.2 GB | **~8 GB → $1.65/month**                | **~3.5 GB → $0.65/month**   |
| Chess players (~1 M) and events (ARCHITECTURE §cost)    |         | ~1.2–1.8 GB → +$0.3–0.4                |                             |
| History I/O, ~10k views a day, cached queries free [forum] |      | 2–5 GB → $0.2–1                        |                             |

Steady total: **about $1–3 a month**. The one-off import writes all rows and all index copies:
4–8 GB of I/O, about **$1–2 once** [assume: writes count as I/O, "data transferred between
functions and the database"].

## 2. Cloudflare free tiers

| Product                  | Free                                                                                                                                                                                                                                                                                                       | Paid                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| R2 (Standard)            | 10 GB-month, 1 M class A (Put, List, Copy), 10 M class B (Get, Head), egress free. The free tier does not apply to Infrequent Access [read]                                                                                                                                                                | $0.015/GB, $4.50 per M A, $0.36 per M B                                                      |
| r2.dev                   | "Rate-limited and should only be used for development"; no cache, WAF or Bot Management [read]                                                                                                                                                                                                             | —                                                                                            |
| R2 custom domain         | Needs a zone in the same account [read]. The cache applies, but **JSON is not cached by default**: add a Cache Rule "eligible for cache" with an Edge TTL. Max cacheable file 512 MB on Free [read]. Use Smart Tiered Cache [read]. Only cache misses cost class B                                         | —                                                                                            |
| D1                       | 10 databases, **500 MB each, 5 GB per account**; **5 M rows read and 100k rows written a day**; queries fail until 00:00 UTC once a cap is hit; 50 queries per invocation [read]                                                                                                                          | Workers Paid $5: 10 GB per database, 25 bn reads and 50 M writes a month, $0.75/GB above 5 GB |
| Workers / Pages Functions | 100k requests a day, shared with Pages Functions; 10 ms CPU; 50 subrequests; error 1027 or fail-open past the cap [read]. Static assets are free and unlimited [read]                                                                                                                                     | No request cap                                                                               |
| Cache API                | Per data centre, not replicated, no tiered cache; `put` rejects 206 responses, but `match` serves ranges [read]                                                                                                                                                                                           | Same                                                                                         |
| Spend controls           | Spending limits exist for Workers and Durable Objects only, and do not cover R2 or D1. Account budget alerts send email only [read]                                                                                                                                                                         |                                                                                              |

R2 for the candidate [assume]: moves ~4 GB, per-player lists ~1–2 GB, position index 3 GB (to
ply 30) to 10 GB (full depth), raw files 4–5 GB. **To stay at $0**, keep public files to moves,
player lists and the ply-30 index (~8–9 GB), and keep the raw files on the owner's disk plus a
free private backup (§6). Full depth plus raw costs about $0.15 a month. Upload: 1–2 M files cost
$0–4.50 once. Spread the upload over two months, or pack small players into hash shards: one
file per player with ≥ 50 games, the rest in about 65k shard files. **Enabling R2 asks for a
payment method even on the free tier [forum].**

**D1 for chess headers:** 14 M rows at ~400 B with indexes is about 5.6 GB, more than the 5 GB
free per account. The masters subset (~3 M, ~1.2 GB) fits only across three or more 500 MB
databases, with queries fanned out by hand. Loading it costs one row write per row **plus one
per index**, about 6–9 M writes, or **60–90 days** at 100k a day [read: the counting rules]. Every
read also runs a Function against the 100k requests a day. Not a fit; on Workers Paid it would be
about $5–6 a month.

## 3. Static, queryable archives

| Library                                     | State                                                                                                                                       | Notes                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| sql.js-httpvfs                              | **Unmaintained**: last commit 2023-03-02; the author calls it a demonstration, the VFS has no tests and no cache eviction [read]            | 3.7k stars; no known production users [unverified]                                                                                                                                                                                                                                                         |
| sqlite-wasm-http (official SQLite WASM + HTTP VFS) | "Experimental"; last release 1.2.0 on 2023-12-12; only dependency bumps since [read]                                                  | Its shared cache needs `SharedArrayBuffer`, so **COOP/COEP headers**, which would block Kiming's cross-origin pictures (PandaScore, Lichess) unless those hosts send CORP [assume]. Without them it falls back to a synchronous backend                                                                    |
| wa-sqlite                                   | Active (commit 2026-11-18) [read]                                                                                                           | Ships IndexedDB and OPFS VFSs, **no HTTP VFS** [read]; one would have to be written                                                                                                                                                                                                                       |
| DuckDB-WASM + Parquet                       | Active; 2.0.1 stable [read]                                                                                                                 | Its JS httpfs "fetches only the required byte ranges"; the built-in httpfs extension may download whole files [read]. About 3.2 MB of compressed WASM with extensions [read: README]. 4 GB WASM memory, and iOS Safari is stricter [read; iOS figures from a WebKit bug, not DuckDB]. Used by Observable Framework and Evidence [unverified today] |

**Range requests through Cloudflare:** the cache serves ranges from full or partly cached files
and checks the 512 MB limit against the whole file. Origin Range Requests fetch in 1 MiB-aligned
pieces [read]. R2 supports ranged GETs. How compression interacts with 206 responses on a
custom domain is **[unverified: the prototype should check `cf-cache-status` and `Content-Range`]**.

**New technology for the owner:** all four. Drizzle/SQLite is server-side; a WASM SQLite with an
HTTP VFS, DuckDB and Parquet are not in the stack. Keep them out unless a feature needs ad-hoc
queries that no file layout or Convex index answers.

## 4. Migration path

- **Three layers, as in a data lake** (raw → normalised → served, the "medallion" pattern
  ([Databricks](https://www.databricks.com/glossary/medallion-architecture), [unverified today])).
  **Raw** holds the source files, untouched: Lumbra's 7z and Lichess's `.pgn.zst`. **Canonical**
  holds normalised games. **Served** holds the R2 per-player and per-round files, the position
  index and any Convex rows. Each served layer is a pure function of the canonical layer, so it
  can be thrown away and rebuilt.
- **Lichess as the model:** monthly files that "are not cumulative", in PGN + zstd, with
  `sha256sums.txt` [read]. Its explorer is rebuilt from them.
- **Format: NDJSON (one game per line) gzipped**, with a stable `id` (source + source id),
  `schema` version, `license` (`lumbra-by-nc` | `lichess-by-sa`), the header fields and the moves.
  - Convex: `npx convex import` takes JSONL directly, at most 16 MiB a line [read].
  - Postgres: `COPY` into `jsonb`, or one DuckDB CLI command to CSV or Parquet.
  - D1: SQL generated by a small Node script.
  - Parquet would mean a new library today. Converting later is one command, so it is not worth
    choosing now.
  - gzip is built into Node. zstd in `node:zlib` is newer [unverified for the pinned Node version].
- **Partitioning:** `canonical/<source>/<yyyy>/<yyyy-mm>.ndjson.gz`, with one file per year for
  pre-1971 Lumbra, plus a `MANIFEST.json` holding counts and sha256 values. Corrections write a
  new file version and never edit one in place.
- **Moving to Convex rows later** is then one import of a header-only projection into empty
  `chessGames` and `chessSides` tables. The ids already match the R2 files, so no URL changes.

## 5. Licences [not legal advice]

- **Serving files publicly is sharing.** CC 4.0 defines *Share* as "to provide material to the
  public by any means" [read]. For Lumbra, the EU database right is licensed under the same terms
  (§4), and the bucket as a whole is "a substantial portion" [read].
- **Each public file**, or at least each file family, carries a small `attribution` object: the
  creator ("Lumbra's Gigabase © 2024-2026 by Michael Jansen" [read]; "Lichess broadcasts"), a
  licence URL, "changes: normalised, annotations removed", and a link to an attribution page
  holding the disclaimer. A URI to such a page satisfies 3(a) "in any reasonable manner" [read].
  Every page that shows the games repeats the credit.
- **BY-SA:** adapted material must be shared under BY-SA 4.0 or a compatible licence, with the
  licence linked [read]. Broadcast-derived files are BY-SA; Lumbra-derived files are BY-NC. **Keep
  them in separate files and separate indexes**, as HISTORY-PLAN §8.2 already says.
- **No extra restrictions:** public files may not carry terms or technical measures that restrict
  what the licence allows [read §2(a)(5)(B)].
- **Keep raw downloads private: yes.** The licence does not require it. But Lumbra dropped TWIC so
  that its exports would not undercut its donations [read], GRID forbids handing data on, and
  public raw dumps add nothing to Kiming.

## 6. Other hosts

| Host                    | Free                                                                                        | Fit                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Cloudflare Pages assets | Unlimited requests; 20k files a site, 25 MiB each [read]                                    | Good for a few hundred chunk files, bad for per-player files; couples data to code deploys   |
| Hugging Face            | Public best-effort; **100 GB private** for free users [read]                                | Public use expects community reuse; **good as a free private backup** of raw and canonical files. New vendor |
| Backblaze B2            | 10 GB; free egress through Cloudflare; class B/C free [read]                                | R2-like; a second vendor for no gain                                                         |
| Turso (libSQL)          | 5 GB, 100 DBs, 500 M reads and 10 M writes a month [read]                                   | Could hold masters headers; **new technology**                                               |
| GitHub Pages            | 1 GB a site, 100 GB a month soft; "not … a free web-hosting service" [read]                 | No                                                                                           |
| Convex file storage     | 1 GB, egress $0.132/GB [read]                                                               | No                                                                                           |

R2 stays the best fit: same account as the app, free egress, a cache in front, and $0.015/GB
above 10 GB.

## Sources

- Convex: [pricing](https://www.convex.dev/pricing) · [FAQ](https://www.convex.dev/pricing/faq) ·
  [limits](https://docs.convex.dev/production/state/limits) ·
  [usage limits](https://docs.convex.dev/production/usage-limits) ·
  [team spending limits](https://docs.convex.dev/dashboard/teams) ·
  [Pro spending limits, 2025](https://news.convex.dev/making-convex-plans-more-friendly/) ·
  [size.ts](https://cdn.jsdelivr.net/npm/convex@1.39.1/src/values/size.ts) ·
  [staged indexes](https://docs.convex.dev/database/reading-data/indexes/)
- Cloudflare: [R2 pricing](https://developers.cloudflare.com/r2/pricing/) ·
  [public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/) ·
  [default cache](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/) ·
  [range requests](https://developers.cloudflare.com/cache/reference/range-requests/) ·
  [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) ·
  [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) ·
  [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) ·
  [Pages Functions pricing](https://developers.cloudflare.com/pages/functions/pricing/) ·
  [Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/) ·
  [spend management](https://developers.cloudflare.com/billing/manage/spend-management/) ·
  R2 payment method: [guide](https://tech-insider.org/how-to-set-up-cloudflare-r2-2026/) [forum]
- Libraries: [sql.js-httpvfs](https://github.com/phiresky/sql.js-httpvfs) ·
  [sqlite-wasm-http](https://github.com/mmomtchev/sqlite-wasm-http) ·
  [wa-sqlite](https://github.com/rhashimoto/wa-sqlite) ·
  [DuckDB-WASM](https://duckdb.org/docs/2.0/clients/wasm/overview.html) ·
  [repo](https://github.com/duckdb/duckdb-wasm) ·
  [WebKit memory bug](https://bugs.webkit.org/show_bug.cgi?id=256703)
- Data and licences: [Lichess database](https://database.lichess.org/) ·
  [Lumbra's Gigabase](https://lumbrasgigabase.com/en/) ·
  [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/legalcode.en) ·
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/legalcode.en)
- Hosts: [Hugging Face storage](https://huggingface.co/docs/hub/storage-limits) ·
  [Backblaze B2](https://www.backblaze.com/cloud-storage/pricing) · [Turso](https://turso.tech/pricing) ·
  [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
