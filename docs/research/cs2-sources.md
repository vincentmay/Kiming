# CS2 pro match depth: data sources (research of 2026-11-28)

Goal: map names, map scores, round-by-round, per-map player stats, rosters with join/leave dates, prize money by place, and what a placement qualifies for, for a public website that is non-commercial today and may be commercial later.

Legend used below:

- **[ran]**: I called it with curl today and quote the result.
- **[read]**: I read the page today (WebFetch). Quotes come from it.
- **[2nd]**: secondhand (press, search snippets, third parties). Not verified at the source.
- **[assume]**: my inference.

Nothing was signed up for, no terms were accepted, and no key was used. All curl calls used `-A "research-client/1.0"`, one at a time, 2-3 s apart.

---

## TL;DR

| Need                                                          | Best legal source found                                                                                                                                                    | Cost                    |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| Map names + map scores (all tiers)                            | PandaScore "Historical & Post-Match" (from 400 EUR/mo per game), BALLDONTLIE GOAT ($39.99/mo, but third-party rights not cleared)                                          | paid                    |
| Map names + map scores (Majors only)                          | Wikipedia API (CC BY-SA), structured `{{Esports match}}` templates with per-map scores                                                                                     | free                    |
| Round-by-round + per-map player stats                         | Self-parse demos (demoparser2 / awpy, MIT). Legal demo supply for tier 1 is the weak point. BALLDONTLIE GOAT. PandaScore Live plans (rounds endpoint)                      | paid or effort          |
| Tier-2/3 FACEIT-run events (ESL Challenger League cups, ESEA) | FACEIT Data API: per-map score + per-player stats, free key                                                                                                                | free (terms unreadable) |
| Roster history (approximate join/leave)                       | Valve VRS repo: every roster's 5-man lineup per match, so lineup changes can be dated to the match                                                                         | free                    |
| Prize money by place                                          | Valve VRS repo (per-roster winnings by event date, no event names); organiser "Additional Information" posts (Valve rule obliges organisers to publish prize distribution) | free (manual)           |
| What a placement qualifies for                                | Organiser "Additional Information" posts (Valve rule 4.3.2), e.g. ESL pro.eslgaming.com                                                                                    | free (manual)           |

Big changes since earlier assumptions:

- **GRID Open Access is gone**: `grid.gg/open-access/` now 308-redirects to `/plans/`, which says "Every plan on this page is commercial and custom-priced". [ran][read]
- **Bayes Esports is gone**: insolvency 2025, IP bought by GRID (Sept 2025). `bayesesports.com` no longer resolves. [ran][2nd]
- **Abios is now a Kambi sportsbook page**: `abiosgaming.com/rights` 308-redirects to kambi.com turnkey sportsbook. Betting-only. [ran]
- **Liquipedia's MediaWiki API is no longer for reading**: "Use of the API for non-editing purposes is not supported." [read]
- **Hugging Face "CounterQuant CS2" datasets** (HLTV-sourced, claimed CC BY 4.0) now return 401 (removed or private). [ran]
- **Data-rights map 2026** [2nd]: GRID is the exclusive distributor for ESL FACEIT Group (IEM, ESL Pro League; deal July 2025) and lists BLAST Premier and CCT on its CS2 page. Runestone is PGL's official data partner through 2029 (includes the PGL Major Singapore 2026, running now, 25 Nov - 13 Dec 2026) and was StarLadder's partner for the Budapest Major 2025. None sells to small media sites with a public price.

---

## Verified today (ran it)

### 1. Valve regional standings repo: full tree

```
curl -s -A "research-client/1.0" "https://api.github.com/repos/ValveSoftware/counter-strike_regional_standings/git/trees/main?recursive=1"
```

Result: 21,245 entries, not truncated. Top level: `.gitignore`, `data/`, `invitation/`, `live/`, `model/`, `modelfit.png`, `readme.md`.

```
curl -s -A "research-client/1.0" https://api.github.com/repos/ValveSoftware/counter-strike_regional_standings
```

Result: `license: None`, `pushed_at 2026-11-02T17:44:46Z`.

### 2. VRS team detail file (latest live standings)

```
curl -s -A "research-client/1.0" "https://raw.githubusercontent.com/ValveSoftware/counter-strike_regional_standings/main/live/2026/details/2026_11_02/0001--mouz--<roster>.md"
```

Excerpt:

