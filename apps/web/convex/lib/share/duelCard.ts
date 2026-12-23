import { type Competitor, type Discipline, formatPoints, type Tournament } from "@bearing/domain";
import { stored } from "../store/meetings";
import { faceOf } from "./face";
import { orgCard } from "./orgCard";
import { Reader } from "./reader";
import type { ShareCard, ShareFace } from "./types";
import { plain, roleName, said } from "./words";

/**
 * An event between two alone (a world championship match): the two face to face, with the
 * organiser's score where its table has one.
 */
export async function duelOf(
  r: Reader,
  t: Tournament,
  discipline: Discipline | undefined,
): Promise<{ sides: ShareFace[]; score?: [string, string]; line?: string; said: string } | null> {
  if (t.participantIds.length !== 2) return null;
  const both = await Promise.all(t.participantIds.map((id) => r.competitor(id)));
  if (!both[0] || !both[1]) return null;
  const sides = both.map((c) => ({ ...faceOf(c!), glow: [1, 0.8] as [number, number] }));
  const rows = both.map((c) => t.standings?.find((s) => s.competitorId === c!.id));
  const played = Math.max(...rows.map((s) => s?.played ?? 0));
  const [a, b] = sides as [ShareFace, ShareFace];
  if (!rows[0] || !rows[1] || !played) return { sides, said: `${a.name} vs ${b.name}` };
  const score: [string, string] = [formatPoints(rows[0].score), formatPoints(rows[1].score)];
  const unit = played === 1 ? (discipline?.unit.one ?? "game") : (discipline?.unit.many ?? "games");
  const line = `After ${played} ${unit}`;
  return {
    sides,
    score,
    line,
    said: `${a.name} ${score[0]}–${score[1]} ${b.name}, ${line.toLowerCase()}`,
  };
}

/** "T1 · Mid": the team a player is on now and their role, as far as the store knows. */
async function teamLine(
  r: Reader,
  c: Competitor & { kind: "player" },
): Promise<string | undefined> {
  const team = await r.teamNow(c.id);
  const name = team ? await r.competitor(team) : undefined;
  return said(name && plain(name), roleName(c.role)) || undefined;
}

/** `a~b`, or `org~a~b` for two clubs. */
export function compareIds(id: string): { a: string; b: string; org: boolean } | null {
  const parts = id.split("~");
  if (parts.length === 3 && parts[0] === "org") return { a: parts[1]!, b: parts[2]!, org: true };
  if (parts.length === 2) return { a: parts[0]!, b: parts[1]!, org: false };
  return null;
}

export async function compareCard(r: Reader, id: string): Promise<ShareCard | null> {
  const ids = compareIds(id);
  if (!ids || !ids.a || !ids.b || ids.a === ids.b) return null;
  if (ids.org) {
    const [x, y] = await Promise.all([orgCard(r, ids.a), orgCard(r, ids.b)]);
    if (!x?.hero || !y?.hero) return null;
    const sides = [x.hero, y.hero].map((h) => ({ ...h, glow: [1, 0.8] as [number, number] }));
    return {
      kind: "compare",
      title: `${x.hero.name} vs ${y.hero.name} · Compare`,
      description: `${x.hero.name} and ${y.hero.name} side by side: their teams, players and places in every game.`,
      alt: `${x.hero.name} and ${y.hero.name}, side by side`,
      eyebrow: "Compare · Clubs",
      sides,
    };
  }
  const [a, b] = await Promise.all([r.competitor(ids.a), r.competitor(ids.b)]);
  if (!a || !b) return null;
  const sides = await Promise.all(
    [a, b].map(async (c) => ({
      ...faceOf(c),
      glow: [1, 0.8] as [number, number],
      // A player of a team game is told by their team and role, a chess player by title and rating.
      ...(c.kind === "player" && !c.rating ? { line: await teamLine(r, c) } : {}),
    })),
  );
  const games = await Promise.all([r.discipline(a.discipline), r.discipline(b.discipline)]);
  const game = games[0]?.id === games[1]?.id ? games[0]?.name : undefined;
  // What is on record between them, as the page shows it (`meetings.between`).
  const met = await stored(r.ctx, a.id, b.id);
  const wins = met.filter((m) => m.winner === 0).length;
  const losses = met.filter((m) => m.winner === 1).length;
  const record = wins + losses > 0;
  const series = a.kind === "team" ? "series" : "games";
  const [x, y] = sides as [ShareFace, ShareFace];
  return {
    kind: "compare",
    title: `${x.name} vs ${y.name} · Compare`,
    description: `${x.name} and ${y.name} side by side${game ? ` in ${game}` : ""}${
      record ? `. Head to head: ${x.name} ${wins}–${losses} ${y.name}` : ""
    }.`,
    alt: `${x.name} and ${y.name}, side by side${record ? `: ${wins}–${losses} head to head` : ""}`,
    eyebrow: said("Compare", game),
    sides,
    score: record ? [String(wins), String(losses)] : undefined,
    scoreLine: record ? `Head to head, ${wins + losses} ${series}` : undefined,
  };
}
