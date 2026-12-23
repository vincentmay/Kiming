import { MINUTE } from "@bearing/domain/days";
import type { Doc } from "../../_generated/dataModel";
import { Reader } from "./reader";
import type { Kind } from "./switches";

export type MatchRow = Doc<"matches">;

// ---------------------------------------------------------------------------------------------
// The words

type Event = Doc<"tournaments">["doc"];

/** A game of chess between two players: its round is announced as one, and white is named first. */
export function isBoard(row: MatchRow, event: Event | null): boolean {
  return event?.discipline === "chess" && row.doc.sides.length === 2 && row.doc.games.length <= 1;
}

function roundName(row: MatchRow, event: Event | null): string | undefined {
  const stage = event?.stages.find((s) => s.id === row.doc.stageId);
  return stage?.rounds.find((r) => r.id === row.doc.roundId)?.name;
}

/** Points as chess writes them: ½ for a half. */
function points(n: number): string {
  const whole = Math.floor(n);
  return n === whole ? String(n) : whole ? `${whole}½` : "½";
}

/** Series score per side: games won, or points where a game gives them, ½ each for a draw. */
function scoreOf(row: MatchRow): number[] {
  const score = row.doc.sides.map(() => 0);
  for (const g of row.doc.games) {
    if (g.status !== "finished" || g.winner === undefined) continue;
    if (g.points) for (let i = 0; i < score.length; i++) score[i]! += g.points[i] ?? 0;
    else if (g.winner === "draw") for (let i = 0; i < score.length; i++) score[i]! += 0.5;
    else score[g.winner]! += 1;
  }
  return score;
}

export interface Item {
  row: MatchRow;
  players: Set<string>;
}

/** The line under the title, for one account: one match, or several of one round at once. */
export async function bodyOf(
  reader: Reader,
  kind: Kind,
  items: Item[],
  now: number,
): Promise<string> {
  const first = items[0]!.row;
  const event = await reader.tournament(first.doc.tournamentId);
  const name = async (row: MatchRow, i: number) => {
    const side = row.doc.sides[i];
    const c = side?.competitorId ? await reader.competitor(side.competitorId) : null;
    return c ? (c.kind === "team" ? c.name : c.handle) : (side?.placeholder ?? "To be decided");
  };
  const minutes = Math.max(1, Math.ceil((first.at - now) / MINUTE));
  const round = roundName(first, event);

  if (isBoard(first, event)) {
    const one = async (row: MatchRow) => {
      const white = row.doc.games[0]?.firstSide ?? 0;
      const w = await name(row, white);
      const b = await name(row, 1 - white);
      const r = roundName(row, event) ?? "The round";
      if (kind === "soon") return `${r} starts in ${minutes} min: ${w} has white against ${b}`;
      if (kind === "live") return `${r} is live: ${w} has white against ${b}`;
      const won = row.doc.games[0]?.winner;
      const said = won === "draw" ? "½–½" : won === white ? "1–0" : won === undefined ? "" : "0–1";
      return said ? `${r} is over: ${w} ${said} ${b}` : `${r} is over: ${w} against ${b}`;
    };
    // The boards of players the account follows say more than the rest of the round.
    const theirs = items.filter((i) => i.players.size);
    if (theirs.length === 1) return one(theirs[0]!.row);
    if (items.length === 1) return one(first);
    const r = round ?? "The round";
    const count = theirs.length ? `${theirs.length} players you follow` : `${items.length} games`;
    if (kind === "soon") return `${r} starts in ${minutes} min · ${count}`;
    if (kind === "live") return `${r} is live · ${count}`;
    return `${r} · ${theirs.length || items.length} games are over`;
  }

  const one = async (row: MatchRow) => {
    if (row.doc.sides.length !== 2) {
      const what = roundName(row, event) ?? "A match";
      return kind === "soon"
        ? `${what} starts in ${minutes} min`
        : kind === "live"
          ? `${what} is live`
          : `${what} is over`;
    }
    const pair = `${await name(row, 0)} vs ${await name(row, 1)}`;
    if (kind === "soon") return `${pair} starts in ${minutes} min`;
    if (kind === "live") return `${pair} is live`;
    const [a = 0, b = 0] = scoreOf(row);
    return `${pair} ended ${points(a)}–${points(b)}`;
  };
  const head = await one(first);
  if (items.length === 1) return head;
  const more = items.length - 1;
  if (kind === "result") return `${head} · ${more} more ${more === 1 ? "result" : "results"}`;
  // "A vs B starts in 15 min" becomes "A vs B and 2 more start in 15 min".
  return head
    .replace(/ starts in /, ` and ${more} more start in `)
    .replace(/ is live$/, ` and ${more} more are live`);
}
