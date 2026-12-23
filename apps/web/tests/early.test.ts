// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { BUCKET } from "@bearing/domain/freshness";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { EarlySocket, earlyAnswer } from "../src/data/early.js";

const page = readFileSync(join(import.meta.dirname, "..", "index.html"), "utf8");

describe("what the page asks for before its code arrives", () => {
  test("the snapshot's five minutes are the domain's", () => {
    const asked = /Math\.floor\(Date\.now\(\) \/ (\d+)\)/.exec(page);
    expect(Number(asked?.[1])).toBe(BUCKET);
  });

  test("the connection is opened where the store's client opens it", () => {
    expect(page).toContain('"/api/%CONVEX_VERSION%/sync"');
    // The client builds its address the same way (convex/browser, sync/client.js).
    const root = dirname(createRequire(import.meta.url).resolve("convex/package.json"));
    const client = readFileSync(join(root, "dist", "esm", "browser", "sync", "client.js"), "utf8");
    expect(client).toContain("`${wsProtocol}://${origin}/api/${version}/sync`");
  });
});

class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static made: FakeSocket[] = [];
  readyState = FakeSocket.CONNECTING;
  closed = false;
  onopen: ((event: Event) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.made.push(this);
  }
  close() {
    this.closed = true;
  }
}

function withPage(early: Window["bearingEarly"]) {
  vi.stubGlobal("window", { bearingEarly: early });
  vi.stubGlobal("WebSocket", FakeSocket);
}

const URL = "wss://store.test/api/1.0.0/sync";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  FakeSocket.made = [];
});

describe("taking what the page asked for", () => {
  test("an answer is taken once, and only for its own address", () => {
    const answer = Promise.resolve(new Response("{}"));
    withPage({ path: "/data/world.json?b=1", answer });
    expect(earlyAnswer("/data/world.json?b=2")).toBeNull();
    expect(earlyAnswer("/data/world.json?b=1")).toBe(answer);
    expect(earlyAnswer("/data/world.json?b=1")).toBeNull();
  });

  test("a connection on its way is taken as it is", () => {
    const socket = new FakeSocket(URL);
    withPage({ socket: socket as unknown as WebSocket });
    expect(new EarlySocket(URL)).toBe(socket);
    // The next one is the client's own.
    expect(new EarlySocket(URL)).not.toBe(socket);
  });

  test("a connection that is open already is said to open once the client listens", () => {
    vi.useFakeTimers();
    const socket = new FakeSocket(URL);
    socket.readyState = FakeSocket.OPEN;
    withPage({ socket: socket as unknown as WebSocket });
    const taken = new EarlySocket(URL) as unknown as FakeSocket;
    const opened = vi.fn();
    taken.onopen = opened;
    expect(opened).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(opened).toHaveBeenCalledOnce();
  });

  test("a connection elsewhere, or one that failed, is closed and a new one opened", () => {
    const elsewhere = new FakeSocket("wss://other.test/api/1.0.0/sync");
    withPage({ socket: elsewhere as unknown as WebSocket });
    const made = new EarlySocket(URL) as unknown as FakeSocket;
    expect(made).not.toBe(elsewhere);
    expect(made.url).toBe(URL);
    expect(elsewhere.closed).toBe(true);

    const failed = new FakeSocket(URL);
    failed.readyState = 3;
    withPage({ socket: failed as unknown as WebSocket });
    expect(new EarlySocket(URL)).not.toBe(failed);
    expect(failed.closed).toBe(true);
  });
});
