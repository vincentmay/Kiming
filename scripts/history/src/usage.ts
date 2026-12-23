/**
 * What the Cloudflare account has used of R2, from its GraphQL analytics (datasets
 * `r2OperationsAdaptiveGroups` and `r2StorageAdaptiveGroups`,
 * https://developers.cloudflare.com/r2/platform/metrics-analytics/): the figures of the
 * dashboard, for all buckets and all writers. Asked with Wrangler's sign-in, as `wrangler r2
 * bucket info` does; the token is never written or shown.
 */
import type { Period, Usage } from "./budget.ts";
import { wrangler } from "./upload.ts";
import { DAY, HOUR, isoDay } from "@bearing/domain/days";

const API = "https://api.cloudflare.com/client/v4";

/**
 * Operations that are no writes: class B (reads) and the free ones
 * (https://developers.cloudflare.com/r2/pricing/). One not known here counts as a write.
 */
const NO_WRITE = /^(?:Get|Head|Delete|AbortMultipartUpload$|(?:Report)?UsageSummary$)/;

const QUERY = `query ($account: String!, $start: Time!, $from: Date!, $lately: Time!) {
  viewer { accounts(filter: { accountTag: $account }) {
    operations: r2OperationsAdaptiveGroups(limit: 1000, filter: { datetime_geq: $start }) {
      dimensions { actionType } sum { requests }
    }
    days: r2StorageAdaptiveGroups(limit: 5000, filter: { date_geq: $from }) {
      dimensions { date bucketName } max { payloadSize metadataSize }
    }
    latest: r2StorageAdaptiveGroups(limit: 5000, filter: { datetime_geq: $lately }, orderBy: [datetime_DESC]) {
      dimensions { datetime bucketName } max { payloadSize metadataSize }
    }
  } }
}`;

/** A bucket not measured for so long while others were is gone: they are, every half hour. */
const GONE = 3 * HOUR;

interface Size {
  max: { payloadSize: number; metadataSize: number };
}
export interface Answer {
  operations: { dimensions: { actionType: string }; sum: { requests: number } }[];
  days: (Size & { dimensions: { date: string; bucketName: string } })[];
  latest: (Size & { dimensions: { datetime: string; bucketName: string } })[];
}

/** Cloudflare's answer as the budget reads it. */
export function readUsage(answer: Answer): Usage {
  const size = (row: Size) => row.max.payloadSize + row.max.metadataSize;
  const peaks: Usage["peaks"] = {};
  for (const row of answer.days)
    peaks[row.dimensions.date] = (peaks[row.dimensions.date] ?? 0) + size(row);
  const buckets = new Map<string, Usage["buckets"][number]>();
  // Newest first: a bucket's first row is its latest.
  const newest = Date.parse(answer.latest[0]?.dimensions.datetime ?? "");
  for (const row of answer.latest) {
    const name = row.dimensions.bucketName;
    const at = Date.parse(row.dimensions.datetime);
    if (!buckets.has(name) && at > newest - GONE) buckets.set(name, { name, bytes: size(row), at });
  }
  if (!buckets.size) throw new Error("Cloudflare gives no sizes for R2's buckets: nothing sent.");
  return {
    writes: answer.operations
      .filter((row) => !NO_WRITE.test(row.dimensions.actionType))
      .reduce((n, row) => n + row.sum.requests, 0),
    peaks,
    buckets: [...buckets.values()],
  };
}

export async function accountUsage(period: Period, cwd: string): Promise<Usage> {
  const { token } = JSON.parse(wrangler(["auth", "token", "--json"], cwd)) as { token?: string };
  if (!token) throw new Error("Wrangler gives no token: sign in with `wrangler login`.");
  const ask = async <T>(route: string, body?: unknown): Promise<T> => {
    const res = await fetch(`${API}${route}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30_000),
    });
    const answer = (await res.json().catch(() => ({}))) as T & { errors?: unknown[] | null };
    if (!res.ok || answer.errors?.length)
      throw new Error(
        `Cloudflare did not say what R2 has used (HTTP ${res.status} ${JSON.stringify(answer.errors ?? "")}): nothing sent.`,
      );
    return answer;
  };
  let account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!account) {
    const { result } = await ask<{ result: { id: string }[] }>("/accounts");
    if (result.length !== 1)
      throw new Error(`${result.length} Cloudflare accounts: name one in CLOUDFLARE_ACCOUNT_ID.`);
    account = result[0]!.id;
  }
  const { data } = await ask<{ data?: { viewer: { accounts: Answer[] } } }>("/graphql", {
    query: QUERY,
    variables: {
      account,
      start: new Date(period.start).toISOString(),
      from: isoDay(period.start),
      lately: new Date(Date.now() - DAY).toISOString(),
    },
  });
  const answer = data?.viewer.accounts[0];
  if (!answer) throw new Error("Cloudflare gives no figures for the account: nothing sent.");
  return readUsage(answer);
}
