// Candidate C: Parquet files on R2 queried by DuckDB-WASM.
// sides.parquet sorted by (p, d) so one player's rows sit in one or two row groups;
// games.parquet sorted by id (≈ date) for game lookups and whole-archive questions;
// games-full.parquet (with moves) as the canonical-archive size comparison.
// Usage: node build-c-parquet.mjs <workDir> <outDir> [rowGroup=10000]
import fs from "node:fs";
import path from "node:path";
import { DuckDBInstance } from "@duckdb/node-api";

const [work, outDir, rg = "10000"] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const t0 = Date.now();
const lap = (m) => console.log(`${m} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
const w = (f) => path.join(work, f).replace(/\\/g, "/");
const o = (f) => path.join(outDir, f).replace(/\\/g, "/");
const inst = await DuckDBInstance.create(":memory:");
const c = await inst.connect();
await c.run(`create table players as select * from read_json('${w("players.json")}')`);
fs.writeFileSync(
  path.join(outDir, "events.tmp.ndjson"),
  JSON.parse(fs.readFileSync(path.join(work, "events.json"), "utf8"))
    .map((name, eid) => JSON.stringify({ eid, name }))
    .join("\n"),
);
await c.run(`create table events as select * from read_json('${o("events.tmp.ndjson")}')`);
await c.run(
  `copy (select s.p, s.d, s.g, s.c, s.o, pl.name as oname, s.r, s.eco, s.ev from read_json('${w("sides.ndjson")}', columns={p:'INTEGER',d:'VARCHAR',g:'INTEGER',c:'VARCHAR',o:'INTEGER',r:'VARCHAR',eco:'VARCHAR',ev:'INTEGER'}) s join players pl on pl.pid = s.o order by s.p, s.d desc, s.g desc) to '${o("sides.parquet")}' (format parquet, compression zstd, row_group_size ${rg})`,
);
lap("sides.parquet");
await c.run(
  `copy (select * from read_json('${w("games.ndjson")}', columns={id:'INTEGER',d:'VARCHAR',w:'INTEGER',b:'INTEGER',we:'INTEGER',be:'INTEGER',res:'VARCHAR',eco:'VARCHAR',n:'INTEGER',ev:'INTEGER',rd:'VARCHAR'}) order by id) to '${o("games.parquet")}' (format parquet, compression zstd, row_group_size ${rg})`,
);
lap("games.parquet");
await c.run(`copy (select * from players order by pid) to '${o("players.parquet")}' (format parquet, compression zstd)`);
await c.run(`copy (select * from events order by eid) to '${o("events.parquet")}' (format parquet, compression zstd)`);
await c.run(`copy (select * from read_json('${w("games.ndjson.gz")}', columns={id:'INTEGER',g:'VARCHAR',r:'VARCHAR',ev:'VARCHAR',rn:'VARCHAR',d:'VARCHAR',w:'VARCHAR',b:'VARCHAR',wf:'BIGINT',bf:'BIGINT',we:'INTEGER',be:'INTEGER',wt:'VARCHAR',bt:'VARCHAR',res:'VARCHAR',eco:'VARCHAR',op:'VARCHAR',tc:'VARCHAR',n:'INTEGER',mv:'VARCHAR'}) order by id) to '${o("games-full.parquet")}' (format parquet, compression zstd, row_group_size 100000)`);
lap("games-full.parquet (canonical with moves)");
const stats = {};
for (const f of fs.readdirSync(outDir).filter((f) => f.endsWith(".parquet"))) stats[f] = fs.statSync(path.join(outDir, f)).size;
const r = await c.runAndReadAll(`select count(*) from parquet_metadata('${o("sides.parquet")}') group by all`);
stats.sidesRowGroupColumnChunks = Number(r.getRows()[0][0]);
fs.writeFileSync(path.join(outDir, "stats.json"), JSON.stringify(stats, null, 1));
lap(JSON.stringify(stats));
