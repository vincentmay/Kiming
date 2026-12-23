# Kiming

Everything you follow, in one clear view: what is on, what is next, where it stands. A web app for
following esports and chess: Counter-Strike 2, League of Legends, Rocket League, chess and
Trackmania. It runs at [kiming.vincentmay.com](https://kiming.vincentmay.com). Its code name, used
for the packages and the Pages project, is Bearing.

Four tabs: **Live** (one match in front on the sky of the hour, then what else is on), **Schedule**
(any day or month, event by event), **Rankings** (one game's table at a time: Kiming's own rating
beside Valve's and FIDE's) and **Following**. Search opens over any page with Ctrl K. Scores, and
the teams a hidden score would give away, can be hidden; two teams, players or organisations can be
compared; and alerts and calendar feeds can be taken for anything followed.

| Document                                                                 | What is in it                                                     |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md)                             | What the app must do, what is decided, known gaps, open questions |
| [docs/DATA-SOURCES.md](docs/DATA-SOURCES.md)                             | Every source: what it gives, its terms, its cost; broadcasts      |
| [docs/FORMATS.md](docs/FORMATS.md)                                       | How an event's format is read from its matches and drawn          |
| [docs/research/RATINGS.md](docs/research/RATINGS.md)                     | The study behind Kiming's ratings and chances                     |
| [docs/research/HISTORY-PLAN.md](docs/research/HISTORY-PLAN.md)           | How Kiming gets every game's history back to its start            |
| [docs/BRAND-CORE.md](docs/BRAND-CORE.md), [docs/BRAND.md](docs/BRAND.md) | Who it is for and why; the earlier Bearing identity               |
| [docs/LIQUIPEDIA-APPLICATION.md](docs/LIQUIPEDIA-APPLICATION.md)         | The application Liquipedia refused, for the record                |

## Run it

```sh
vp install
vp run @bearing/web#dev      # http://localhost:5810
```

With nothing else set up, the app runs entirely in the browser on a sample world: real names,
fictional events, generated results. Its live matches are played forward faster than real time,
so there is always something to follow.

## Layout

