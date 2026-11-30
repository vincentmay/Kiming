// Position index lookup (shared by every candidate): warm + cold shard, then header blocks.
import { lookup, positionAfter } from "../../src/lookup.mjs";
const q = new URLSearchParams(location.search);
const BASE = q.get("base");
const getBytes = async (p) => new Uint8Array(await (await fetch(`${BASE}/${p}`)).arrayBuffer());
const getJson = async (p) => (await fetch(`${BASE}/${p}`)).json();

window.ops = {
  async pos({ san }) {
    const r = await lookup(getBytes, positionAfter(san.split(" ")));
    // headers of the returned games (≤ 20), grouped by 1,024-game block
    const blocks = [...new Set(r.ids.map((id) => id >> 10))];
    const hs = await Promise.all(blocks.map((b) => getJson(`A/gh/${b}.json.gz`)));
    const rows = r.ids.map((id) => hs[blocks.indexOf(id >> 10)].g.find((x) => x[0] === id));
    if (r.tier === "cold") {
      // verify a single-game hit by replaying that game from its round file
      const round = await getJson(`A/r/${rows[0][8]}.json.gz`);
      const mv = round.g.find((x) => x[0] === r.ids[0])[4].split(" ");
      const target = positionAfter(san.split(" "));
      let ok = false;
      const { Chess } = await import("chessops/chess");
      const { parseSan } = await import("chessops/san");
      const { makeFen } = await import("chessops/fen");
      const want = makeFen(target.toSetup()).split(" ").slice(0, 4).join(" ");
      const pos = Chess.default();
      for (const s of mv) {
        const m = parseSan(pos, s);
        if (!m) break;
        pos.play(m);
        if (makeFen(pos.toSetup()).split(" ").slice(0, 4).join(" ") === want) {
          ok = true;
          break;
        }
      }
      return { tier: r.tier, total: r.total, rows: rows.length, verified: ok };
    }
    return { tier: r.tier, total: r.total, rows: rows.length };
  },
};
window.ready = true;
