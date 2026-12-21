import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vite-plus/test";
import { Budget, STORAGE_GB, type Usage, WRITES, openBudget, periodOf } from "../src/budget.ts";
import { PackWriter, SHORT } from "../src/store.ts";
import { type Build, Uploaded, pruneBuild, uploadBuild } from "../src/upload.ts";
import { readUsage } from "../src/usage.ts";

const at = (day: string) => Date.parse(`${day}T09:00:00Z`);
const quiet = () => {};
const BUCKET = "kiming-history";
let state = "";
beforeEach(() => {
  state = fs.mkdtempSync(path.join(os.tmpdir(), "kiming-budget-"));
});
afterEach(() => fs.rmSync(state, { recursive: true, force: true }));

/** An account holding so many GB, all of it since the period began. */
function usage(now: number, gb: number, writes = 0): Usage {
  return { writes, peaks: {}, buckets: [{ name: BUCKET, bytes: gb * 1e9, at: now }] };
}
const budget = (now: number, u: Usage, maxWrites?: number) =>
  new Budget({ state, billingDay: 12, usage: u, bucket: BUCKET, maxWrites, clock: () => now });

describe("the billing period", () => {
  const days = (billingDay: number, now: string) => {
    const p = periodOf(billingDay, at(now));
    return [p.start, p.end].map((t) => new Date(t).toISOString().slice(0, 10));
  };

  test("runs from its own day to the next, over months and years", () => {
    expect(days(12, "2026-12-07")).toEqual(["2026-11-12", "2026-12-12"]);
    expect(days(12, "2026-12-12")).toEqual(["2026-12-12", "2027-01-12"]);
    expect(days(12, "2027-01-11")).toEqual(["2026-12-12", "2027-01-12"]);
    expect(days(31, "2027-03-01")).toEqual(["2027-02-28", "2027-03-31"]);
  });

  test("nothing without the owner's setting, or on the day it turns over", async () => {
    const open = (day: string) =>
      openBudget({
        state,
        bucket: BUCKET,
        clock: () => at(day),
        usage: async () => usage(at(day), 1),
      });
    await expect(open("2026-12-22")).rejects.toThrow("billingDay");
    fs.writeFileSync(path.join(state, "r2.json"), JSON.stringify({ billingDay: 12 }));
    await expect(open("2026-12-12")).rejects.toThrow("turns over");
    expect((await open("2026-12-13")).writesLeft).toBe(WRITES);
  });
});

describe("writes", () => {
  test("two calendar months of one period are one allowance", () => {
    budget(at("2026-11-30"), usage(at("2026-11-30"), 1)).count("lichess", 300_000, 0);
    budget(at("2026-12-01"), usage(at("2026-12-01"), 1)).count("lumbra", 400_000, 0);
    expect(budget(at("2026-12-07"), usage(at("2026-12-07"), 1)).writesLeft).toBe(200_000);
    expect(budget(at("2026-12-22"), usage(at("2026-12-22"), 1)).writesLeft).toBe(WRITES);
  });

  test("what others wrote counts, and a run may be given less", () => {
    const now = at("2026-12-07");
    expect(budget(now, usage(now, 1, 850_000)).writesLeft).toBe(50_000);
    expect(budget(now, usage(now, 1, 850_000), 10).writesLeft).toBe(10);
    expect(budget(now, usage(now, 1, 1_200_000)).writesLeft).toBe(0);
  });

  test("our newest are added to Cloudflare's count, which may not have them yet", () => {
    const now = at("2026-12-07");
    budget(now - 86_400_000, usage(now, 1)).count("lumbra", 200_000, 0);
    budget(now - 60_000, usage(now, 1)).count("lumbra", 300_000, 0);
    expect(budget(now, usage(now, 1, 500_000)).writesLeft).toBe(100_000);
  });
});

