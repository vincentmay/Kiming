import { DAY } from "@bearing/domain/days";
import { duelOf } from "./duelCard";
import { markOf } from "./face";
import { Reader } from "./reader";
import type { ShareCard, ShareFact } from "./types";
import { countryName, hex, plain, said, span } from "./words";

export async function tournamentCard(r: Reader, id: string): Promise<ShareCard | null> {
  const t = await r.tournament(id);
  if (!t) return null;
  const discipline = await r.discipline(t.discipline);
  const state =
    r.now < Date.parse(t.start) ? "upcoming" : r.now > Date.parse(t.end) + DAY ? "final" : "live";
  const place = t.location
    ? [...new Set([t.location.city, countryName(t.location.country) ?? t.location.country])]
        .filter(Boolean)
        .join(", ")
    : "";
  const who = discipline?.competitor === "player" ? "players" : "teams";
  // The winner, once the event says who it is: the first place of its final order.
  const first = t.placements?.find((p) => p.rank === 1 && p.competitorIds.length === 1);
  const winner =
    state !== "upcoming" && first ? await r.competitor(first.competitorIds[0]!) : undefined;
  const prize = t.prize
    ? new Intl.NumberFormat("en", {
        style: "currency",
        currency: t.prize.currency,
        notation: "compact",
      }).format(t.prize.amount)
    : undefined;
  const facts: ShareFact[] = [
    winner ? { value: plain(winner), label: "Winner", image: markOf(winner) } : undefined,
    t.participantIds.length ? { value: String(t.participantIds.length), label: who } : undefined,
    prize ? { value: prize, label: "Prize money" } : undefined,
  ].filter((f): f is ShareFact => !!f);
  const duel = await duelOf(r, t, discipline);
  if (duel)
    return {
      kind: "tournament",
      title: `${t.name} · ${discipline?.name ?? ""}`,
      description: `${said(t.name, span(t.start, t.end), place, duel.said)}.`,
      alt: `${t.name}: ${duel.said}`,
      eyebrow: said(discipline?.name, t.name, place),
      state,
      when: state === "upcoming" ? span(t.start, t.end) : undefined,
      sides: duel.sides,
      score: duel.score,
      scoreLine: duel.line,
    };
  return {
    kind: "tournament",
    title: `${t.name} · ${discipline?.name ?? ""}`,
    description: `${said(
      t.name,
      span(t.start, t.end),
      place,
      winner ? `Won by ${plain(winner)}` : undefined,
      t.participantIds.length ? `${t.participantIds.length} ${who}` : undefined,
      prize ? `${prize} prize money` : undefined,
    )}.`,
    alt: `${t.name}, ${span(t.start, t.end)}${winner ? `, won by ${plain(winner)}` : ""}`,
    eyebrow: said(discipline?.name, span(t.start, t.end), place),
    state,
    when: state === "upcoming" ? span(t.start, t.end) : undefined,
    hero: {
      name: t.name,
      short: (discipline?.short ?? t.short).slice(0, 3).toUpperCase(),
      image: t.image,
      color: hex(t.colors?.primary),
    },
    name: t.name,
    facts,
  };
}
