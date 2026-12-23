import type { Meeting } from "../store/meetings";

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
        event: [m.league?.name, m.serie?.full_name ?? m.serie?.name].filter(Boolean).join(" "),
        score: [idA, idB].map((id) => m.results?.find((r) => r.team_id === id)?.score ?? 0),
        winner: m.winner_id === idA ? 0 : m.winner_id === idB ? 1 : undefined,
      },
    ];
  });
}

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
