import { HISTORY_HOST } from "@bearing/domain/chess-history";

/**
 * Kiming's own files on R2: the chess archive and the years of its ratings. Every file but a
 * manifest is named by its content and never changes, so each is asked for once and kept for the
 * visit (`FOREVER`).
 */

/** Another server of the same files, where one is named: a build of them being tried out. */
export const SERVED: string | undefined = import.meta.env.VITE_HISTORY_URL;

/** A file the bucket does not have (404): a source or an index not up yet. */
export class Missing extends Error {}

export async function file<T>(key: string): Promise<T> {
  const response = await fetch(`${SERVED || HISTORY_HOST}/${key}`, {
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 404) throw new Missing(key);
  if (!response.ok) throw new Error(`${key}: ${response.status}`);
  return (await response.json()) as T;
}

export const FOREVER = { staleTime: Infinity, gcTime: 30 * 60_000, retry: 2 } as const;
