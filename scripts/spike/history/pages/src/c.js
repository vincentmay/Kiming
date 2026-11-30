// Candidate C: DuckDB-WASM querying Parquet files on R2 with range requests.
import * as duckdb from "@duckdb/duckdb-wasm";
const q = new URLSearchParams(location.search);
const BASE = q.get("base");
let db = null;
let conn = null;
let PID;
const rows = (t) => t.toArray();

async function init() {
  const worker = new Worker("/vendor/duckdb-browser-eh.worker.js");
  db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate("/vendor/duckdb-eh.wasm");
  // without this DuckDB-WASM downloads whole files instead of range-reading them
  await db.open({ filesystem: { reliableHeadRequests: true, allowFullHTTPReads: false } });
  // files are addressed by URL in SQL
  conn = await db.connect();
}

window.ops = {
  async player({ pid }) {
    PID = pid;
    await init();
    const r = rows(await conn.query(`select d,g,c,o,oname,r,eco,ev from '${BASE}/C/sides.parquet' where p=${pid} order by d desc limit 50`));
    return { rows: r.length };
  },
  async playerAll() {
    const r = rows(await conn.query(`select d,g,c,o,oname,r,eco,ev from '${BASE}/C/sides.parquet' where p=${PID} order by d desc`));
    return { rows: r.length };
  },
  async filter({ year, c, r: res }) {
    const r = rows(await conn.query(`select d,g,c,o,oname,r,eco,ev from '${BASE}/C/sides.parquet' where p=${PID} and d>='${year}' and d<'${Number(year) + 1}' and c='${c}' and r='${res}' order by d desc limit 50`));
    return { rows: r.length };
  },
  async h2h({ opp }) {
    const r = rows(await conn.query(`select d,g,c,r,eco from '${BASE}/C/sides.parquet' where p=${PID} and o=${opp} order by d desc`));
    return { rows: r.length };
  },
  async game({ id }) {
    const h = rows(await conn.query(`select rd from '${BASE}/C/games.parquet' where id=${id}`));
    const round = await (await fetch(`${BASE}/A/r/${h[0].rd}.json.gz`)).json();
    return { plies: round.g.find((x) => x[0] === id)[4].split(" ").length };
  },
  async archive({ year }) {
    // "most common opening in <year>" across all games
    const r = rows(await conn.query(`select eco, count(*) n from '${BASE}/C/games.parquet' where d >= '${year}' and d < '${Number(year) + 1}' group by eco order by n desc limit 5`));
    return { rows: r.length, top: String(r[0]?.eco) };
  },
};
window.ready = true;