describe("storage", () => {
  test("is the average of the days' peaks: a short overlap fits, one that stays does not", () => {
    const now = at("2027-01-25");
    const b = budget(now, usage(now, 9.2));
    expect(b.average() / 1e9).toBeCloseTo(9.2);
    // 3.7 GB beside what they replace, for a day: a 31st of it.
    expect(b.average(3.7e9, 3.7e9) / 1e9).toBeCloseTo(9.2 + 3.7 / 31);
    expect(() => b.check("lumbra", 3.7e9, 3.7e9)).not.toThrow();
    expect(() => b.check("lumbra", 3.7e9, 0)).toThrow(/Not started \(lumbra\).*12\.90 GB/);
  });

  test("a full account stays shut on the period's last days too", () => {
    const now = at("2027-01-11");
    expect(() => budget(now, usage(now, 9.2)).check("ratings", 1e9, 0)).toThrow("Not started");
  });

  test("what is begun may be finished where that leaves less", () => {
    const now = at("2027-01-25");
    const b = budget(now, usage(now, 12));
    expect(() => b.check("lumbra", 0.2e9, 3.7e9)).toThrow("Not started");
    expect(() => b.check("lumbra", 0.2e9, 3.7e9, true)).not.toThrow();
    expect(() => b.check("lumbra", 0.2e9, 0, true)).toThrow("Not started");
  });

  test("days gone by count as they were", () => {
    const now = at("2026-12-15");
    const u = usage(now, 9.2);
    for (const day of ["12", "13", "14"]) u.peaks[`2026-12-${day}`] = 13e9;
    expect(budget(now, u).average() / 1e9).toBeCloseTo((3 * 13 + 28 * 9.2) / 31);
  });

  test("what was sent since Cloudflare last looked is not forgotten", () => {
    const now = at("2027-01-25");
    budget(now, usage(now, 9)).count("lumbra", 0, 4e9);
    const later = new Budget({
      state,
      billingDay: 12,
      usage: usage(now - 1_800_000, 9),
      bucket: BUCKET,
      clock: () => now + 60_000,
    });
    expect(later.held).toBe(13e9);
  });
});

test("Cloudflare's answer: writes of every bucket, the days' peaks, each bucket's latest size", () => {
  const op = (actionType: string, requests: number) => ({
    dimensions: { actionType },
    sum: { requests },
  });
  const max = (payloadSize: number) => ({ payloadSize, metadataSize: 1 });
  const read = readUsage({
    operations: [
      op("PutObject", 7),
      op("ListObjects", 2),
      op("GetObject", 90),
      op("DeleteObjects", 5),
    ],
    days: [
      { dimensions: { date: "2026-12-21", bucketName: "a" }, max: max(10) },
      { dimensions: { date: "2026-12-21", bucketName: "b" }, max: max(20) },
    ],
    latest: [
      { dimensions: { datetime: "2026-12-21T10:00:00Z", bucketName: "a" }, max: max(9) },
      { dimensions: { datetime: "2026-12-21T09:30:00Z", bucketName: "a" }, max: max(10) },
      // Deleted in the morning: no longer measured.
      { dimensions: { datetime: "2026-12-21T05:00:00Z", bucketName: "b" }, max: max(20) },
    ],
  });
  expect(read.writes).toBe(9);
  expect(read.peaks).toEqual({ "2026-12-21": 32 });
  expect(read.buckets).toEqual([{ name: "a", bytes: 10, at: Date.parse("2026-12-21T10:00:00Z") }]);
});

