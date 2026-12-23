import { api } from "../../convex/_generated/api";
import { reader } from "~/data/backend";
import { isoDay } from "@bearing/domain/days";

/**
 * Errors in the app, sent to the store so that someone can see what goes wrong in browsers
 * other than their own (`convex/clientErrors.ts`, which keeps them and says how to read them).
 * Only what the error itself says is sent, with the page's path, the build and the kind of
 * browser: nothing about who is using it.
 *
 * Only a deployed build with a backend reports, and few times: a page caught in a loop of
 * errors must not cost anything, so each page sends `PER_PAGE` different errors at most, and a
 * device `PER_DAY` in a day. The store has caps of its own as well.
 */

const PER_PAGE = 3;
const PER_DAY = 20;
const KEY = "bearing.errors.v1";

type ErrorKind = "error" | "rejection" | "render";

/** The top line of a stack that says where: the file, without the site's address. */
export function topFrame(stack: string | undefined): string {
  for (const line of (stack ?? "").split("\n")) {
    // Chrome's "    at name (https://site/static/x.js:1:2)", Safari's and Firefox's
    // "name@https://site/static/x.js:1:2".
    const at = /(?:\(|@|at )((?:https?|blob|file):\/\/[^\s)]+:\d+:\d+)/.exec(line);
    if (!at?.[1]) continue;
    const name = /^\s*(?:at\s+)?([^\s(@]+)\s*[(@]/.exec(line)?.[1];
    const place = at[1].replace(/^[a-z]+:\/\/[^/]+/, "").replace(/\?[^:]*/, "");
    return name && name !== "at" ? `${name} ${place}` : place;
  }
  return "";
}

/** The browser as a family, a major version and a system: "Safari 18 iOS", "Chrome 131 Android". */
export function agentOf(ua: string): string {
  const system = /iPhone|iPad|iPod/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Mac OS X/.test(ua)
        ? "macOS"
        : /Windows/.test(ua)
          ? "Windows"
          : /Linux|CrOS/.test(ua)
            ? "Linux"
            : "other";
  // In this order: most browsers also name the ones they are built on (Edge says Chrome).
  for (const [token, family] of FAMILIES) {
    const version = new RegExp(`${token}/(\\d+)`).exec(ua)?.[1];
    if (version) return `${family} ${version} ${system}`;
  }
  const safari = /Version\/(\d+).*Safari/.exec(ua)?.[1];
  if (safari) return `Safari ${safari} ${system}`;
  return system === "iOS" ? "Web view iOS" : `Other ${system}`;
}

const FAMILIES = [
  ["Edg", "Edge"],
  ["OPR", "Opera"],
  ["SamsungBrowser", "Samsung"],
  ["FxiOS", "Firefox"],
  ["Firefox", "Firefox"],
  ["CriOS", "Chrome"],
  ["Chrome", "Chrome"],
] as const;

/** What the thing thrown says, and where it came from. */
function partsOf(thrown: unknown): { message: string; frame: string } {
  if (thrown instanceof Error)
    return { message: `${thrown.name}: ${thrown.message}`, frame: topFrame(thrown.stack) };
  if (typeof thrown === "string") return { message: thrown, frame: "" };
  try {
    return { message: JSON.stringify(thrown)?.slice(0, 300) ?? String(thrown), frame: "" };
  } catch {
    return { message: String(thrown), frame: "" };
  }
}

/**
 * The store saying that it failed itself. Its own log has that, and the report would go to the
 * very store that is failing: while it was switched off, every page opened sent it three.
 */
const STORE_FAILED = /^\w*Error: \[CONVEX [^\]]*\][^\n]*Server Error/;

const sent = new Set<string>();

/** Whether this device may send another today; counted as it says yes. */
function todayAllows(): boolean {
  try {
    const day = isoDay(Date.now());
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { day?: string; count?: number };
    const count = kept.day === day ? (kept.count ?? 0) : 0;
    if (count >= PER_DAY) return false;
    localStorage.setItem(KEY, JSON.stringify({ day, count: count + 1 }));
    return true;
  } catch {
    // Nowhere to count: the page's own limit is the limit.
    return true;
  }
}

export function reportError(thrown: unknown, kind: ErrorKind): void {
  if (!reader || !import.meta.env.PROD) return;
  try {
    const { message, frame } = partsOf(thrown);
    // An error in another site's script says only this, and nothing to act on.
    if (!message || message === "Script error." || STORE_FAILED.test(message)) return;
    const id = `${message}\n${frame}`;
    if (sent.has(id) || sent.size >= PER_PAGE) return;
    sent.add(id);
    if (!todayAllows()) return;
    void reader
      .mutation(api.clientErrors.report, {
        kind,
        message: message.slice(0, 1000),
        frame: frame.slice(0, 400),
        release: __BUILD__,
        path: location.pathname.slice(0, 200),
        agent: agentOf(navigator.userAgent),
      })
      .catch(() => undefined);
  } catch {
    // Reporting an error never makes another.
  }
}

/** Reports what is thrown and not caught anywhere in the page, from now on. */
export function watchErrors(): void {
  window.addEventListener("error", (event) => {
    reportError(event.error ?? event.message, "error");
  });
  window.addEventListener("unhandledrejection", (event) => {
    reportError(event.reason, "rejection");
  });
}