```
Team Name: MOUZ
Roster: PR, Spinx, torzsi, xelex, xertioN
| Match Played | Match ID | Date | Opponent | W/L | Age Weight | Event Weight | Bounty Collected | Opponent Network | LAN Wins | H2H Adj. | Roster |
| 49 | 59 | 2026-10-31 | Vitality | W | ... | PR, Spinx, torzsi, xelex, xertioN |
| 18 | 4700 | 2026-06-14 | FUT | L | ... | Brollan, Spinx, torzsi, xelex, xertioN |
| 14 | 5358 | 2026-05-23 | MIBR | W | ... | jL, Spinx, torzsi, xelex, xertioN |
Top ten winnings for this roster:
| Event Date | Age Weight | Prize Winnings | Scaled Winnings |
| 2026-10-31 | 1.000 | $137,500.00 | $137,500.00 |
_Event data for Regional Standings provided by HLTV.org_
```

So each detail file holds one roster's match list (date, opponent, W/L, exact 5-man lineup per match) and its prize winnings by event date. There are no event names, no map data and no match scores.

### 3. VRS sample dataset (one-off, 2022-08-29 to 2023-08-29)

```
curl -s -A "research-client/1.0" -o vrs_sample.json "https://raw.githubusercontent.com/ValveSoftware/counter-strike_regional_standings/main/data/matchdata_sample_20230829.json"
```

Result: 42.8 MB, `{matches: 7902, events: 1378}`. A match has `matchStartTime, team1Id/Name, team2Id/Name, team1Players[{playerId, nick, country, steamIds}], eventId, maps[{mapName, team1Score, team2Score}], winningTeam`. An event has `eventId, eventName, prizePool, lan, prizeDistribution[{placement, teamId, prize, shared}]`. This is exactly the shape we want, but it is a single 2023 sample (HLTV IDs, HLTV-sourced) and has not been refreshed.

### 4. Valve rules repo

```
curl -s -A "research-client/1.0" "https://api.github.com/repos/ValveSoftware/counter-strike_rules_and_regs/git/trees/main?recursive=1"
```

Files: `major-supplemental-rulebook.md`, `tournament-operation-requirements.md`, `tournament-operation-requirements-exceptions.md`, `tournament-item-submission-guidelines.md`, `Declaration of Conflicts of Interest.pdf`.

Relevant clauses (raw files fetched with curl):

- Major rulebook, Demos: "Confirm that server is recording demos. Demos are to be [delivered to Valve.](#Deliverables)". Section "Server Demos": "Deliver to Valve." Nothing obliges anyone to publish demos.
- Major rulebook, "Match Log Submissions [Major]": servers send logs to a Valve URL (`logaddress_add_http <Valve supplied URL>`). That feed is private.
- Tournament Operation Requirements 4.3.2: organisers must publish "The prize pool and the rules for its distribution", the VRS invite rules and slots. 4.4: "Any published information must be published on a platform that does not allow modification of past posts (e.g., X.com), preserves version history (e.g., Github.com), or it must be preserved on an independent archiving platform".
- Major rulebook "Final Rankings" contains the full 1-32 placement table for Austin 2025 (Major only).

### 5. Steam Web API: CS-related public methods

```
curl -s -A "research-client/1.0" "https://api.steampowered.com/ISteamWebAPIUtil/GetSupportedAPIList/v1/"
```

Result (no key): only `IGCVersion_730 GetServerVersion`. The tournament interface `ICSGOTournaments_730` (GetTournamentLayout etc.) needs a key, so I did not call it.

### 6. FACEIT Data API

```
curl -s -A "research-client/1.0" https://open.faceit.com/data/v4/championships?game=cs2
```

Result: `{"errors":[{"message":"You are not authorized to perform this action.","code":"err_f0","http_status":403}]}`. A key is required. I made this one call without a key to confirm that, and no data came back.

```
curl -s -A "research-client/1.0" -o faceit_swagger.json https://open.faceit.com/data/v4/docs/swagger.json
```

Result: HTTP 200, 277 KB, public spec. `"license": {"name": "Property of FACEIT LTD"}`. Paths include `/championships/{id}/matches`, `/championships/{id}/results`, `/tournaments/{id}/brackets`, `/matches/{match_id}`, `/matches/{match_id}/stats`, `/teams/{id}`, `/players/{id}/history`. `MatchStats.rounds[]` (one per map) holds `round_stats{}` (map, score), `teams[].team_stats{}` and `teams[].players[].player_stats{}`. `Match` has `demo_url`. There is no round-by-round endpoint.

### 7. Demo parser repos (GitHub API)

```
curl -s -A "research-client/1.0" https://api.github.com/repos/<repo>
```

