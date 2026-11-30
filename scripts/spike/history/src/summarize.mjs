// Median per candidate and op from measure.mjs result files. Usage: node summarize.mjs a.json [b.json…]
import fs from "node:fs";
for (const f of process.argv.slice(2)) {
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  console.log(`\n## ${f} throttle=${j.throttle} runs=${j.runs}`);
  const m = new Map();
  for (const r of j.results)
    r.ops.forEach((o, i) => {
      const k = `${r.cand}\t${i}\t${o.op}${o.args?.san ? " " + o.args.san.split(" ").length + "ply" : ""}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(o);
    });
  const med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
  for (const [k, os] of m) {
    const ms = os.map((o) => o.ms ?? NaN);
    console.log(`${k}\t${med(ms)} ms (min ${Math.min(...ms)}, max ${Math.max(...ms)})\t${med(os.map((o) => o.bytes))} B\t${med(os.map((o) => o.reqs))} req\t${JSON.stringify(os[0].res)}`);
  }
}
