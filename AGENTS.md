# Kiming

Kiming is a web app for following esports and chess: Counter-Strike 2, League of Legends, Rocket
League, chess and Trackmania. It runs at kiming.vincentmay.com; its code name, used for the
packages and the Pages project, is Bearing. The [README](README.md) has the layout, every check
script and the backend setup; `docs/REQUIREMENTS.md` has what the app must do and what is decided.

## Ways to cause damage

These are hard rules: break one only with the user's explicit word.

1. **Touching production.** The Convex production deployment, the Clerk production instance and
   the Cloudflare Pages project serve real visitors. Deploys (`npx convex deploy`,
   `wrangler pages deploy`) and anything run against production (`npx convex run --prod …`, such
   as `sample:useLive` or `sample:reset`) happen only by hand, when asked. On your own dev
   deployment those commands are fine. Read-only looks at production (logs, the public site) are
   fine too.
2. **Secrets.** Source tokens and keys (`PANDASCORE_TOKEN`, `GRID_API_KEY`, `NADEO_*`, Clerk and
   Convex keys, `.env.local`, `.env.production.local`) are never printed, logged or committed.
3. **Sources' terms.** Each source is used under its own terms (`docs/DATA-SOURCES.md`), several
   for non-commercial use only. Don't add a source, raise a polling rate or scrape a page without
   checking its terms there first.
4. **Stopping the wrong process.** Stop dev servers only by PIDs you checked (command line, start
   time, working folder), never by a name or command-line filter: other worktrees and the agent
   session itself match those too.

## How to work

From here on this file holds good defaults, not hard rules. If one fights the task, say so and
ask before breaking it.

- Build the smallest thing that makes the right behaviour unsurprising. Fight scope creep; don't
  keep complexity just because it exists.
- The user judges working screens, not test counts.
- If a request is ambiguous and the work is expensive to undo, ask one question first.
- Ask before adding a dependency.

## Where things go

The README's Layout says where everything lives. In short:

- **Each thing exists once.** Before writing a helper, look in `packages/domain/src` (`words.ts`,
  `days.ts`, `derive.ts`), `apps/web/src/view`, `ui` and `parts`, and `convex/lib`.
- **The app** (`apps/web/src`): a page is a folder in `screens`. What a second page needs moves
  down to `parts` (drawn), `view` (worked out) or `ui` (knows nothing of matches). Imports only
  point down; write `~/view/…` across folders and `./` within one.
- **The backend** (`apps/web/convex`): never move or rename a function file, its path is the
  address that open tabs and scheduled jobs call. It holds the functions and small helpers only
  they use; what two share, and long work, goes in `convex/lib/<area>`.
- **What the browser keeps** from visit to visit goes through `viewer/device.ts`, unless a browser
  that refuses to keep anything has to be told from one that holds nothing yet (`welcomed.ts`). A
  stored key, an address or a public Convex function is not renamed: visitors' devices, shared
  links and calendars hold on to them.

## Hit every surface

Before calling a feature done, say which of these applied:

- **Tabs and entry points.** Live, Schedule, Rankings, Following, search (Ctrl K), compare, and
  the pages they lead to (tournament, match, game, team, player, org, organizer, season).
- **Games.** Each game-shaped feature needs a decision per game, even "not for this game".
- **Worlds.** The browser's sample world, a deployment on the sample, and real data.
- **Accounts.** Signed out (follows on the device) and signed in.
- **Looks.** Light and dark, phone and wide.
- **Docs.** Does the change make the README or `docs/` wrong?

## Commands

| Purpose                   | Command                                                    |
| ------------------------- | ---------------------------------------------------------- |
| Set up                    | `vp install`                                               |
| Dev server                | `vp run @bearing/web#dev` (http://localhost:5810)          |
| Checks, tests, build      | `pnpm ready` (`vp check`, `vp run -r test`, `vp run -r build`) |
| Smoke test (CI's 2nd job) | `pnpm --filter @bearing/web run smoke` (Playwright, built app) |
| Every screen, both themes | `node scripts/check/app-shots.mjs <folder>` (against the dev server) |
| Live behaviour, states    | `node scripts/check/app-motion.mjs`, `node scripts/check/app-states.mjs` |

The README lists the rest (backend, account and public-site checks, makers).

## Verify

- Before you push, run what CI runs: `pnpm ready`, and the smoke test when the change touches the
  app. Report the results honestly, failures included.
- Look at UI changes in the running app on the sample world.
- Proof of a fix is not automatically a permanent test. Commit a new test only when it guards a
  realistic regression that types, lint and existing tests would miss. Zero new tests is fine;
  record throwaway proof (a repro, a temporary test, screenshots) in the PR instead.

## Docs and files

- Rewrite docs when a decision changes; never append a second account of it.
- Don't commit implementation plans, scratch files or PR-only screenshots. Keep temporary material
  outside the worktree.

## Pull requests

- Push and open PRs only when asked. Branch from `origin/master` and open PRs against `master`.
- Titles follow the history: `Area: what changed, in plain words`, e.g.
  `Brackets: lines point to the open slot, not to a team already set`. PRs are squash-merged.
- The body follows `.github/pull_request_template.md`, like T3 Code's, and stays short enough to
  read in two minutes:
  - **Problem**: a sentence or two for the owner, what happened and what should happen. Not a list
    of files.
  - **Change**: how you fixed it, a short paragraph or a few bullets. Choices you made without
    asking go in a short **Decisions:** list at its end, then one **Surfaces:** line saying which of
    "Hit every surface" applied.
  - **Verification**: your proof (commands and results, repro output, captures; `Tests kept: none`
    is normal when no test clears the bar above), what you could not check, and the screenshots.
  - The last line names the model and harness that did the work. No other headings, nothing after
    that line. Detail belongs in the code, docs or commits, not in the PR.
  - `gh pr create --body`/`--body-file` and agent PR tools don't apply the template, so write its
    headings yourself.
- **UI changes need before/after screenshots**, and a short video (Playwright `recordVideo`) when
  motion, gestures, keyboard flows or timing matter:
  - Take "before" from the base branch before you change anything, with the same viewport, theme and
    world as "after". Every "after" has its "before" (write "new" for a screen that did not exist).
    Show the screens the change touches, at phone and wide size when both look different.
  - Save the files to a folder outside the repo: your harness's browser screenshot (in T3 Code,
    `preview_snapshot` with `save=true`), Playwright, or `node scripts/check/app-shots.mjs <folder>`.
  - Write the body to `<folder>/body.md` with a before/after table that names the local files, in
    Verification:
    `| ![Live, 1440 light, before](before-live.png) | ![Live, 1440 light, after](after-live.png) |`
  - Upload with gh, which works from any harness (gh 2.105 or newer):
    `gh pr create --body-file <folder>/body.md --attach <folder>/before-live.png --attach <folder>/after-live.png`,
    or `gh pr edit <n> --body-file … --attach …` later. gh uploads each file and swaps the link into
    the table. A file the body does not name is appended after your last line, so name every file.
    Agent PR tools such as T3 Code's `pull_request_create` can't attach files.
  - Never commit PR-only screenshots, and don't use the old `pr-assets` branch for new PRs.
- One request is one PR. Split only when asked.
- When babysitting, wait on CI and reviews with your harness's PR watcher (`watch_pull_request`
  in T3 Code) rather than polling or sleeping. Verify each bot finding against the source, fix
  real ones, dismiss false positives with a written reason.
