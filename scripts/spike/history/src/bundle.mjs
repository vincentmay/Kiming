// Bundles the measurement pages and copies the wasm/worker files they need.
import * as esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const p = (...x) => path.join(root, ...x);
await esbuild.build({
  entryPoints: ["a", "b", "c", "d", "p"].map((x) => p("pages", "src", `${x}.js`)),
  outdir: p("pages", "dist"),
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  splitting: true,
  metafile: true,
});
fs.mkdirSync(p("pages", "vendor"), { recursive: true });
const copy = (from, name) => fs.copyFileSync(p("node_modules", ...from.split("/")), p("pages", "vendor", name));
copy("sql.js-httpvfs/dist/sqlite.worker.js", "sqlite.worker.js");
copy("sql.js-httpvfs/dist/sql-wasm.wasm", "sql-wasm.wasm");
copy("@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js", "duckdb-browser-eh.worker.js");
copy("@duckdb/duckdb-wasm/dist/duckdb-eh.wasm", "duckdb-eh.wasm");
for (const f of fs.readdirSync(p("pages", "dist"))) console.log(f, fs.statSync(p("pages", "dist", f)).size);
