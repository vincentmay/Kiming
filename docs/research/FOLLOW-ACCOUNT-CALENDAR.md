# Following, accounts and calendars: review and proposals

2026-11-30. Live site checked signed out, plus the code. Screenshots: `.local/ux/out/fac/<screen>-<phone|desk>-<light|dark>.png` (script `.local/ux/fac-shots.mjs`). Proposals only; nothing built.

## What exists

| Feature                         | Where                                                                                    | Account          | Signed-out sees                                                             |
| ------------------------------- | ---------------------------------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------- |
| Follow team or player           | Top-card button, match-page star, search, welcome, Following                             | No               | Works (`team-*`)                                                            |
| Follow event or organisation    | Its top card, search, welcome                                                            | No               | Works                                                                       |
| **Follow a game**               | **Only in search**, last group. Game chips on Live, Schedule and the welcome only filter | No               | Hidden (`home-game-*`, `search-game-*`)                                     |
| Welcome step                    | Replaces Live on a first visit; also fills an empty Following and `/following/add`       | No               | `welcome-*`, `following-empty-*`                                            |
| Feed per team, player or event  | Calendar button: webcal link, copy link                                                  | No               | `team-cal-*`                                                                |
| One feed of everything followed | Following's Calendar button, Settings                                                    | Yes              | Button opens full sign-in page (`following-cal-*`); Settings section hidden |
| Alerts (web push)               | Bell per follow on Following, Settings                                                   | Yes, plus device | **Nothing at all**                                                          |
| Account                         | Account menu, Settings, `/sign-in`; device follows merged on first sign-in               | —                | Sign-in copy only says "same on every device"                               |

Feeds (`convex/http.ts`) send a one-hour refresh hint and are cached 15 minutes. There is no feed for a game or a single match.

## Friction

1. **A first visit never sees Live.** The welcome step takes the home page's place, so the strongest moment (live hero, "60 live") sits behind a question. Done stays disabled until something is picked; on phone the game chips are cut off ("League o").
2. **Games can't be followed where they appear.** Chips filter only; following a game takes a search. Following lists games in a side column, "Organisations and games".
3. **"Following a game" means three things.**
   - Live: every match of the game counts as yours (`touches` in `derive.ts`), tier D included.
   - Alerts: every match of the game, "soon" and "live" on by default (`alerts.ts` `listeners`), which floods.
   - Calendar: the non-minor events among the game's latest 300.

   This must be settled before following a game is promoted.

4. **Account value is invisible.** Signed out, alerts are never mentioned. Following's Calendar button jumps to a full-screen sign-in that talks about devices, not the calendar just asked for.
5. **Calendar rules look arbitrary:** a team's feed needs no account, "What you follow" does, and nothing says why.
6. **`webcal:` only.** It does nothing on Android or Windows without a calendar app; Google users need another link, and nobody warns that Google refreshes slowly.
7. **No "Add to calendar" on a match** (`match-*`), the most natural moment.
8. **An empty Following repeats the welcome,** "Skip for now" included, which skips to nothing.

## How others do it

Some points come from app-store listings or memory and are indicative only.

- **Apple Sports:** setup on first launch, "+" on leagues and teams; the Apple Account means no sign-up; no calendar.
- **FotMob:** skippable Quick Setup; leagues first-class, and their order sets the match list. Sign-in optional, for sync. Per-team calendar page offering `webcal://`, https `.ics` and `google.com/calendar/render?cid=webcal://…`, no account.
- **theScore:** account optional since 2015, syncs favourites and alerts; favourites mix teams, players and leagues.
- **OneFootball and HLTV:** alerts per follow and per kind.
- **Liquipedia, HLTV and lolesports websites:** no onboarding and no official calendar; community `.ics` projects fill the gap, so there is demand.
- **Calendar refresh:** Google refreshes subscribed calendars on its own schedule (reportedly 12–24 h, can't be forced) and subscribes by URL only on the web. Apple opens `webcal:` and refreshes on the user's interval. Google's `render?action=TEMPLATE` adds a single event.

## The welcome step: drop it?

**What first-time visitors lose:** the explanation of following, the "no account needed" line, and a personal Live from minute one.
**What they gain:** live matches at once, and no forced choice and no Skip/Done step.

Native apps that ask on first start (Apple Sports, FotMob) were installed on purpose. Websites reached by link or search (HLTV, Liquipedia, lolesports) show content immediately, and Kiming is web-first and grows through links and search.

**Recommendation: drop the blocking step.**

- On Live, below the hero, and only while nothing is followed, put a **"Make Live yours" card**: game chips with a follow toggle each, four to six best-known faces, and a close that stays closed.
- **In context:** when a game chip is picked, "Follow Counter-Strike 2" appears at the end of the chip row, where "Ranking" already sits. After the first follow, show "Their matches now come first" once.
- **Keep the picks** as `/following/add` and the empty Following, without "Skip for now".

## Proposals, ranked by value against effort

1. **Define following a game once (prerequisite).** One rule, say the game's S and A-tier events, shared by Live, alerts and calendar. A game follow alerts only "Starts soon", top tier. _S–M._
2. **Replace the welcome step** with the card above, reusing `Picks`. _S–M._
3. **Following a game, first-class:**
   - "Follow <game>" on the chip row and the game's ranking page;
   - "The whole game" as the first pick card;
   - followed games as chips at the top of Following;
   - a search that names a game shows that game first.

   _M._

4. **A feed per game,** `/ics/game/<id>.ics`, offered beside following a game. Its scope is already handled; only the path changes. _S._
5. **A calendar menu for every platform:**
   - Apple (`webcal:`);
   - Google (`render?cid=`);
   - Outlook (`outlook.live.com/calendar/0/addfromweb?url=`, to verify);
   - Copy link;
   - the line "Google updates subscribed calendars a few times a day."

   _S._

6. **"Add to calendar" on a match:** a single-event `.ics` file and a Google event link, times only so no results leak, plus a quiet "All of <team>'s matches" link to the team feed. _S–M._
7. **Invite sign-up at moments of value, never as a wall.** Use a small sheet that names the reason, not a page.
   - **Calendar on Following:** "One calendar with everything you follow, keeping itself up to date. Needs a free account: just an email." The same sheet offers the feeds that need no account.
   - **Alerts:** show the bell on cards when signed out too; a tap explains why alerts need an account.
   - **After the third follow,** once: "Keep these on every device."
   - **`/sign-in?why=calendar|alerts|sync`** shows the matching line.
   - **Never** at launch, on the follow tap, or twice for the same reason. Never "free forever".

   _M._

8. **Signed-out Settings** shows Alerts and Calendar dimmed, each with one line and a sign-in button. _S._
9. **Alerts:** offer to switch on this device once, after the first follow while signed in. Turn the iPhone Home Screen step into an illustrated sheet. Roster moves stay opt-in. _M._

## Privacy

An account holds an email address and its follows. None of these proposals add personal data: a game is already a follow kind, match `.ics` files and Google links are public, and the account feed keeps its secret, replaceable address.

## New technology

None for proposals 1–9: they use Convex HTTP routes, plain links and the existing web push. Out of scope, and each would need the owner's approval:

- iPhone alerts without the Home Screen step, or Live Activities: a native app.
- Email digests: a mail sender (for example Resend or Cloudflare Email) and a record of consent.
