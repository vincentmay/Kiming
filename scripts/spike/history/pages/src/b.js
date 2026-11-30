// Candidate B: SQLite files on R2 read with HTTP range requests (sql.js-httpvfs, chunked).
import { createDbWorker } from "sql.js-httpvfs";
const q = new URLSearchParams(location.search);
const BASE = q.get("base");
let hdr = null;
let mv = null;
const open = (name) => createDbWorker([{ from: "jsonconfig", configUrl: `${BASE}/B/${name}/config.json` }], "/vendor/sqlite.worker.js", "/vendor/sql-wasm.wasm");
const rows = (res) => (res[0] ? res[0].values : []);
let PID;

window.ops = {
  async player({ pid }) {
    PID = pid;
    hdr = await open("hdr");
    const r = rows(await hdr.db.exec("select d,g,c,o,oname,r,eco,ev from sides where p=? order by d desc limit 50", [pid]));
    return { rows: r.length };
  },
  async playerAll() {
    const r = rows(await hdr.db.exec("select d,g,c,o,oname,r,eco,ev from sides where p=? order by d desc", [PID]));
    return { rows: r.length };
  },
  async filter({ year, c, r: res }) {
    const r = rows(await hdr.db.exec("select d,g,c,o,oname,r,eco,ev from sides where p=? and d>=? and d<? and c=? and r=? order by d desc limit 50", [PID, `${year}`, `${Number(year) + 1}`, c, res]));
    return { rows: r.length };
  },
  async h2h({ opp }) {
    const r = rows(await hdr.db.exec("select d,g,c,r,eco from sides where p=? and o=? order by d desc", [PID, opp]));
    return { rows: r.length };
  },
  async game({ id }) {
    const h = rows(await hdr.db.exec("select * from games where id=?", [id]));
    if (!mv) mv = await open("mv");
    const m = rows(await mv.db.exec("select mv from moves where id=?", [id]));
    return { hdr: h.length, plies: m[0][0].split(" ").length };
  },
  async bytes() {
    return { hdr: hdr ? await hdr.worker.bytesRead : 0, mv: mv ? await mv.worker.bytesRead : 0 };
  },
};
window.ready = true;
