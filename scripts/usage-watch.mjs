// How Kiming stands against the free plans it runs on, once a day (.github/workflows/usage.yml):
// Convex's monthly allowances and Cloudflare's daily one for Workers and Pages Functions. It
// fails, and GitHub sends its mail about a failed run, when a month at this pace would go past
// one of Convex's, or when a day came near Cloudflare's. Nothing is changed anywhere.
//
//   CONVEX_URL=https://<deployment>.convex.cloud CONVEX_USAGE_KEY=… \
//   CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… node scripts/usage-watch.mjs
//
// The key is a production deploy key of the Convex project; the token needs Account Analytics
// Read only. A key or token that is missing is a failure too: for its first days this job had none,
// passed every morning, and said nothing while a crawler spent both plans (8 to 12 December 2026).

import { appendFileSync } from "node:fs";

/** Convex's free plan, a month (https://docs.convex.dev/production/state/limits). */
const CONVEX = [
  ["functionCalls", "Function calls", 1_000_000, ""],
  ["databaseIoGb", "Database I/O", 1, " GB"],
  ["actionComputeConvexGbHours", "Action compute", 20, " GB-h"],
  ["dataEgressGb", "Data egress", 1, " GB"],
  ["searchQueryGb", "Search queries", 3000, " GB"],
];
/** Requests a day to Workers and Pages Functions, the whole account's, on Cloudflare's free plan. */
const CLOUDFLARE_DAY = 100_000;
/** A day past this share of it is reported as a failure, while there is still room. */
const CLOUDFLARE_WARN = 0.7;

const env = process.env;
const lines = [];
let failed = false;
const say = (line = "") => lines.push(line);
const num = (n, unit = "") =>
  `${n >= 100 ? Math.round(n).toLocaleString("en") : n.toFixed(2)}${unit}`;

async function convex() {
  say("## Convex");
  if (!env.CONVEX_URL || !env.CONVEX_USAGE_KEY) {
    say("Not checked: `CONVEX_URL` or `CONVEX_USAGE_KEY` is not set.");
    failed = true;
    return;
  }
  const response = await fetch(`${env.CONVEX_URL.replace(/\/+$/, "")}/api/v1/get_current_usage`, {
    headers: { Authorization: `Convex ${env.CONVEX_USAGE_KEY}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    say(`Could not read the usage: HTTP ${response.status}.`);
    failed = true;
    return;
  }
  const metrics = (await response.json().catch(() => null))?.metrics ?? {};
  const now = new Date();
  const days = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  // The month so far, in days, never less than one: the first morning says little.
  const elapsed = Math.max(
    1,
    (now - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)) / 86_400_000,
  );
  say(`Day ${elapsed.toFixed(1)} of ${days}. A month at this pace, against the free plan:`);
  say();
  say("| | Today so far (UTC) | Month so far | Month at this pace | Free plan | |");
  say("|---|---:|---:|---:|---:|---|");
  for (const [key, name, limit, unit] of CONVEX) {
    const used = metrics[key]?.usage?.current_month;
    const today = metrics[key]?.usage?.current_day ?? 0;
    // A figure missing is a failure: a report without it would pass for one that is fine.
    if (typeof used !== "number") {
      say(`| ${name} | | | | ${num(limit, unit)} | not read |`);
      failed = true;
      continue;
    }
    const month = (used / elapsed) * days;
    const over = month > limit;
    if (over) failed = true;
    say(
      `| ${name} | ${num(today, unit)} | ${num(used, unit)} | ${num(month, unit)} | ${num(limit, unit)} | ${over ? "over" : "ok"} |`,
    );
  }
}

async function cloudflare() {
  say("## Cloudflare Workers and Pages Functions");
  if (!env.CLOUDFLARE_ACCOUNT_ID || !env.CLOUDFLARE_API_TOKEN) {
    say("Not checked: `CLOUDFLARE_ACCOUNT_ID` or `CLOUDFLARE_API_TOKEN` is not set.");
    failed = true;
    return;
  }
  const today = new Date(new Date().toISOString().slice(0, 10));
  const yesterday = new Date(today - 86_400_000);
  const day = (from, to) => `
    pages_${from.getTime()}: pagesFunctionsInvocationsAdaptiveGroups(limit: 1, filter: { datetime_geq: "${from.toISOString()}", datetime_lt: "${to.toISOString()}" }) { sum { requests } }
    workers_${from.getTime()}: workersInvocationsAdaptive(limit: 1000, filter: { datetime_geq: "${from.toISOString()}", datetime_lt: "${to.toISOString()}" }) { sum { requests } }`;
  const response = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: `query($a: String!) { viewer { accounts(filter: { accountTag: $a }) { ${day(yesterday, today)} ${day(today, new Date())} } } }`,
      variables: { a: env.CLOUDFLARE_ACCOUNT_ID },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await response.json().catch(() => null);
  const account = body?.data?.viewer?.accounts?.[0];
  if (!response.ok || !account) {
    say(
      `Could not read the requests: HTTP ${response.status} ${JSON.stringify(body?.errors ?? "")}`,
    );
    failed = true;
    return;
  }
  const total = (from) =>
    [...(account[`pages_${from.getTime()}`] ?? []), ...(account[`workers_${from.getTime()}`] ?? [])]
      .map((g) => g.sum.requests)
      .reduce((a, b) => a + b, 0);
  const before = total(yesterday);
  const sofar = total(today);
  const near = before > CLOUDFLARE_DAY * CLOUDFLARE_WARN;
  if (near) failed = true;
  say(`| | Requests | Free plan, a day | |`);
  say("|---|---:|---:|---|");
  say(
    `| Yesterday (UTC) | ${num(before)} | ${num(CLOUDFLARE_DAY)} | ${near ? "near or over" : "ok"} |`,
  );
  say(`| Today so far | ${num(sofar)} | ${num(CLOUDFLARE_DAY)} | |`);
}

await convex().catch((error) => {
  say(`Failed: ${error.message}`);
  failed = true;
});
say();
await cloudflare().catch((error) => {
  say(`Failed: ${error.message}`);
  failed = true;
});

const report = lines.join("\n");
console.log(report);
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${report}\n`);
if (failed) {
  console.error("\nA free plan's allowance is at risk, or could not be checked: see above.");
  process.exit(1);
}