| Repo                            | Stars | Last push  | License |
| ------------------------------- | ----- | ---------- | ------- |
| LaihoE/demoparser (demoparser2) | 747   | 2026-11-24 | MIT     |
| pnxenopoulos/awpy               | 642   | 2026-11-22 | MIT     |
| markus-wa/demoinfocs-golang     | 1078  | 2026-11-23 | MIT     |
| saul/demofile-net               | 187   | 2026-11-16 | MIT     |
| akiver/cs-demo-analyzer         | 126   | 2026-11-27 | MIT     |

### 8. Liquipedia

```
curl -s -A "research-client/1.0" https://liquipedia.net/robots.txt   -> 200 (blocks GPTBot/ClaudeBot etc. entirely; * gets path-level disallows)
curl -s --compressed -A "research-client/1.0" https://liquipedia.net/api   -> HTTP 403
```

### 9. ESL / organiser sites

```
curl -s -A "research-client/1.0" https://pro.eslgaming.com/robots.txt   -> only /wp-admin/ disallowed
curl -s -L --compressed -A "research-client/1.0" https://pro.eslgaming.com/tour/cs/   -> 200, 575 KB WordPress page
curl -s -L --compressed -A "research-client/1.0" https://pro.eslgaming.com/tour/cs/cologne/   -> 200
```

Neither page references any match or bracket JSON host. External hosts were only pro.eslgaming.com, esl.com, a ticket shop, betting sponsors, grid.gg and drive.google.com (PDF rulebooks). `api.eslgaming.com` does not answer (HTTP 000).
`starladder.com/robots.txt` is "Allow: /". The site is a JS app (19 KB shell) with no API host visible. `blast.tv/robots.txt` is "Allow: /", but BLAST's terms forbid copying (already known). `pglesports.com/robots.txt` uses Cloudflare content signals and the homepage shows no bracket data.

### 10. GRID Open Access

```
curl -s -o /dev/null -A "research-client/1.0" -w "%{http_code} -> %{redirect_url}" https://grid.gg/open-access/
```

Result: `308 -> https://grid.gg/plans/`.

### 11. Bayes Esports / Abios

```
nslookup bayesesports.com ; curl -s -A "research-client/1.0" -L https://www.bayesesports.com/   -> no DNS answer, HTTP 000
WebFetch https://abiosgaming.com/rights   -> 308 to https://www.kambi.com/what-we-do/turnkey-sportsbook/esports/
```

### 12. Hugging Face CounterQuant datasets

```
curl -s -A "research-client/1.0" https://huggingface.co/api/datasets/KEDevO/CounterQuant-CS2-Silver   -> 401
```

### 13. Wikipedia API (Majors)

```
curl -s -A "research-client/1.0" "https://en.wikipedia.org/w/api.php?action=parse&page=StarLadder_Budapest_Major_2025&prop=wikitext&section=41&format=json"
```

Excerpt:

```
{{Esports match | match = Grand final | date = December 14 | year = 2025
| team1 = [[Team Vitality|Vitality]] | team1score = 3 | team2 = [[FaZe Clan|FaZe]] | team2score = 1
| map1 = Nuke | map1team1score = 6 | map1team2score = 13
| map2 = Dust II | map2team1score = 13 | map2team2score = 3 ...
```

Section 42 ("Final standings") holds a place / prize table, e.g. `1st {{usd|500,000}} [[Team Vitality]]`, `2nd {{usd|170,000}} [[FaZe Clan]]`, `5th-8th {{usd|45,000}}`. The section list also includes Rosters, Qualification, Map pool and every Swiss round.

---

## 1. Valve

### 1a. Regional standings repo (github.com/ValveSoftware/counter-strike_regional_standings) [ran]

- **What it gives**:
  - `live/<year>/standings_{global,europe,americas,asia}_<YYYY_MM_DD>.md`: monthly in 2026 (Jan 05 ... Nov 02). In 2024 the updates came roughly weekly.
  - `live/<year>/details/<YYYY_MM_DD>/<NNNN>--<team>--<players>.md`: one file per ranked roster, for example `live/2026/details/2026_11_02/0001--mouz--pr-spinx-torzsi-xelex-xertion.md`. Holds every counted match (date, opponent, W/L, lineup) and "Top ten winnings" (event date, prize).
  - `invitation/<year>/standings_*_<date>.md` and `invitation/<year>/details/...`: the official versions used for invites. Rule 1.1 says only these count.
  - `data/matchdata_sample_20230829.json`: the only raw dataset. It has map names, map scores, player Steam IDs and event prize distribution by placement, but it is a one-off 2023 sample.
  - `model/*.js`: the ranking code (data_loader.js, glicko.js, ranking.js, ...).
