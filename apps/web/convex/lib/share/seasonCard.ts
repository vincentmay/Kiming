import { DAY } from "@bearing/domain/days";
import { type Season, seasonById, SEASONS } from "@bearing/domain/seasons";
import { Reader } from "./reader";
import type { ShareCard, ShareFact } from "./types";
import { day, month, said, span } from "./words";

/** Where a season stands at `now`: its step under way, else the next one, else over. */
function seasonNow(season: Season, now: number) {
  const steps = season.steps.filter((s) => !s.hidden);
  const at = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  const current = steps.find((s) => at(s.start) <= now && now < at(s.end) + DAY);
  const next = steps.find((s) => at(s.start) > now);
  return { steps, current, next };
}

export async function seasonCard(r: Reader, id: string): Promise<ShareCard | null> {
  const season = seasonById(id, SEASONS);
  if (!season) return null;
  const { steps, current, next } = seasonNow(season, r.now);
  if (!steps.length) return null;
  const d = season.game === "multi" ? undefined : await r.discipline(season.game);
  const first = steps[0]!;
  const last = steps.at(-1)!;
  const when = (s: (typeof steps)[number]) => (s.roughly ? month(s.start) : day(s.start));
  const abroad = steps.filter((s) => s.international).length;
  const facts: ShareFact[] = [
    current ? { value: current.name, label: "Now" } : undefined,
    next ? { value: next.name, label: `Next · ${when(next)}` } : undefined,
    !current && !next ? { value: "Over", label: `Since ${day(last.end)}` } : undefined,
    { value: String(steps.length), label: steps.length === 1 ? "Step" : "Steps" },
    abroad
      ? {
          value: String(abroad),
          label: abroad === 1 ? "International event" : "International events",
        }
      : undefined,
  ].filter((f): f is ShareFact => !!f);
  const days =
    first.roughly || last.roughly
      ? `${month(first.start)} – ${month(last.end)}`
      : span(first.start, last.end);
  return {
    kind: "season",
    title: `${season.name} · Season`,
    description: `${said(
      season.name,
      days,
      current ? `Now: ${current.name}` : undefined,
      next ? `Next: ${next.name}, ${when(next)}` : undefined,
      !current && !next ? "Over" : undefined,
    )}.`,
    alt: `${season.name}${current ? `, now ${current.name}` : next ? `, next ${next.name}` : ", over"}`,
    // The region where the name does not say it already ("LCK 2026" is the LCK's).
    eyebrow: said(
      d?.name ?? "Season",
      season.region && !season.name.includes(season.region) ? season.region : undefined,
      days,
    ),
    hero: { name: season.name, short: season.short.slice(0, 3).toUpperCase() },
    name: season.name,
    facts: facts.slice(0, 3),
  };
}