describe("an upload", () => {
  // A stand-in for the writer Worker: what it holds, and what it answers.
  const bucket = new Set<string>();
  let requests = 0;
  let failing = 0;
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      requests++;
      const body = Buffer.concat(chunks);
      if (req.url === "/delete")
        for (const key of (JSON.parse(body.toString()) as { keys: string[] }).keys)
          bucket.delete(key);
      else {
        const list = body.subarray(4, 4 + body.readUInt32BE(0)).toString();
        for (const f of JSON.parse(list) as { key: string }[]) bucket.add(f.key);
      }
      // A batch that fails after its files were put, as a Worker out of time does.
      res.writeHead(failing-- > 0 ? 500 : 200).end("{}");
    });
  });
  let writer = { url: "", secret: "s" };
  beforeAll(async () => {
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    writer = { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, secret: "s" };
  });
  afterAll(() => void server.close());
  beforeEach(() => {
    bucket.clear();
    requests = 0;
    failing = 0;
  });

  function build(id: string, names: string[]): Build {
    const dir = path.join(state, "served", id);
    const pack = new PackWriter(dir);
    for (const n of names) pack.put(`chess/x/v1/p/${n}.json`, JSON.stringify(n));
    pack.put("chess/x/v1/players.json", JSON.stringify(names), SHORT);
    pack.close();
    return { what: "x", dir, list: path.join(state, "uploaded.txt") };
  }
  const names = (n: number, from = 0) =>
    Array.from({ length: n }, (_, i) => `f.${(i + from).toString(16).padStart(12, "0")}`);
  const now = at("2027-01-25");

  test("with no room in storage sends nothing", async () => {
    const b = budget(now, usage(now, STORAGE_GB));
    await expect(uploadBuild(build("1", names(3)), writer, b, quiet)).rejects.toThrow("no room");
    expect(requests).toBe(0);
  });

  test("stops where the period's writes end, without its manifest", async () => {
    const b = budget(now, usage(now, 1, WRITES - 5));
    expect(await uploadBuild(build("1", names(9)), writer, b, quiet)).toBe(false);
    expect(bucket.size).toBe(5);
    expect(b.writesLeft).toBe(0);
    expect(await uploadBuild(build("1", names(9)), writer, b, quiet)).toBe(false);
    expect(requests).toBe(1);
  });

  test("a batch tried again has cost its writes twice", async () => {
    failing = 1;
    const b = budget(now, usage(now, 1));
    expect(await uploadBuild(build("1", names(4)), writer, b, quiet)).toBe(true);
    expect(b.writesUsed).toBe(4 + 4 + 1);
  });

  test("lets the files it replaced go, listed or not, and counts the room", async () => {
    const b = budget(now, usage(now, 1));
    const first = build("1", names(6));
    await uploadBuild(first, writer, b, quiet);
    // A name that went up in a batch that failed: in the bucket, not on the list.
    new Uploaded(first.list).remove(["chess/x/v1/p/f.000000000000.json"]);
    const held = b.held;
    const second = build("2", names(6, 3));
    expect(await uploadBuild(second, writer, b, quiet)).toBe(true);
    expect(bucket.size).toBe(9 + 1);
    expect(await pruneBuild(second, writer, b, quiet, { grace: 0 })).toEqual([first.dir]);
    expect([...bucket].sort()).toEqual(
      [...names(6, 3).map((n) => `chess/x/v1/p/${n}.json`), "chess/x/v1/players.json"].sort(),
    );
    expect(Math.abs(b.held - held)).toBeLessThan(400);
  });

  test("in an account too full to start, one that was begun is finished", async () => {
    await uploadBuild(build("1", names(9)), writer, budget(now, usage(now, 1)), quiet);
    const second = build("2", names(4, 7));
    const full = () => budget(now, usage(now + 1, STORAGE_GB + 1));
    // Two of its files are up as the first build's, which is no beginning.
    await expect(uploadBuild(second, writer, full(), quiet)).rejects.toThrow("no room");
    await uploadBuild(second, writer, budget(now, usage(now, 1), 1), quiet);
    expect(await uploadBuild(second, writer, full(), quiet)).toBe(true);
  });

  test("files nothing reads go before the build that replaces them is up; others never", async () => {
    const b = budget(now, usage(now, 1));
    await uploadBuild(build("1", names(6)), writer, b, quiet);
    const second = build("2", names(6, 6));
    await expect(pruneBuild(second, writer, b, quiet)).rejects.toThrow("not wholly up");
    expect(bucket.size).toBe(7);
    await pruneBuild(second, writer, b, quiet, { dead: true });
    expect([...bucket]).toEqual(["chess/x/v1/players.json"]);
  });
});
