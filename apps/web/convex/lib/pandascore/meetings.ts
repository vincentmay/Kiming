import type { Infer } from "convex/values";
import type { Meeting, past } from "../store/meetings";

/** What a list of a team's series says of each. */
export interface Listed {
  id: number;
  begin_at?: string | null;
  scheduled_at?: string | null;
  league?: { name?: string };
  serie?: { full_name?: string; name?: string | null };
  opponents?: { opponent?: { id?: number; name?: string; image_url?: string | null } }[];
  results?: { team_id?: number; score?: number }[];
  winner_id?: number | null;
}

const eventOf = (m: Listed) =>
  [m.league?.name, m.serie?.full_name ?? m.serie?.name].filter(Boolean).join(" ");

/** The series of a page that are between the two teams, in the order of `idA`, `idB`. */
export function meetingsOfPage(list: Listed[], idA: number, idB: number): Meeting[] {
  return list.flatMap((m) => {
    const ids = (m.opponents ?? []).map((o) => o.opponent?.id);
    if (!ids.includes(idA) || !ids.includes(idB)) return [];
    const at = m.begin_at ?? m.scheduled_at;
    if (!at) return [];
    return [
      {
        id: `ps-match-${m.id}`,
        at,
        event: eventOf(m),
        score: [idA, idB].map((id) => m.results?.find((r) => r.team_id === id)?.score ?? 0),
        winner: m.winner_id === idA ? 0 : m.winner_id === idB ? 1 : undefined,
      },
    ];
  });
}

/** One team's own last series, out of the first page of them. */
export function historyOfPage(list: Listed[], team: number): Infer<typeof past>[] {
  return list.slice(0, 100).flatMap((m) => {
    const other = m.opponents?.find((o) => o.opponent?.id !== team)?.opponent;
    const at = m.begin_at ?? m.scheduled_at;
    if (!other?.id || !at) return [];
    const own = m.results?.find((r) => r.team_id === team)?.score ?? 0;
    const theirs = m.results?.find((r) => r.team_id === other.id)?.score ?? 0;
    return [
      {
        id: `ps-match-${m.id}`,
        at,
        event: eventOf(m),
        opponentId: `ps-team-${other.id}`,
        opponent: other.name ?? "",
        image: other.image_url ?? undefined,
        score: [own, theirs],
        won: m.winner_id === team ? true : m.winner_id === other.id ? false : undefined,
      },
    ];
  });
}
