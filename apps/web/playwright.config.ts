import { defineConfig } from "@playwright/test";

/**
 * The smoke checks (smoke/): the built app, run on the sample world in the browser, opened at
 * a phone's size and a desktop's. The build is a separate one, into its own folder, made
 * without a backend whatever the local environment files say: a value set when the build
 * starts outranks theirs, and an empty address is no backend.
 */
// Another checkout's smoke run may hold the port, and would be reused with its own build.
const PORT = Number(process.env.SMOKE_PORT ?? 5812);

export default defineConfig({
  testDir: "smoke",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // A check that fails is a finding; trying it again would hide one that fails by chance.
  retries: 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  timeout: 30_000,
  // A page builds the sample world in the browser first; on a busy machine that has taken
  // longer than the five seconds an expectation waits by default.
  expect: { timeout: 15_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    // CI installs Playwright's own Chromium; this machine has Chrome, and not that.
    channel: process.env.CI ? undefined : "chrome",
    locale: "en-GB",
    timezoneId: "Europe/Berlin",
    colorScheme: "dark",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "phone",
      use: { viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true },
    },
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: `vp build --outDir dist-smoke && vp preview --outDir dist-smoke --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    env: { VITE_CONVEX_URL: "", VITE_CONVEX_SITE_URL: "", VITE_CLERK_PUBLISHABLE_KEY: "" },
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
