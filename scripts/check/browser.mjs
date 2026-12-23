// What the checks share: Chrome, where the app and the site are, and the list of what was found.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

/** The dev server (`vp run @bearing/web#dev`); APP_URL for one on another port. */
export const APP = process.env.APP_URL ?? "http://localhost:5810";
export const SITE = "https://kiming.vincentmay.com";

/** The site is looked at as an ordinary Chrome on a desktop sees it. */
export const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

export const launch = () => chromium.launch({ channel: "chrome" });

/** A folder for what a check leaves behind, made if it is not there. */
export function folder(path) {
  mkdirSync(path, { recursive: true });
  return path;
}

/**
 * For the checks that drive the sample by hand: the app stays on the sample in the browser even
 * when a backend is configured. Run it before the page's own scripts (`addInitScript`).
 */
export const keepLocal = () => localStorage.setItem("bearing.source", "local");

/**
 * Whether a console message is something the page did wrong. Without a backend configured, React
 * Query says "No queryFn" for the queries the sample does not need; that is this machine's setup.
 */
export const isError = (message) =>
  message.type() === "error" && !message.text().includes("No queryFn");

/** Named checks, printed at the end; the process fails if one of them did. */
export function checks() {
  const results = [];
  return {
    check: (name, ok, detail = "") => results.push(`${ok ? "ok  " : "FAIL"} ${name} ${detail}`),
    finish: async (browser) => {
      console.log(results.join("\n"));
      await browser.close();
      process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
    },
  };
}
