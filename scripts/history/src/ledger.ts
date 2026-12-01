/**
 * The writes to R2 this machine has made, by calendar month (UTC) and by what they were for:
 * R2's free plan allows a million writes (class A operations) a month, and the importer keeps
 * under `MONTHLY` of them so that the app's own writes and a mistake still fit.
 */
import fs from "node:fs";
import path from "node:path";

export const MONTHLY = 900_000;

export type Ledger = Record<string, Record<string, number>>;

export const monthNow = (now = new Date()) => now.toISOString().slice(0, 7);

export function readLedger(state: string): Ledger {
  const file = path.join(state, "r2-writes.json");
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as Ledger) : {};
}

/** Writes made this month, in all. */
export function usedThisMonth(state: string, month = monthNow()): number {
  return Object.values(readLedger(state)[month] ?? {}).reduce((a, b) => a + b, 0);
}

/** Add writes made for a purpose ("lichess", "lumbra", "archive"). */
export function addWrites(state: string, what: string, writes: number, month = monthNow()): void {
  if (!writes) return;
  const ledger = readLedger(state);
  const m = (ledger[month] ??= {});
  m[what] = (m[what] ?? 0) + writes;
  fs.mkdirSync(state, { recursive: true });
  fs.writeFileSync(path.join(state, "r2-writes.json"), JSON.stringify(ledger, null, 1) + "\n");
}
