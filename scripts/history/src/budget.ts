/**
 * The importer's share of R2's free plan. Cloudflare counts both allowances over all the
 * account's buckets and by its billing period, which starts on a day of its own and not on the
 * first: a million writes (class A operations), and 10 GB of storage as the average of each day's
 * peak. What the account has used comes from Cloudflare (`usage.ts`); what this machine has sent
 * since Cloudflare last looked comes from its own log (`state/r2-log.ndjson`).
 *
 * The day the period starts is a setting (`state/r2.json`, `{ "billingDay": <1 to 31> }`): Cloudflare
 * tells it only to a sign-in that may read billing, and Wrangler's need not.
 */
import fs from "node:fs";
import path from "node:path";

/** Writes a period, the whole account's: the rest of the million is for others and for mistakes. */
export const WRITES = 900_000;
/**
 * GB of storage, as the period's average and as what is left in the buckets afterwards. The rest
 * of the 10 covers what others add meanwhile, and a period of 31 days counted as a month of 30.
 */
export const STORAGE_GB = 9.5;
/** How long Cloudflare may take to count a write (seen: under five minutes). */
const LAG = 15 * 60_000;
/** How long a run may take: started late, its peak falls on two days. */
const RUN = 6 * 3_600_000;
const DAY = 86_400_000;
const GB = 1e9;

const iso = (at: number) => new Date(at).toISOString().slice(0, 10);
const gb = (bytes: number) => `${(bytes / GB).toFixed(2)} GB`;

/** From the first day of a billing period to the first of the next, both at midnight UTC. */
export interface Period {
  start: number;
  end: number;
}

export function periodOf(billingDay: number, now: number): Period {
  const d = new Date(now);
  // A period that starts on the 31st starts on the last day of a shorter month.
  const first = (month: number) => {
    const last = new Date(Date.UTC(d.getUTCFullYear(), month + 1, 0)).getUTCDate();
    return Date.UTC(d.getUTCFullYear(), month, Math.min(billingDay, last));
  };
  const month = d.getUTCMonth();
  return now >= first(month)
    ? { start: first(month), end: first(month + 1) }
    : { start: first(month - 1), end: first(month) };
}

/** What the account has used of its period, by Cloudflare's count. */
export interface Usage {
  /** Writes since the period began: every bucket, every writer. */
  writes: number;
  /** The buckets' peaks added up, in bytes, for each day of the period ("2026-12-21"). */
  peaks: Record<string, number>;
  /** Each bucket's size, in bytes, when Cloudflare last measured it (every half hour). */
  buckets: { name: string; bytes: number; at: number }[];
}

/** An upload the storage has no room for: the only refusal another build's upload may outlive. */
export class NoRoom extends Error {}

/** What a batch did, a line each: writes tried, and bytes put (or taken away, less than nought). */
interface Entry {
  at: number;
  what: string;
  writes: number;
  bytes: number;
}

export class Budget {
  readonly period: Period;
  /** What the account holds now, in bytes. */
  held: number;
  /** The most it held on each day, by Cloudflare's figures and what this machine has done since. */
  private peaks: Record<string, number>;
  private used: number;
  private max: number;
  private usage: Usage;
  private file: string;
  private clock: () => number;

