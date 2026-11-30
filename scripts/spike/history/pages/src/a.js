// Candidate A: per-player gzipped JSON files + per-round moves files.
const q = new URLSearchParams(location.search);
const BASE = q.get("base");
let pf = null;
const getJson = async (p) => (await fetch(`${BASE}/${p}`)).json();
const view = (r) => ({ id: r[0], d: r[1], c: r[2] ? "b" : "w", opp: pf.o[r[3]][1], r: r[4], eco: r[5], ev: pf.e[r[7]][1] });

window.ops = {
  async player({ pid }) {
    pf = await getJson(`A/p/${pid}.json.gz`);
    return { rows: pf.g.slice(0, 50).map(view).length, total: pf.g.length };
  },
  async filter({ year, c, r }) {
    const out = pf.g.filter((x) => x[1]?.startsWith(year) && x[2] === (c === "b" ? 1 : 0) && x[4] === r);
    return { rows: out.slice(0, 50).map(view).length, total: out.length };
  },
  async h2h({ opp }) {
    const out = pf.g.filter((x) => pf.o[x[3]][0] === opp);
    return { rows: out.length };
  },
  async game({ id }) {
    const row = pf.g.find((x) => x[0] === id);
    const round = await getJson(`A/r/${pf.r[row[8]][0]}.json.gz`);
    const g = round.g.find((x) => x[0] === id);
    return { plies: g[4].split(" ").length };
  },
};
window.ready = true;