| Path                 | What it is                                                                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/domain`    | The canonical model, what is derived from it (formats, ratings and chances, seasons), the sample world, and one mapper per source. One dependency: chessops |
| `apps/web/src`       | The app, see below                                                                                                                                          |
| `apps/web/convex`    | The backend: Kiming's own store, one job per source, health, ratings, alerts, calendars, shared pictures, the edge snapshot                                 |
| `apps/web/functions` | The Pages Functions: the shared snapshot (`/data/`), pages written out for search engines and link previews                                                 |
| `scripts`            | `check/` in a browser, against the dev server or the public site; `make/` icons, pictures and keys; `store/` checks; `history/`, the importer; `research/`  |
| `docs`               | The documents above                                                                                                                                         |

Inside `apps/web/src`, a folder may only import from those under it in this list, and never one
screen from another. Lint holds to it (`vite.config.ts`):

| Folder           | What goes there                                                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `routes`         | The addresses: each reads its address and shows a screen                                                                                      |
| `app`            | The frame around every page: the bar, the tabs, errors, invitations                                                                           |
| `screens/<name>` | One page: its parts, its working-out and its CSS                                                                                              |
| `parts/<name>`   | What several pages show: match rows, brackets and tables, chess, rosters, ratings, streams, each with its CSS                                 |
| `ui`             | Building blocks that know nothing of matches: sheets, tabs, the sky                                                                           |
| `view`           | What a screen needs to know, worked out from the world; nothing is drawn here                                                                 |
| `data`, `viewer` | Where the world comes from; the person: account, follows, hidden scores, settings                                                             |
| `styles`         | The tokens, the shared design, and the rules of the small parts that have no folder. A screen, and a part with a folder, has its own CSS file |

Inside `apps/web/convex`, the path of a file is part of the address of its functions, which open
browser tabs and scheduled jobs call. So a file there stays where it is and holds the functions,
with the helpers only they use. What two of them share, and the long work, is in `convex/lib/`,
which registers no function. Lint holds the imports to this: no function file but `http.ts` imports
another, and `convex/lib/` imports none:

| Path                                                         | What is in it                                                                 |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `convex/<name>.ts`                                           | The functions, with who may call them and what they take and give             |
| `lib/store`                                                  | Writing and reading Kiming's store: events, matches, players, line-ups, looks |
| `lib/world`, `lib/seo`, `lib/share`, `lib/calendars.ts`      | What is given out: to the app, to search engines, as link pictures, as feeds  |
| `lib/alerts`, `lib/ratings`, `lib/rosters`, `lib/seasons`    | One subject each, whatever source it comes from                               |
| `lib/pandascore`, `league`, `chess`, `startgg`, `trackmania` | Asking the sources of a game and keeping what they say                        |

Inside `packages/domain/src`, a file at the top is one subject of the model. What needs more than
one file is a folder with an `index.ts`: `format` reads how an event is played, `predict` works
out strengths and chances, `seasons` the rules of each season, `seo` the pages written out,
`sample` the sample world. `sources` has one mapper per source, from its answers to the model.

## Checks

```sh
vp check                     # format, lint, types (from the repo root, as CI does)
vp run -r test               # the domain's, the backend's (apps/web/convex), the app's and the importer's
vp run -r build              # production build
pnpm ready                   # all three
```

Against the dev server (the first three keep the app on the browser's own sample, so they give
the same result whether or not a backend is configured):

```sh
node scripts/check/app-shots.mjs   # every screen, light and dark, phone and wide
node scripts/check/app-motion.mjs  # plays the sample forward and checks the live behaviour
node scripts/check/app-states.mjs  # waiting, could not load, nothing followed, nothing found
node scripts/check/app-backend.mjs # the app against its backend, while it is on the sample
node scripts/check/app-account.mjs # signing in and follows in the account; needs a Clerk test user
```

Against the public site (or any address given as the first argument):

```sh
node scripts/check/site-sweep.mjs       # every kind of page, both themes, both sizes; follows every link
node scripts/check/site-features.mjs    # every feature used as a person would, each with a check
node scripts/check/site-load.mjs        # what a first and a second visit cost, and when things appear
node scripts/check/site-tabs.mjs        # what moving between tabs shows and transfers
node scripts/check/site-parts.mjs       # moving between the parts of one event keeps the page
node scripts/check/site-chess-live.mjs  # a game being played, move for move against Lichess
```

Makers, run by hand when what they draw from changes:

```sh
node scripts/make/icons.mjs         # every app icon, from the mark it holds
node scripts/make/share-assets.mjs  # the fonts and lockup the backend draws link pictures with
(cd apps/web && pnpm dlx tsx share/og.ts)  # the standing link pictures and the emails' header
pnpm alert-keys                # a key pair for push alerts, with the commands that set it
```

`scripts/store/` holds the read-only checks of the store against its sources (`snapshot.mjs` takes
the copy that `audit-store.mjs`, `audit-detail.mjs`, `chess-check.mjs` and `wiki-major.mjs` read),
`scripts/research/ratings/` the ratings study, whose harness is run again once a year
([docs/research/RATINGS-V2.md](docs/research/RATINGS-V2.md)).

In development, `window.bearing.pause()` and `window.bearing.step(n)` drive the browser's sample
by hand, and `?world=slow` or `?world=fail` on any address shows the waiting and the failed state.

## The backend (Convex) and accounts (Clerk)

Both are optional at run time. Without them the app works as above and follows are kept on the
device. The variables are described in [apps/web/.env.example](apps/web/.env.example).

1. **Convex.** In `apps/web`, run `npx convex dev`. It asks you to sign in, creates the project,
   writes `VITE_CONVEX_URL` into `.env.local` and keeps the functions in `convex/` deployed.
   Before the first push it needs the variable from step 2.
2. **Clerk.** Create an application, and in it a JWT template named `convex`. Then:
   - `npx convex env set CLERK_JWT_ISSUER_DOMAIN <the template's issuer>`
   - put the publishable key into `apps/web/.env.local` as `VITE_CLERK_PUBLISHABLE_KEY`
   - optional: under Webhooks, add an endpoint at `<deployment>.convex.site/clerk/webhook` for
     `user.deleted`, and `npx convex env set CLERK_WEBHOOK_SECRET <its signing secret>`, so that an
     account deleted outside the app is cleared from Kiming's store too
3. Restart the dev server. The app now reads Kiming's store, and Settings offers an account.
   The shared data (`/data/`) is then passed on to the live site, as for every visitor.

A new deployment holds the sample world, played forward on the server while anyone is looking, so
every open screen sees the same moment. To switch a deployment to real data and back:

```sh
npx convex run sample:useLive   # empty the store and let the real sources fill it
npx convex run sample:reset     # back to the sample
```

The scheduled jobs wake every minute, on the sample too, which adds up to some 50,000 function
calls a month for a deployment nobody looks at. `npx convex env set KIMING_JOBS off` leaves them
out from the next push on; real data needs them.

