// Static server for the measurement pages: /pages/* (bundles), /vendor/* (wasm/workers, brotli
// like a CDN would), /data/* (local copy of the R2 layout: .gz served with Content-Encoding gzip,
// everything else with Range support). Usage: node server.mjs <workDir> [port=8099]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const [work, port = "8099"] = process.argv.slice(2);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".parquet": "application/octet-stream" };
const brCache = new Map();
http
  .createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    let file;
    if (u.pathname.startsWith("/data/")) file = path.join(work, decodeURIComponent(u.pathname.slice(6)));
    else if (u.pathname.startsWith("/vendor/")) file = path.join(root, "pages", "vendor", u.pathname.slice(8));
    else file = path.join(root, "pages", u.pathname === "/" ? "index.html" : u.pathname.slice(1));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404, { "access-control-allow-origin": "*" });
      return res.end();
    }
    const h = { "access-control-allow-origin": "*", "access-control-expose-headers": "Content-Length, Content-Range, Accept-Ranges", "cache-control": u.pathname.startsWith("/data/") ? "no-store" : "public, max-age=3600" };
    if (file.endsWith(".gz")) {
      h["content-encoding"] = "gzip";
      h["content-type"] = file.includes(".json") ? "application/json" : "application/octet-stream";
      res.writeHead(200, h);
      return fs.createReadStream(file).pipe(res);
    }
    h["content-type"] = types[path.extname(file)] || "application/octet-stream";
    const size = fs.statSync(file).size;
    const range = req.headers.range;
    if (process.env.LOG) console.log(req.method, u.pathname, range || "-", JSON.stringify(req.headers).slice(0, 200));
    if (range) {
      const m = /bytes=(\d+)-(\d*)/.exec(range);
      const a = Number(m[1]);
      const b = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      h["content-range"] = `bytes ${a}-${b}/${size}`;
      h["accept-ranges"] = "bytes";
      h["content-length"] = b - a + 1;
      res.writeHead(206, h);
      if (req.method === "HEAD") return res.end();
      return fs.createReadStream(file, { start: a, end: b }).pipe(res);
    }
    h["accept-ranges"] = "bytes";
    if (u.pathname.startsWith("/vendor/") || u.pathname.startsWith("/pages/") || !u.pathname.startsWith("/data/")) {
      if ((req.headers["accept-encoding"] || "").includes("br") && size > 1024) {
        let br = brCache.get(file);
        if (!br) brCache.set(file, (br = zlib.brotliCompressSync(fs.readFileSync(file), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } })));
        h["content-encoding"] = "br";
        h["content-length"] = br.length;
        res.writeHead(200, h);
        return res.end(req.method === "HEAD" ? undefined : br);
      }
    }
    h["content-length"] = size;
    res.writeHead(200, h);
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  })
  .listen(Number(port), () => console.log(`listening ${port}`));