- **Not in it**: event names in the detail files, map data (after the 2023 sample), match scores, transfer dates.
- **Roster dates**: the per-match "Roster" column lets you date lineup changes to the match. MOUZ, for example: jL until 2026-05-23, Brollan 2026-06-11 to 06-14, PR from 2026-07-21. These are approximate dates (first and last ranked match), not official signing dates. [assume]
- **Access**: public, no key. GitHub raw. Rate limits: GitHub unauthenticated API allows 60 req/h; raw.githubusercontent.com is generous.
- **Terms**: there is no LICENSE file (`license: None`), so default copyright applies to the files. Each detail page says "Event data for Regional Standings provided by HLTV.org". Match facts (who beat whom on a date) are facts. Republishing Valve's markdown verbatim is less safe than deriving facts. [assume]
- **Freshness**: monthly, last push 2026-11-02.
- **Verdict**: **usable now** for roster lineups over time, VRS points and prize totals per roster. Not a source for maps.

### 1b. GOTV / demos of official tournaments

- **Rules** [ran]: the Major rulebook requires demos to be "delivered to Valve". Match logs go to a private Valve URL. No rule requires publishing demos.
- **In-game**: the CS:GO-era Watch tab had a "Majors" section with free Major replays playable only in the demo viewer [2nd: win.gg, CS:GO-era]. I could not confirm a CS2 equivalent with downloadable Major demos today (searches found only Souvenir "Highlight" charms for Austin 2025). [2nd]
- **`steam://` / replay servers**: match-sharing codes and `replayNNN.valve.net/730/<id>.dem.bz2` exist for matchmaking. For Majors they are reachable only through the Steam client and Game Coordinator. There is no public listing. [assume, from known CS:GO behaviour]
- **Valve's Limited Game Tournament License** ([store.steampowered.com/tourney/limited_license](https://store.steampowered.com/tourney/limited_license)) [read]: aimed at organisers, it does not mention demos. "royalty-free, revocable, non-transferable, non-exclusive" (2.1) and "does not include paywalled offerings" (2.1(d)).
- **Verdict**: **not usable** as a systematic source. There is no public Valve demo archive for pro matches.

### 1c. Steam Web API [ran][read]