Real data comes from Lichess broadcasts (chess, no key) and PandaScore (Counter-Strike 2, League
of Legends, Rocket League), which needs a free token on the deployment. The other sources are
optional, each switched on by its variable on the deployment: the feed behind lolesports.com
(`LOLESPORTS_KEY`, unofficial), Riot's official League data through GRID (`GRID_API_KEY`),
start.gg (`STARTGG_TOKEN`) and ballchasing.com (`BALLCHASING_KEY`) for Rocket League, and Nadeo's
services for Trackmania (`NADEO_LOGIN`, `NADEO_PASSWORD`). Leaguepedia is asked with a bot
account where one is set (`LEAGUEPEDIA_BOT_USER`, `LEAGUEPEDIA_BOT_PASSWORD`); Valve's ranking
files, Wikipedia and Wikidata need no key.

```sh
npx convex env set PANDASCORE_TOKEN <token>
npx convex env set LOLESPORTS_KEY <the key lolesports.com sends with its own requests>
```

Schedules are read every hour; anything live or due every thirty seconds while someone has Kiming
open, and every five minutes while nobody has (`convex/viewers.ts`). What each source gives
and lacks, and what paid plans would add, is in [docs/DATA-SOURCES.md](docs/DATA-SOURCES.md).

## Deploy

Kiming (code name Bearing) runs at [kiming.vincentmay.com](https://kiming.vincentmay.com): the backend on a Convex
production deployment, accounts on a Clerk production instance, the web app on Cloudflare Pages.

```sh
cd apps/web && npx convex deploy    # the backend
vp run -r build                     # the app, with apps/web/.env.production.local
cd apps/web && pnpm dlx wrangler pages deploy dist --project-name kiming --branch master
```

`apps/web/.env.production.local` (not in the repository) holds the production values of the
`VITE_` variables: the address of the production deployment and the publishable key of Clerk's
production instance. The Pages upload runs from `apps/web` so that its `functions/` (the shared
snapshot and the pages written out) go with it. Wrangler asks for a sign-in to Cloudflare the
first time.

The Pages project has the R2 bucket `kiming-history` bound as `SHARED` (Settings → Bindings).
Besides the history files it holds what all Cloudflare locations share, each under a prefix with
its own lifecycle rule (R2 → the bucket → Settings), so that none of it grows without end:

| Prefix   | What                                                                      | Deleted after |
| -------- | ------------------------------------------------------------------------- | ------------- |
| `share/` | Link pictures the backend has drawn (`packages/domain/src/share.ts`)      | 12 days       |
| `seo/`   | The hub pages written out for search engines (`functions/_middleware.ts`) | 7 days        |

The bucket shares R2's 10 GB with the history, so this is held to 0.05 GB together: 48 pictures a
day of about 76 KB, and some sixty pages of 20 KB at most, with about 11,000 writes a month. Raise
one of these numbers only where the others leave room.

The backend puts the pictures there through the site (`functions/data/share/`), with a secret the
two share: a long random `KIMING_SHARE_KEY`, set in the Pages project (as a secret) and on the
Convex deployment (`npx convex env set`). Without it no pictures are drawn, and links show the
standing picture of their kind of page.

Kiming is meant to stay within the free plans of Convex and Cloudflare. Once a day
`.github/workflows/usage.yml` (`scripts/usage-watch.mjs`) compares the usage with them and fails,
so that GitHub sends a mail, when a month at that pace would go past one of Convex's allowances or
a day came near Cloudflare's. It needs the secrets `CONVEX_USAGE_KEY` (a production deploy key)
and `CLOUDFLARE_API_TOKEN` (Account Analytics Read), and the variable `CLOUDFLARE_ACCOUNT_ID`.

## Licence

The code is under the [GNU Affero General Public License, version 3](LICENSE): use it, change it,
run it; if you run a changed version as a service, publish your changes under the same licence.

The licence covers the code, not the data. What the app shows comes from Lichess, PandaScore,
Leaguepedia, GRID, the feed behind lolesports.com and the other sources in
[docs/DATA-SOURCES.md](docs/DATA-SOURCES.md), each under its own terms, several of them free for
non-commercial use only. The names "Kiming" and "Bearing" and their marks are not
licensed for other products.

The games' marks (`apps/web/src/parts/marks/game-marks.ts`) belong to their publishers and are shown
only to say which game something is of. Counter-Strike's and League of Legends' are drawn as in
[Simple Icons](https://simpleicons.org) (CC0); Rocket League's is taken from "Rocket League
logo.svg" on Wikimedia Commons (CC BY-SA 4.0), reduced to its emblem in one colour; Trackmania's
from "Trackmania logo 2020.svg" on Wikimedia Commons (public domain); the knight for chess is
from [Tabler Icons](https://tabler.io/icons) (MIT). Kick's mark is drawn as on
[svgl](https://svgl.app), Lichess's as in Simple Icons.