  constructor(o: {
    state: string;
    billingDay: number;
    usage: Usage;
    /** The bucket the importer writes to. */
    bucket: string;
    /** Fewer writes than the period has left, for one run. */
    maxWrites?: number;
    clock?: () => number;
  }) {
    this.clock = o.clock ?? Date.now;
    this.period = periodOf(o.billingDay, this.clock());
    this.usage = o.usage;
    this.file = path.join(o.state, "r2-log.ndjson");
    const log = fs.existsSync(this.file)
      ? fs
          .readFileSync(this.file, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line) as Entry)
      : [];
    // Cloudflare's count has everyone's writes, but maybe not our newest; the log has all of ours.
    const own = (from: number) => log.filter((e) => e.at >= from).reduce((n, e) => n + e.writes, 0);
    this.used = Math.max(
      own(this.period.start),
      o.usage.writes + own(Math.max(this.period.start, this.clock() - LAG)),
    );
    this.max = Math.min(WRITES, this.used + (o.maxWrites ?? WRITES));
    this.held = o.usage.buckets.reduce((n, b) => n + b.bytes, 0);
    this.peaks = { ...o.usage.peaks };
    const seen = o.usage.buckets.find((b) => b.name === o.bucket)?.at ?? 0;
    for (const e of log) if (e.at > seen) this.hold(e.bytes, e.at);
  }

  get writesUsed(): number {
    return this.used;
  }
  get writesLeft(): number {
    return Math.max(0, this.max - this.used);
  }

  /** When so many writes more can be made: a run may stop at its own `--max-writes` first. */
  when(writes: number): string {
    return this.used + writes <= WRITES
      ? "whenever it suits"
      : `after ${iso(this.period.end)}, in the next billing period`;
  }

  private hold(bytes: number, at: number): void {
    this.held += bytes;
    this.peaks[iso(at)] = Math.max(this.peaks[iso(at)] ?? 0, this.held);
  }

  /** Note what is about to be sent, or has been taken away: at once, so a stopped run has it. */
  count(what: string, writes: number, bytes: number): void {
    const entry: Entry = { at: this.clock(), what, writes, bytes };
    this.used += writes;
    this.hold(bytes, entry.at);
    fs.appendFileSync(this.file, JSON.stringify(entry) + "\n");
  }

  /**
   * The period's storage, in bytes, as Cloudflare bills it (the average of the days' peaks), if
   * `add` goes up now and `freed` goes once that is up: today, and tomorrow for a run started
   * late, hold both.
   */
  average(add = 0, freed = 0): number {
    const now = this.clock();
    let sum = 0;
    let days = 0;
    for (let day = this.period.start; day < this.period.end; day += DAY, days++) {
      if (day + DAY <= now) sum += this.peaks[iso(day)] ?? this.held;
      else if (day <= now) sum += Math.max(this.peaks[iso(day)] ?? 0, this.held + add);
      else sum += this.held + add - (day < now + RUN ? 0 : freed);
    }
    return sum / days;
  }

  /**
   * Refuse an upload the storage has no room for, before its first file. One already begun may
   * always be finished where that leaves less than stopping half way would.
   */
  check(what: string, add: number, freed: number, begun = false): void {
    const after = this.held + add - freed;
    const average = this.average(add, freed);
    if (after <= STORAGE_GB * GB && average <= STORAGE_GB * GB) return;
    if (begun && after < this.held && average <= this.average()) return;
    throw new NoRoom(
      `Not started (${what}): no room on R2. The account holds ${gb(this.held)}; this upload adds ${gb(add)}` +
        `${freed ? ` and lets ${gb(freed)} go once it is up` : ""}. That leaves ${gb(after)}, and ${gb(average)}` +
        ` on average for the billing period to ${iso(this.period.end)}. The importer stops at ${STORAGE_GB} of the free 10 GB.`,
    );
  }

  /** Where the account stands, for people. */
  report(): string {
    const biggest = [...this.usage.buckets].sort((a, b) => b.bytes - a.bytes);
    return [
      `Billing period ${iso(this.period.start)} to ${iso(this.period.end)}.`,
      `Writes: ${this.used.toLocaleString("en")} of ${WRITES.toLocaleString("en")}; ${this.writesLeft.toLocaleString("en")} left for this run.`,
      `Storage: ${gb(this.held)} now (${biggest.map((b) => `${b.name} ${gb(b.bytes)}`).join(", ")});` +
        ` ${gb(this.average())} on average for the period if nothing changes, of ${STORAGE_GB} GB.`,
    ].join("\n");
  }
}

/** The day of the month the billing period starts on, as the owner has written it down. */
export function readBillingDay(state: string): number {
  const file = path.join(state, "r2.json");
  const day = fs.existsSync(file)
    ? (JSON.parse(fs.readFileSync(file, "utf8")) as { billingDay?: unknown }).billingDay
    : undefined;
  if (typeof day !== "number" || !Number.isInteger(day) || day < 1 || day > 31)
    throw new Error(
      `Write the day R2's billing period starts on into ${file}, as { "billingDay": <1 to 31> }: ` +
        "Cloudflare's dashboard has it under Billing, Subscriptions.",
    );
  return day;
}

/**
 * The budget of this run. On the day the period turns over nothing is sent: the hour is not
 * known, and a write could count in either period.
 */
export async function openBudget(o: {
  state: string;
  bucket: string;
  maxWrites?: number;
  usage: (period: Period) => Promise<Usage>;
  clock?: () => number;
}): Promise<Budget> {
  const billingDay = readBillingDay(o.state);
  const now = (o.clock ?? Date.now)();
  const period = periodOf(billingDay, now);
  if (iso(now) === iso(period.start))
    throw new Error("R2's billing period turns over today: run it tomorrow (UTC).");
  return new Budget({ ...o, billingDay, usage: await o.usage(period) });
}