- Public methods without a key: only `IGCVersion_730/GetServerVersion`. With a free key, `ICSGOTournaments_730/GetTournamentLayout?event=<id>` returns the Pick'Em layout of the current Major: sections or days, groups and team IDs ([Valve dev wiki](https://developer.valvesoftware.com/wiki/Counter-Strike:_Global_Offensive_PickEm_Fantasy_Management), page dated Jan 2024) [2nd]. No maps, rounds or player stats.
- **Key**: free with a Steam account (not obtained).
- **Terms** ([steamcommunity.com/dev/apiterms](https://steamcommunity.com/dev/apiterms)) [read]: "You are limited to one hundred thousand (100,000) calls to the Steam Web API per day." "You may not present the Steam Data ... so that it appears" endorsed by Valve. Nothing forbids commercial use explicitly.
- **Verdict**: **usable now, but only for the Major Pick'Em bracket layout**. Marginal.

## 2. Demo parsing

### Parsers [ran][read]

- **demoparser2** (LaihoE, MIT; `pip install demoparser2`, `npm i @laihoe/demoparser2`, WASM `npm i demoparser2`). Rust core. Gives any game event (kills, damage, round_end, bomb, ...) and any networked player property per tick (team score, `m_numBestOfMaps`, economy, positions). README benchmark: "50 demos containing a mix of (MM, Faceit, HLTV) demos. Total size: 4.6GB": 6.14 s on a 12-core Ryzen 5900X (749 MB/s) and 14.0 s on a 4-core laptop (328 MB/s), for a deaths-only query. A full parse of all ticks is far slower. ([github.com/LaihoE/demoparser](https://github.com/LaihoE/demoparser))
- **awpy** (MIT, Rust core, Python returns Polars frames). Datasets: `rounds` (winner, reason, timings), `kills`, `damages`, `bomb`, `grenades`, `shots`, `stats` ("Player statistics, including KAST, ADR, trades, clutches, and utility"), `round_economy`, `players` (Steam ID, name, team/organization name), `convars`. CLI: `awpy stats match.dem --json`. ([github.com/pnxenopoulos/awpy](https://github.com/pnxenopoulos/awpy))
- **demoinfocs-golang** (MIT, Go, maintained). **demofile-net** (C#, MIT): "a full competitive game (just under 1 hour of game time) in under a second", 353 ms in parallel mode. **cs-demo-analyzer** (akiver, MIT, CLI).
- **What a parsed pro demo yields**: map name, final and per-half score, every round (winner, reason, economy), per-player K/D/A, ADR, KAST, headshots, utility, clutches, and team names as set on the server (`mp_teamname_1/2`). Event, stage and best-of position are not in the demo and must be joined from another source. [read + assume]
- **Sizes and times**: the mixed benchmark averages about 92 MB per demo (4.6 GB / 50). One pro map on Hugging Face was 513 MB [2nd]. A 300 MB demo takes "~20sec on a desktop PC" to parse into events ([healeycodes, Mar 2024](https://healeycodes.com/compressing-cs2-demos)) [read]. Estimate: 150-500 MB per pro map, 1-20 s per map depending on depth. A busy week of tier 1 (about 60 maps) is 10-30 GB to download. [assume]
- **Verdict**: the tooling is **usable now** and free. The bottleneck is a legal demo supply (below).

### Where pro demos can legally come from

- **HLTV**: hosts the demo downloads for almost all pro matches. HLTV forbids scraping (known). Today `hltv.org/terms` returns 403 to automated fetches, so I could not re-read it. HLTV licenses demo access commercially: Refrag announced an "official partnership with HLTV" on 2026-03-13, putting HLTV demos into its paid tiers ([refrag.gg](https://refrag.gg/blog/hltv-demos-now-available-on-refrag)) [read]. Verdict: **usable only with a licence from HLTV** (ask).
- **FACEIT Downloads API**: "requires authentication with an exclusive Access Token that has a Downloads API scope". You apply through a form and "The expected response time for applications is 30 days" ([docs.faceit.com](https://docs.faceit.com/getting-started/Guides/download-api)) [read]. FACEIT made demo API access paid in Feb 2024. Leetify estimated the fee at about EUR 270k/yr for its volume ([dust2.us](https://www.dust2.us/news/45779/leetify-halts-processing-faceit-demos-due-to-expensive-api-changes)) [read, 2nd numbers]. Only covers matches played on FACEIT (tier 2/3, ESEA, ECL cups), not IEM, Pro League, BLAST or PGL LAN. Verdict: **usable if approved and paid**, with the wrong coverage for tier 1.
- **Organisers (ESL, BLAST, PGL, StarLadder, Perfect World)**: I found no organiser that posts demo downloads on its own site. Searches turned up nothing, and the ESL and PGL pages I fetched have no demo links. Demos go to Valve (Majors) and to HLTV. [ran + 2nd]
- **Valve in-game Major replays**: see 1b. Unconfirmed for CS2.

## 3. FACEIT Data API [ran][read]

- **What it gives**: championships (FACEIT-run competitions such as ESL Challenger League cups, ESEA), brackets, matches, `/matches/{id}/stats` (per-map score and per-player stats: kills, deaths, assists, K/R, HS%, ADR and others in a free-form `player_stats` object), team and player pages, and `demo_url`. No round-by-round data. No tier-1 LAN events.
- **Coverage relevance**: ESL Challenger League Season 52 is "a set of 14 short online CS2 cups run by FACEIT" [2nd]. Cup winners feed ECL Regional Finals, whose winners go to ESL Pro League [read on pro.eslgaming.com].
- **Access**: free Server-side API key from the Developer Portal's App Studio. "Using the Data API, you can access all publicly available information on faceit.com" ([docs.faceit.com/docs/data-api](https://docs.faceit.com/docs/data-api/)) [read].
- **Price**: Data API is free (no price shown anywhere). Downloads API (demos) is paid on request.
- **Rate limits**: not published in the docs I could read. The spec lists a 429 response. A community client says keys get "higher rate limits" [2nd].
- **Terms**: **gap**. developers.faceit.com and faceit.com/en/terms return 403 to automated fetches. The swagger declares `"license": {"name": "Property of FACEIT LTD"}`. FACEIT's Organizer Code of Conduct says organisers may "only use Open API" [2nd]. I could not quote any clause on commercial or public display, so it has to be read in a browser before use.
- **Verdict**: **usable now (free key) for FACEIT-hosted tier-2/3 events**, pending a manual read of the developer terms. Not a tier-1 source.

## 4. Aggregators

### PandaScore (current provider)

- **Price** ([pandascore.co/pricing](https://pandascore.co/pricing)) [read], "per videogame per month, excl. tax":
  - "Schedules, Results & Context Data": 0 EUR, 1K req/h.
  - "Historical & Post-Match Data": "From 400€", 10K req/h, "Post-match results and detailed per-game data, computed historical statistics on players and teams".
  - "Live Basic": "From 1000€". Adds "limited team and player scores for LoL and CS" and "a live replay API".
  - "Live Pro": "Contact Us". "play-by-play".
  - Billing is monthly by card, one-month contract, annual -10%. Stats plans are "only available to customers with non betting-related usage".
- **CS fields by plan** ([developers.pandascore.co/docs/plan-reference](https://developers.pandascore.co/docs/plan-reference)) [read]: Historical has per-player and per-team stats per match, tournament and series. Rounds (`GET /csgo/games/{id}/rounds`) come only with Live plans. The fetch summary said "map scores" are not documented explicitly. Per-game map and score come with Historical [2nd, from my earlier knowledge of the `games` object; confirm in a trial].
- **Terms** ([pandascore.co/terms](https://pandascore.co/terms)) [read]: 6.3 "reproduce the data to which it has had access through Subscription but only on its website, for information purposes". 6.4 must show "Source: PandaScore". 6.5 the customer "will immediately cease all use of the PandaScore database" on termination. 7: "€500 penalty ... per day" for continued use after termination. No "last updated" date.
- **Reliability**: good. It is already integrated.
- **Verdict**: **usable if paid**. 400 EUR/mo for CS only is the cleanest upgrade path for map names, map scores and player stats. Data must be dropped on cancellation.

### GRID (grid.gg) [ran][read]

- Open Access is **gone** (redirect to `/plans/`, "Every plan on this page is commercial and custom-priced to the use case"). The footer says: "Use of GRID data is licensed within the scope, territory and term of the relevant agreement."
- CS2 page lists IEM Krakow, IEM Rio, IEM Cologne Major, IEM Atlanta, ESL Pro League, BLAST Premier and CCT. Data: round economy, grenades, positions, kill feed, win probability ([grid.gg/data/games/counter-strike-2](https://grid.gg/data/games/counter-strike-2/)).
- Rights [2nd]: exclusive distributor for ESL FACEIT Group CS2 and Dota 2 (July 2025). Bought Bayes IP (Sept 2025). Elisa Esports through 2027.
- **Price**: not public. **Verdict**: **usable if paid** (enterprise, likely far above hobby budget).

### BALLDONTLIE (cs.balldontlie.io) [read]

- **Endpoints**: Free gets teams, players, tournaments (with `prize_pool`). ALL-STAR ($9.99/mo, 60 req/min) adds team map pool and current rankings. **GOAT ($39.99/mo, 600 req/min)** adds matches, match maps (`team1_score`/`team2_score`), "Match Map Stats (round-by-round)", per-player match and map stats, vetoes and tournament rosters (no join/leave dates). It also has historical VRS snapshots. "Detailed map statistics ... available from 2023 onward." The source is not stated. ([balldontlie.io](https://www.balldontlie.io/) prices, [cs.balldontlie.io](https://cs.balldontlie.io/))
- **Terms** ([balldontlie.io/terms.html](https://www.balldontlie.io/terms.html), updated Oct 20, 2026):
  - §6: "You may use Data you lawfully obtain for any lawful personal or commercial purpose". Caching and storing allowed, "no fixed retention or deletion deadline". No attribution needed. You may not build a substitute data API.
  - §11: "we do not represent that we own or have cleared every third-party intellectual property ... right"; "The permission we give applies only to rights we can grant and is not legal clearance from any third party"; "You are solely responsible for determining and obtaining any third-party rights".
  - §8: data "AS IS", no guarantee of "origin, official status, accuracy".
- **Assessment** [assume]: the field set (HLTV-style ratings, vetoes, VRS) strongly suggests HLTV-derived data. §11 shifts that risk onto you.
- **Verdict**: **usable if paid ($39.99/mo)** from BALLDONTLIE's side, with **unclear upstream rights**. Fine for a hobby site, a legal risk for a commercial one.

### Abios (Kambi) [ran][2nd]

- `abiosgaming.com/rights` redirects to Kambi's turnkey sportsbook esports page. Abios trades CS2 odds across the Kambi network. A Google deal (Apr 2026) is reported [2nd]. No public price, no media or dev tier.
- **Verdict**: **not usable** (betting B2B).

### Bayes Esports [ran][2nd]

- Insolvent in 2025 (Berlin court, Aug 2025). GRID bought its IP (Sept 2025). The domain no longer resolves. Its old free "Esports Directory" (2020) is gone with it.
- **Verdict**: **not usable** (defunct).

### Sportradar esports [2nd]

- No public esports price. A third-party comparison (Feb 2025) says "$5,000+/month", enterprise only. General Sportradar trial keys are 30-90 days and 1,000 calls ([developer.sportradar.com](https://developer.sportradar.com/getting-started/docs/registration)) and are not confirmed for esports.
- **Verdict**: **not usable** at this budget.

### SportsDataIO [2nd]

- The esports page ([sportsdata.io/esports-api](https://sportsdata.io/esports-api)) names LoL and "CS:GO". No CS2-specific confirmation, no public price.
- **Verdict**: **not usable** (unclear coverage, quote only).

### Strafe [2nd]

- No public developer API found. Strafe is a consumer site.
- **Verdict**: **not usable**.

### Oddin.gg [2nd]

- Betting B2B. Data powered by GRID (2023) and Exort official CS2 data. No media product or price found.
- **Verdict**: **not usable**.

### Runestone [2nd]

- PGL's official data partner through 2029 (includes the Singapore Major 2026). StarLadder Budapest Major 2025. Integrity and betting focus. No public API.
- **Verdict**: **not usable**. It would only matter in a direct deal with PGL.

### "EsportsAPI-type" vendors / RapidAPI

- **Cito API** ([citoapi.web.app](https://citoapi.web.app/pandascore-alternative)) [read]: Free gets 500 req/mo, $15/mo Starter, $59/mo Pro. Its own words: "Data is compiled from publicly accessible sources and is not an official or rights-cleared feed." **Not usable** (laundered scraping).
- **CSSkill API** ([csskill.com/api](https://csskill.com/api)) [read]: key required, "100 requests per hour", attribution required, "avoid permanently storing API data", source not stated. It looks player-focused. **Not usable** for pro event depth.
- **RapidAPI**: no CS2 pro-match listing with maps or rounds found. Odds APIs (odds-api.io from GBP 49/mo, OddsPapi) carry map-winner markets, not stats. Apify HLTV scrapers ($5 per 1,000 results) violate HLTV terms. **Not usable**.

## 5. Community

### HLTV

- Known: no API, scraping forbidden. Terms URL: https://www.hltv.org/terms. **Today it returns 403 to automated fetches, so it was not re-read.** HLTV licenses data and demos privately (Refrag, Mar 2026). It is also the upstream of Valve's VRS ("Event data ... provided by HLTV.org").
- **Verdict**: **not usable without a licence**. Asking HLTV for one is a real option, since it has started partnering.

### Liquipedia

- **API Terms of Use** ([liquipedia.net/api-terms-of-use](https://liquipedia.net/api-terms-of-use)) [read]:
  - "Liquipedia content is licensed under CC-BY-SA 3.0."
  - MediaWiki API: "Use of the API for non-editing purposes is not supported."
  - "Automated access to non-API endpoints (i.e., generated HTML pages) is not permitted."
  - Limits: "no more than 1 request per 2 seconds", "action=parse ... 1 request per 30 seconds".
  - LiquipediaDB (the data API) "requires approval" and limits depend on "the rate limit your plan provides". The plans page `liquipedia.net/api` is 403 to curl and WebFetch.
- Known: free LPDB access was refused, only paid Enterprise is offered.
- **Verdict**: **usable if paid (Enterprise)**. The MediaWiki API is now off-limits for read use, and HTML scraping is forbidden.

### Wikipedia (new find) [ran]

- **What it gives**: Major articles (and some big events such as IEM Cologne and Katowice) with structured `{{Esports match}}` templates carrying per-map names and scores for playoff and Swiss matches. Also final standings with prize money by place, rosters, qualification and the map pool.
- **Access**: free, no key, MediaWiki API (`action=parse&prop=wikitext`).
- **Terms**: text is CC BY-SA 4.0. Commercial use is allowed with attribution and share-alike on the adapted text. Raw facts are not copyrightable. Wikimedia asks API clients for a descriptive User-Agent (normally with contact info) and serial requests.
- **Freshness**: volunteer-edited, usually within a day for Majors. Coverage beyond Majors is thin.
- **Verdict**: **usable now for Majors**. A legal, free way to show map names and scores for the most important event, plus prize by place.

### Open datasets

- **Kaggle** [2nd]: CS:GO-era HLTV scrapes (2015-2020, round data). One CS2 HLTV match set (Nov 2023 - Jan 2024). All are HLTV-derived and stale, so redistributing them inherits HLTV's terms problem. The PureSkill CS2 sample is CC BY-NC-SA, matchmaking data, not pro.
- **Hugging Face CounterQuant CS2** (Silver, GoldLite, Demos; claimed CC BY 4.0, sourced from HLTV and Liquipedia) [ran]: now 401, gone.
- **GitHub HLTV scrapers**: they exist (for example `gigobyte/HLTV`), but they breach HLTV's terms when used. **Not usable**.

### Stats sites with APIs

- **Leetify public API** ([guidelines](https://leetify.com/blog/leetify-api-developer-guidelines)) [read]: "you may not store data sent by our API beyond temporary caching", 8 h cache, no "historical records, archives, or datasets". Player and matchmaking data, not pro events. **Not usable**.
- **scope.gg, csstats.gg**: no public API found. **Not usable**.

## 6. Organiser sites

| Organiser                                           | Public JSON for brackets or maps?                                                                                           | Terms                                                                                    | What it is good for                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ESL / IEM / EPL** (pro.eslgaming.com) [ran][read] | None found. WordPress pages, brackets not embedded. The old `api.eslgaming.com` is dead.                                    | Could not read (about.esl.com no DNS, no terms link on the page apart from the imprint). | **"Additional Information" posts** with prize distribution by place and qualification slots, e.g. [ECL S52 Additional Information](https://pro.eslgaming.com/tour/2026/05/esl-challenger-league-season-52-additional-information/): EU cups "1st $4,000, 2nd $2,000, 3rd $1,000"; "Winner of each regional final is invited to the ESL Pro League Season 25". Rulebooks are PDFs on Google Drive. |
| **BLAST**                                           | blast.tv runs on its own API.                                                                                               | Terms forbid copying (known). `blast.tv/terms-of-use` returns 404 today.                 | Not usable.                                                                                                                                                                                                                                                                                                                                                                                       |
| **PGL** [ran]                                       | None. The homepage loads events client-side and only links a privacy policy. robots.txt carries Cloudflare content signals. | No terms link found.                                                                     | Official announcements (prize pool, Valve-required info). Data partner is Runestone.                                                                                                                                                                                                                                                                                                              |
| **StarLadder** [ran]                                | None visible (JS app shell).                                                                                                | Not found.                                                                               | News posts.                                                                                                                                                                                                                                                                                                                                                                                       |
| **Perfect World**                                   | Not checked in depth. Chinese app with in-game GOTV for Majors [2nd].                                                       | n/a                                                                                      | n/a                                                                                                                                                                                                                                                                                                                                                                                               |

**Rule worth using** [ran]: Valve's Tournament Operation Requirements 4.3.2 oblige every Valve-licensed organiser to publish "The prize pool and the rules for its distribution", VRS invite slots and dates. 4.4 requires that publication on an immutable or archived platform. So **prize by place and what a placement qualifies for exist in public, archived organiser posts for every ranked event**. Collecting them is manual (or a small curated file per event), and the facts themselves can be restated. [assume on the legal point]

---

## Gaps (what I could not verify)

- FACEIT developer terms and rate limits (portal and terms pages 403 to bots). A human needs to read them.
- HLTV terms text (403 today).
- Liquipedia LPDB plan prices (403).
- Whether CS2 still offers downloadable Major replays in the Watch tab.
- PandaScore Historical's exact CS fields (map name and score per game): my fetch summary didn't show them. Confirm in a trial or by asking sales.
- ESL website terms (no terms page found).
- Sportradar, SportsDataIO, GRID, Runestone prices (sales-only).

## Recommendation sketch [assume]

1. **Now, free**: keep PandaScore free. Add the Valve VRS repo for lineup history and prize totals. Add Wikipedia for Major map names, map scores and prize by place. Add a small hand-curated file of prize distribution and qualification slots taken from organiser "Additional Information" posts.
2. **Cheap test**: FACEIT Data API (free key) for tier-2 ECL and ESEA map scores and player stats, after reading its terms in a browser.
3. **Paid, clean**: PandaScore Historical (from 400 EUR/mo, CS only) gives maps and player stats with clear terms ("Source: PandaScore", data deleted on cancel).
4. **Paid, cheap, grey**: BALLDONTLIE GOAT ($39.99/mo) gives maps, rounds and player stats, but upstream rights are not cleared (§11).
5. **Round-by-round for tier 1**: only via a paid feed (GRID, PandaScore Live) or a licence for HLTV demos plus self-parsing (awpy or demoparser2). Worth one email to HLTV, given the Refrag precedent.
