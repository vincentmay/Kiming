import { pause } from "../wait";

const BASE = "https://api.pandascore.co";

export function token(): string | undefined {
  return process.env.PANDASCORE_TOKEN || undefined;
}

/** PandaScore has said: not now. */
export class Refused extends Error {
  constructor() {
    super("PandaScore's hourly allowance is used up (429).");
  }
}

/** The run has spent what it may. */
export class Spent extends Error {
  constructor() {
    super("This run's share of PandaScore's hourly allowance is spent.");
  }
}

/**
 * What one run may ask of PandaScore, counted request by request: at most `limit`, `pace`
 * milliseconds apart, and none once PandaScore says that `reserve` or fewer are left in the
 * hour for everything else.
 */
export class Allowance {
  spent = 0;
  /** What PandaScore said was left of the hour, on its last answer. */
  remaining: number | undefined;
  constructor(
    readonly limit = Number.POSITIVE_INFINITY,
    readonly pace = 0,
    readonly reserve = 0,
  ) {}
  get left(): number {
    return this.limit - this.spent;
  }
  async take(): Promise<void> {
    if (this.spent >= this.limit) throw new Spent();
    if (this.remaining !== undefined && this.remaining <= this.reserve) throw new Spent();
    if (this.pace && this.spent) await pause(this.pace);
    this.spent++;
  }
  /** Notes what an answer says is left of the hour. */
  heard(response: Response): void {
    const left = response.headers.get("X-Rate-Limit-Remaining");
    if (left !== null && Number.isFinite(Number(left))) this.remaining = Number(left);
  }
}

/** One request as it is answered, whatever the answer; for a job that keeps no allowance. */
export const send = (path: string, key: string): Promise<Response> =>
  fetch(`${BASE}${path}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
  });

/** One request counted against the allowance; a refusal for too many of them throws. */
export async function ask(path: string, key: string, allowance?: Allowance): Promise<Response> {
  await allowance?.take();
  const response = await send(path, key);
  allowance?.heard(response);
  if (response.status === 429) throw new Refused();
  return response;
}

/** One answer read as JSON; null where PandaScore did not give it. */
export async function get<T>(path: string, key: string, allowance?: Allowance): Promise<T | null> {
  const response = await ask(path, key, allowance);
  if (!response.ok) return null;
  return (await response.json()) as T;
}
