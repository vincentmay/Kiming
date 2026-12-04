/**
 * The Lichess broadcast games (CC BY-SA 4.0) from the history importer's canonical archive
 * (`~/kiming-history-data/archive/canonical/lichess-broadcast/<year>/<month>.ndjson.gz`, see
 * scripts/history/README.md), slimmed to what the chess experiments need and cached as one
 * JSON file in the ratings data folder. `KIMING_HISTORY_DATA` points elsewhere.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { DATA } from "../data.ts";

export interface ChessGame {
  /** Day since 1970. */
  day: number;
  /** Order within the day: the round label's number, for stable ordering. */
  round: number;
  w: string;
  b: string;
  we?: number;
  be?: number;
  /** 1 white won, 0.5 draw, 0 black won. */
  s: number;
  speed: "s" | "r" | "b";
  event: string;
  online: boolean;
}

const ROOT = process.env.KIMING_HISTORY_DATA ?? join(homedir(), "kiming-history-data");
const CACHE = join(DATA, "chess-broadcast.json");

export function loadBroadcast(): ChessGame[] {
  if (existsSync(CACHE)) return JSON.parse(readFileSync(CACHE, "utf8"));
  const dir = join(ROOT, "archive/canonical/lichess-broadcast");
  const out: ChessGame[] = [];
  for (const year of readdirSync(dir).sort())
    for (const f of readdirSync(join(dir, year)).sort()) {
      const text = gunzipSync(readFileSync(join(dir, year, f))).toString("utf8");
      for (const line of text.split("\n")) {
        if (!line) continue;
        const g = JSON.parse(line);
        const s =
          g.result === "1-0" ? 1 : g.result === "0-1" ? 0 : g.result === "1/2-1/2" ? 0.5 : -1;
        if (s < 0) continue;
        if (g.speed !== "s" && g.speed !== "r" && g.speed !== "b") continue;
        // Only players FIDE names: a name alone is not an identity.
        if (!g.white?.fide || !g.black?.fide || g.white.fide === g.black.fide) continue;
        const day = Math.floor(Date.parse(`${g.date}T00:00:00Z`) / 86400000);
        if (!Number.isFinite(day)) continue;
        const text2 = `${g.broadcast ?? ""} ${g.event ?? ""}`.toLowerCase();
        out.push({
          day,
          round: Number.parseFloat(String(g.roundName ?? "0").replace(/[^0-9.]/g, "")) || 0,
          w: String(g.white.fide),
          b: String(g.black.fide),
          we: g.white.elo || undefined,
          be: g.black.elo || undefined,
          s,
          speed: g.speed,
          event: g.tour ?? g.event ?? "",
          online: /\bonline\b|chess\.com|titled tuesday|lichess titled/.test(text2),
        });
      }
    }
  out.sort((x, y) => x.day - y.day || x.round - y.round);
  writeFileSync(CACHE, JSON.stringify(out));
  return out;
}
