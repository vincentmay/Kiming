import { API, dataOf } from "@bearing/domain/startgg";
import { pause } from "../wait";

/** What one run may ask of start.gg, a request at a time. */
export class Budget {
  spent = 0;
  last = 0;
  constructor(readonly limit = PER_RUN) {}
}

/** Between two requests: start.gg allows about eighty a minute. */
const BREATH = 800;

/** Requests one run may spend. */
export const PER_RUN = 150;

export function token(): string | undefined {
  return process.env.STARTGG_TOKEN || undefined;
}

/** start.gg has said: not now. */
export class Refused extends Error {}

/** A GraphQL answer's data; null where start.gg did not give it. */
export async function ask<T>(
  key: string,
  budget: Budget,
  query: string,
  variables: Record<string, unknown>,
): Promise<T | null> {
  if (budget.spent >= budget.limit) throw new Refused("This run's share of start.gg is spent.");
  const wait = budget.last + BREATH - Date.now();
  if (wait > 0) await pause(wait);
  budget.spent++;
  const response = await fetch(API, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  }).catch(() => null);
  budget.last = Date.now();
  if (response?.status === 429) throw new Refused("start.gg asked Kiming to wait (429).");
  if (!response?.ok) return null;
  return dataOf<T>(await response.json().catch(() => null));
}
