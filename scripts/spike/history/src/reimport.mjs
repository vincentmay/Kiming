// "Re-import later" in one step: from the canonical Parquet archive to the JSONL files that
// `npx convex import` takes (chessGames, chessSides), timed. The same SELECTs feed Postgres
// through DuckDB's postgres extension (ATTACH 'postgres:...' AS pg; INSERT INTO pg.x SELECT ...).
// Usage: node reimport.mjs <games-full.parquet> <outDir>
import fs from "node:fs";
import path from "node:path";
import { DuckDBInstance } from "@duckdb/node-api";
const [src, outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const p = (f) => path.join(outDir, f).replace(/\\/g, "/");
const s = src.replace(/\\/g, "/");
const t0 = Date.now();
const c = await (await DuckDBInstance.create(":memory:")).connect();
// player identity as in build.mjs: FIDE id, else the name
await c.run(`create table g as select *, coalesce('f' || wf, 'n:' || lower(w)) wk, coalesce('f' || bf, 'n:' || lower(b)) bk from '${s}'`);
await c.run(`create table pl as select k, row_number() over (order by k) - 1 pid from (select wk k from g union select bk from g)`);
await c.run(`copy (select g.id key, coalesce(d,'') d, pw.pid w, pb.pid b, we, be, res, eco, n, r rd from g join pl pw on pw.k = wk join pl pb on pb.k = bk) to '${p("chessGames.jsonl")}' (format json)`);
await c.run(`copy (
  select pw.pid p, coalesce(d,'') d, g.id g, 'w' c, pb.pid o, b "on", case res when '1-0' then 'w' when '0-1' then 'l' when '1/2-1/2' then 'd' else 'u' end r, eco from g join pl pw on pw.k = wk join pl pb on pb.k = bk
  union all
  select pb.pid, coalesce(d,''), g.id, 'b', pw.pid, w, case res when '0-1' then 'w' when '1-0' then 'l' when '1/2-1/2' then 'd' else 'u' end, eco from g join pl pw on pw.k = wk join pl pb on pb.k = bk
) to '${p("chessSides.jsonl")}' (format json)`);
console.log(JSON.stringify({ seconds: (Date.now() - t0) / 1000, games: fs.statSync(p("chessGames.jsonl")).size, sides: fs.statSync(p("chessSides.jsonl")).size }));
