// Candidate D: Convex rows (LOCAL backend only) for headers; moves from the round files on R2.
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
const q = new URLSearchParams(location.search);
const BASE = q.get("base");
const client = new ConvexHttpClient(q.get("convex"));
const f = (n) => makeFunctionReference(n);
let PID;

window.ops = {
  async search({ name }) {
    const r = await client.query(f("chess:search"), { q: name });
    return { rows: r.length, top: r[0]?.name };
  },
  async player({ pid }) {
    PID = pid;
    const r = await client.query(f("chess:playerPage"), { p: pid, paginationOpts: { numItems: 50, cursor: null } });
    return { rows: r.page.length };
  },
  async playerAll() {
    const r = await client.query(f("chess:playerAll"), { p: PID });
    return { rows: r.length };
  },
  async filter({ year, c, r: res }) {
    // year range from the index, colour and result filtered inside the player's range
    const r = await client.query(f("chess:playerFiltered"), { p: PID, year, c, r: res, limit: 50 });
    return { rows: r.length };
  },
  async h2h({ opp }) {
    const r = await client.query(f("chess:h2h"), { p: PID, o: opp });
    return { rows: r.length };
  },
  async game({ id }) {
    const h = await client.query(f("chess:game"), { key: id });
    const round = await (await fetch(`${BASE}/A/r/${h.rd}.json.gz`)).json();
    return { plies: round.g.find((x) => x[0] === id)[4].split(" ").length };
  },
};
window.ready = true;
