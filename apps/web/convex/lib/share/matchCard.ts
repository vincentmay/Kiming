import { formatPoints, seriesScore, winnerOf } from "@bearing/domain";
import { faceOf } from "./face";
import { Reader } from "./reader";
import type { ShareCard, ShareFace } from "./types";
import { said, utc } from "./words";

export async function matchCard(r: Reader, id: string): Promise<ShareCard | null> {
  const match = await r.match(id);
  if (!match) return null;
  const event = await r.tournament(match.tournamentId);
  if (!event) return null;
  const discipline = await r.discipline(event.discipline);
  const stage = event.stages.find((s) => s.id === match.stageId);
  const round = stage?.rounds.find((x) => x.id === match.roundId);
  const sides: ShareFace[] = [];
  for (const side of match.sides.slice(0, 2)) {
    const c = side.competitorId ? await r.competitor(side.competitorId) : undefined;
    sides.push(
      c ? faceOf(c) : { name: side.placeholder ?? "To be decided", short: "?", color: undefined },
    );
  }
  if (sides.length < 2) return null;
  const chess = event.discipline === "chess";
  if (chess) {
    // At the board the colours are the pieces' in the game being played, or the next one.
    const game =
      match.games.find((g) => g.status === "live") ??
      match.games.find((g) => g.status === "scheduled") ??
      match.games[0];
    const white = game?.firstSide;
    if (white === 0 || white === 1)
      sides.forEach((s, i) => {
        s.color = i === white ? "#ffffff" : "#000000";
        s.ink = i === white ? "#000000" : "#ffffff";
      });
  }
  const state =
    match.status === "live" ? "live" : match.status === "finished" ? "final" : "upcoming";
  // A match of several games between two of them: under way, though nothing is being played.
  const next = match.games.findIndex((g) => g.status === "scheduled");
  const between = state === "upcoming" && match.games.some((g) => g.status === "finished");
  const won = winnerOf(match);
  if (typeof won === "number") sides.forEach((s, i) => (s.lost = i !== won));
  // The winner's colour fills the sky; before the start both wait; while it is on both glow.
  sides.forEach((s, i) => {
    s.glow =
      typeof won === "number"
        ? i === won
          ? [1.15, 1]
          : [0.6, 0.16]
        : state === "live" || between
          ? [1, 0.8]
          : [0.8, 0.5];
  });
  const series = seriesScore(match);
  const single = match.bestOf === 1;
  const lone = single ? match.games[0] : undefined;
  // One map or game: its own score where it has one (13–9); else the series.
  const figures =
    lone?.scores && lone.scores.length >= 2 && !chess ? lone.scores : series.slice(0, 2);
  const live = match.games.findIndex((g) => g.status === "live");
  const unit = discipline?.unit.one ?? "game";
  const Unit = `${unit[0]!.toUpperCase()}${unit.slice(1)}`;
  const score: [string, string] | undefined =
    state === "upcoming" && !between
      ? undefined
      : [formatPoints(figures[0] ?? 0), formatPoints(figures[1] ?? 0)];
  // What is still to come has its time in the badge over the card; the middle says how long,
  // or, between two games, which one is next.
  const scoreLine = between
    ? `${Unit} ${next + 1} next`
    : state === "upcoming"
      ? match.bestOf > 1
        ? `Best of ${match.bestOf}`
        : undefined
      : state === "live" && live >= 0
        ? `${Unit} ${live + 1}` +
          (chess && match.games[live]?.chess ? ` · move ${match.games[live]!.chess!.move}` : "")
        : match.bestOf > 1
          ? `Best of ${match.bestOf}`
          : undefined;
  // The stage, and the round where it says more than "Round".
  const where = [
    stage?.name,
    round?.name && round.name !== stage?.name && !/^round$/i.test(round.name.trim())
      ? round.name
      : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  const [a, b] = sides as [ShareFace, ShareFace];
  const result = between
    ? `${a.name} ${score![0]}–${score![1]} ${b.name}; ${unit} ${next + 1} on ${utc(match.scheduledAt)}`
    : state === "upcoming"
      ? `${utc(match.scheduledAt)}${match.bestOf > 1 ? ` · Best of ${match.bestOf}` : ""}`
      : `${state === "live" ? "Live" : "Final"}: ${a.name} ${score![0]}–${score![1]} ${b.name}`;
  return {
    kind: "match",
    title: `${a.name} vs ${b.name} · ${event.name}`,
    description: `${result}. ${said(discipline?.name, event.name, where)}.`,
    alt: score
      ? `${a.name} ${score[0]}–${score[1]} ${b.name}, ${state === "live" ? "live" : state === "final" ? "final" : "so far"}, ${event.name}`
      : `${a.name} vs ${b.name}, ${utc(match.scheduledAt)}, ${event.name}`,
    eyebrow: said(discipline?.short ?? discipline?.name, event.name, where),
    state,
    when: utc(match.scheduledAt),
    sides,
    score,
    scoreLine,
    bestOf: match.bestOf,
  };
}
