// Physical storage of the LOCAL Convex backend (its SQLite file): bytes of documents and of index
// entries per table/index, to compare with Convex's billing rule ("each index is priced as
// another copy of the table"). Read-only. Usage: node convex-storage.mjs <convex_local_backend.sqlite3> [schemaOnly]
import { DatabaseSync } from "node:sqlite";
const [file, schemaOnly] = process.argv.slice(2);
const db = new DatabaseSync(file, { readOnly: true });
const tables = db.prepare("select name, sql from sqlite_master where type in ('table','index')").all();
if (schemaOnly) {
  for (const t of tables) console.log(t.sql);
  process.exit(0);
}
// documents: json_value per table_id (latest revisions only)
const docs = db.prepare("select hex(table_id) t, count(*) n, sum(length(json_value)) b from documents where deleted = 0 group by table_id").all();
for (const d of docs) if (d.n > 1000) console.log("docs", d.t.slice(0, 8), d.n, d.b, (d.b / d.n).toFixed(1));
const idx = db.prepare("select hex(index_id) i, count(*) n, sum(length(key)) kb from indexes where deleted = 0 group by index_id").all();
for (const x of idx) if (x.n > 1000) console.log("index", x.i.slice(0, 8), x.n, x.kb, (x.kb / x.n).toFixed(1));
