# Esports data sources for LoL, Rocket League and Trackmania (Bearing)

Researched 2026-11-28. The site is public and non-commercial today, and may become commercial later.

How sure each claim is:

- **[V] Verified**: I called it today with curl. The command and an excerpt are below.
- **[R] Read**: I read it on the official page or terms (link given). Quotes are verbatim where marked.
- **[S] Search only**: it comes from a search snippet or press, and I could not open the primary page.
- **[A] Assumed**: my inference, not confirmed.

I did not sign up anywhere, accept any terms, use any key, or spend money. All curl calls used `User-Agent: research-client/1.0`, ran one at a time with 3 to 5 s between them, and sent no personal data.

---

## Verified today (ran it)

| #   | Command (abridged)                                                                                                                                                                              | Result                                                                                                                                                                                         | Freshness                                                                                                      |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 1   | `curl -A research-client/1.0 https://zsr.octane.gg/robots.txt`                                                                                                                                  | `curl: (6) Could not resolve host`. `nslookup zsr.octane.gg` → **Non-existent domain**                                                                                                         | The octane.gg API host is gone                                                                                 |
| 2   | `curl -A research-client/1.0 -D - https://octane.gg/`                                                                                                                                           | `HTTP/1.1 302` → `Location: https://domains.atom.com/lpd/name/Octane.gg`                                                                                                                       | **The octane.gg domain is parked and for sale**                                                                |
| 3   | `curl -A research-client/1.0 https://lol.fandom.com/robots.txt`                                                                                                                                 | `HTTP 403`, Cloudflare "Just a moment..." challenge                                                                                                                                            | Fandom HTML is behind a bot challenge. api.php is not (see 4)                                                  |
| 4   | `curl -A research-client/1.0 "https://lol.fandom.com/api.php?action=cargoquery&format=json&tables=RosterChanges&fields=Date_Sort,Player,Team,Direction,Role&order_by=Date_Sort%20DESC&limit=5"` | `HTTP 200` `{"Date Sort":"2026-11-28 00:00:00","Player":"Career","Team":"Hanwha Life Esports","Direction":"Join","Role":"Support"}, {"2026-11-27","BrokenBlade","G2 Esports","Leave","Top"} …` | **Same day.** The off-season roster moves are current                                                          |
| 5   | `…api.php?action=cargoquery&tables=TournamentResults&fields=Event,Date,Place,Team,Prize_USD&where=Place="1" AND Team<>""&order_by=Date DESC&limit=3`                                            | `HTTP 200` `"Esports Series Madrid 2026 Split 2 Tournament 4","2026-11-22","amigas pedrolo"` …                                                                                                 | Latest result is 6 days old. Without the `Team<>""` filter, future placeholder rows dated 2027 come back first |
| 6   | `…api.php?action=query&meta=siteinfo&siprop=rightsinfo&format=json`                                                                                                                             | `{"rightsinfo":{"url":"https://www.fandom.com/licensing","text":"CC BY-SA 3.0"}}`                                                                                                              | –                                                                                                              |
| 7   | `…api.php?action=cargofields&table=RosterChanges` (and `Tenures`, `TournamentResults`, `Tournaments`)                                                                                           | Field lists, see the LoL section                                                                                                                                                               | –                                                                                                              |
| 8   | `…api.php?action=query&prop=revisions&titles=Help:Leaguepedia_API` and `User:Arbolitoloco/Avoiding_cargo_ratelimits`                                                                            | Wikitext (quoted in the LoL section). The rate-limit page was last edited `2026-01-30`                                                                                                         | –                                                                                                              |
| 9   | `curl -A research-client/1.0 https://esports-api.lolesports.com/robots.txt` and `https://feed.lolesports.com/robots.txt`                                                                        | `HTTP 403 {"message":"Missing Authentication Token"}` (AWS API Gateway)                                                                                                                        | The hosts have no robots.txt. I made no API call because it needs a key                                        |
| 10  | `curl -A research-client/1.0 https://trackmania.io/robots.txt`                                                                                                                                  | `User-agent: * / Disallow: /api / Disallow: /api/*`                                                                                                                                            | **I did NOT call the trackmania.io API, because robots.txt disallows it** (see TM section)                     |
| 11  | `curl -A research-client/1.0 https://openplanet.dev/tmio/api` and `https://webservices.openplanet.dev/{,auth/,auth/dedi,auth/service,meet/,meet/competitions}`                                  | `HTTP 200` doc pages (quoted below)                                                                                                                                                            | The rules page says "updated 2 years ago". The auth docs mention April 2026 changes                            |
| 12  | `curl -A research-client/1.0 https://doc.trackmania.com/web/web-services/auth/`                                                                                                                 | `HTTP 200`. The official OAuth docs (api.trackmania.com) cover no competition data                                                                                                             | –                                                                                                              |
| 13  | `curl -A research-client/1.0 https://esports.trackmania.com/`                                                                                                                                   | `curl: (35) schannel … SEC_E_ILLEGAL_MESSAGE` (TLS handshake fails)                                                                                                                            | **The official TM esports site looks dead or misconfigured** (TMWT is paused in 2026)                          |
| 14  | `curl -A research-client/1.0 https://ballchasing.com/robots.txt`                                                                                                                                | `Disallow: /dyn/`, `Disallow: /dl/` only                                                                                                                                                       | –                                                                                                              |
| 15  | `curl -A research-client/1.0 "https://ballchasing.com/doc/api/openapi.json?v=97d8039cb966"`                                                                                                     | `HTTP 200`, 254 KB OpenAPI, `"version": "2026-11"`. Rate-limit table quoted below                                                                                                              | Docs dated 2026-11                                                                                             |
| 16  | `curl -A research-client/1.0 https://ballchasing.com/terms`                                                                                                                                     | `HTTP 200`. "What changed on November 18, 2026 … the API is no longer covered by the ban on scraping"                                                                                          | Terms updated 10 days ago                                                                                      |
| 17  | `curl -A research-client/1.0 https://ballchasing.com/group/rlcs26-open-1-gb8v6hc1xp`                                                                                                            | `HTTP 200` "RLCS26 Open 1 … patreon only … Created by … (2025-11-16 04:21 UTC)"                                                                                                                | Community-made group, no official uploader                                                                     |
| 18  | `curl -A research-client/1.0 https://liquipedia.net/api-terms-of-use`                                                                                                                           | `HTTP 200` (quoted below). `https://liquipedia.net/api` returned `403`                                                                                                                         | –                                                                                                              |
| 19  | `curl -A research-client/1.0 https://gol.gg/robots.txt`                                                                                                                                         | Disallows `/raw/`, `/game/ajax.score.php`, `/summoner/`, `/ranking/` and a few more                                                                                                            | –                                                                                                              |
| 20  | `curl -A research-client/1.0 https://oracleselixir.com/robots.txt`                                                                                                                              | `Content-Signal: search=yes,ai-train=no,use=reference`, `Allow: /` for `*`                                                                                                                     | The site is a JS SPA, so its terms were not readable by fetch                                                  |
| 21  | `curl -A research-client/1.0 https://oracleselixir-downloadable-match-data.s3-us-west-2.amazonaws.com/`                                                                                         | `HTTP 404`                                                                                                                                                                                     | The old public S3 bucket listing is gone. The current download location is unknown                             |
| 22  | `curl -A research-client/1.0 https://www.start.gg/robots.txt`                                                                                                                                   | Disallows `/admin/`, `/developer/`, `*/embed`, `/login` …                                                                                                                                      | The API itself needs a token, so I did not call it                                                             |
| 23  | `curl -A research-client/1.0 https://developer.toornament.com/terms-guidelines`                                                                                                                 | `HTTP 200` (quoted below)                                                                                                                                                                      | –                                                                                                              |
| 24  | `curl -A research-client/1.0 https://rlcs.gg/`                                                                                                                                                  | `Could not resolve host`                                                                                                                                                                       | No official RLCS data domain                                                                                   |

---

## League of Legends

### Riot's official position (2026)

- **GRID is Riot's exclusive official esports data distributor** for LoL and VALORANT. The multi-year deal was announced on 30 Nov 2023 and Riot also took an equity stake. [R/S] https://grid.gg/riot-games-and-grid-announce-exclusive-global-esports-data-partnership/ and https://riotesportsdata.com/en-us/ ("Esports Data powered by Riot Games is the only source of certified match results.")
- **Bayes Esports** was Riot's distributor from 2021. That deal ended in 2024. Bayes filed for insolvency in May 2025 and GRID bought its IP in Sept 2025. GRID also took over the EWC data contract. [S] https://esportsadvocate.net/2025/08/bayes-esports-files-for-insolvency/ and https://www.esports.net/news/bayes-esports-insolvency-leaves-grid-dominant-in-esports-data/
- **NEW: Riot Games Open Access (powered by GRID)** launched on 12 to 17 Nov 2026, so it is about two weeks old. [R]
  - Gives: the Central Data Feed and the Series State API (including Loopfeed) for LoL Esports and VALORANT. "Live series data arrives on a five-minute delay." "The 2026 World Championship is the first event available through the portal", so the league and historical depth beyond Worlds 2026 is **unknown**. Sources: https://grid.gg/riot-open-access/, https://www.invenglobal.com/articles/28744/…, https://lolesports.com/news/build-with-official-league-of-legends-esports-data
  - Access: self-serve account and API key at https://riot.grid.gg/register. Eligibility: "Students, academics, hobbyist developers and early-stage projects".
  - Price: free. Commercial use needs a custom-priced GRID licence (sales@grid.gg). No public price.
  - Terms: "Non-commercial use: learning and experimentation", "No betting or gambling use", "Open Access is for non-commercial use". **Public display and redistribution rights are not stated anywhere I could read.** GRID's own ToS page currently reads "[PLACEHOLDER: Terms of Service - see spec §11]" [R] (https://grid.gg/legal/terms-of-service/). GRID's earlier hackathon data terms (Dec 2025) prohibited to "copy, download, scrape, export, redistribute, or publish GRID Data (raw or derivative)" [S]. Whether a public fan site may show Open Access data is **open, so ask GRID in writing.**
  - Rate limits: not published (the docs at docs.grid.gg are a JS app and were not readable).
  - Verdict: **the only legitimate path to official LoL data. Promising for a non-commercial site, but display rights are unconfirmed, and it becomes "if paid (custom quote)" once Bearing is commercial.** Worth registering for (the owner's decision) and asking GRID's Discord about public display.
- **Riot developer policies** (last updated 29 May 2025) say nothing about esports data. They require a free tier ("You must have a free tier of access for players, which may include advertising") and the legal boilerplate. They cover the Riot Games API (solo-queue data), not esports. [R] https://developer.riotgames.com/policies/general. The API Terms (2013 text) need "Riot's prior written approval" before you "charge for access to Game Information through a website". [R] https://developer.riotgames.com/terms
- **Riot Terms of Service** (last modified 1 Dec 2024) define "Riot Services" as "our games, apps, websites and other services". §7.1(12) forbids "Accessing or attempting to access areas of the Riot Services that are not made available to the public". §7.1(17) forbids "Using the Riot Services for any business purpose without our express written consent". §3.2 says Riot owns "all data and content … made available in or through the Riot Services". [R] https://www.riotgames.com/en/terms-of-service

### lolesports.com internal API (esports-api.lolesports.com, feed.lolesports.com/livestats)

- Gives: schedule, events, live game windows and frames. Bearing already uses it.
- Access: a static key that the website sends. [V] Without it you get `403 Missing Authentication Token`.
- Terms: **no published API terms exist.** I found no developer page for it, and Riot's new news post points developers to GRID instead [R]. It falls under the Riot ToS clauses above. Using a key lifted from the site is arguably "areas … not made available to the public" and, if commercial, a "business purpose without … consent" [A].
- Reliability: undocumented and can change without notice.
- Verdict: **workable today but legally grey. Not usable once commercial.** Plan to replace it with GRID Open Access, or keep it as a fallback.

### Leaguepedia (lol.fandom.com) Cargo API

- Gives (fields verified today [V]):
  - **RosterChanges**: Date_Sort, Player, Direction (Join/Leave), Team, Role, RolesIngame/RolesStaff, Status, Source (news link), Tournaments, NewsId, RosterChangeId. Same-day fresh (today's row is HLE + Career).
  - **Tenures**: Player, Team, DateJoin, DateLeave, Duration, ContractEnd, NextTeam, NextIsRetired, IsCurrent. Ready-made career history.
  - **TournamentResults**: Event, Tier, Date, Place, Team, Prize, Prize_USD, Prize_Euro, TotalPrize, Qualified, LastOpponent_Markup, LastOutcome, OverviewPage.
  - **Tournaments**: Prizepool, Currency, DateStart/Date, League, Region, Organizer, TournamentLevel, IsQualifier, IsPlayoffs, IsOfficial, Year, Split. This is the "prize pool table".
  - Bearing already uses ScoreboardGames and ScoreboardPlayers.
- Access: no key needed for reads. **But** the Help:Leaguepedia API page now says, in red: "If you want to make cargo queries through the API, it is really important to log in with a Bot Password and have your email address confirmed first, as Fandom added ratelimits that make it practically impossible to execute queries while logged out." [V, wikitext read today] The workaround page dates from 2026-01-30. At my low volume (about 8 calls), logged-out queries all returned 200 [V].
- Price: free.
- Rate limits: none published. Fandom throttles logged-out Cargo [R]. A bot password needs a Fandom account with a confirmed email (the owner's decision).
- Terms: "This is not an official Riot resource … the API is made available without guarantee of stability or accuracy", "Our API is made available as a courtesy." [V] Content licence: **CC BY-SA 3.0** [V, siteinfo], and commercial reuse is allowed with attribution and share-alike (https://www.fandom.com/licensing [S]). Fandom's own ToU page returned 403 to curl and 402 to WebFetch, so I could not read it in full. Row IDs are not stable keys.
- Reliability: excellent freshness (same day). Risks: Fandom rate limits, and the Cloudflare challenge on HTML.
- Verdict: **usable now, also commercially** (CC BY-SA with attribution plus a share-alike notice on derived text) [A on how share-alike applies to factual tables]. **Add RosterChanges and Tenures. Set up a bot password to avoid logged-out throttling.**

### Oracle's Elixir

- Gives: historically, yearly CSVs of per-game, per-player pro stats.
- Access/terms: the site is a JS SPA and I could not read its terms or downloads page. The old S3 bucket now returns 404 [V]. robots.txt sets `ai-train=no, use=reference` [V]. **The licence for the downloads is not verified.**
- Verdict: **not usable until the terms are confirmed.** Bearing would not need it anyway because Leaguepedia covers the same ground with a clear licence.

### gol.gg (Games of Legends)

- Gives: per-game stats pages. No API, and it disallows `/raw/` and `ajax.score.php` [V]. No data licence found.
- Verdict: **not usable** (scraping only, no permission).

### PandaScore paid tiers

- Plans [R] https://www.pandascore.co/pricing: Fixtures 0 € (1,000 req/h). "Historical & Post-Match" **from 400 €/month per game** (10,000 req/h). "Live Basic" from 1,000 €/month. "Live Pro" on request. Annual plans get 10% off.
- Terms [R] https://www.pandascore.co/terms-and-condition: §6.3 allows you to "reproduce the data … only on its website, for information purposes". §6.4 requires the credit "**Source: PandaScore**" on any medium that reproduces the data, and the customer is "not in any way authorised to distribute, communicate or reproduce the raw data". §6.5 says that on termination you "immediately cease all use of … all the data it has had access to", which means **you cannot keep a cached history after leaving.** You may charge your users only if PandaScore data is not "the true purpose" of the payment.
- Verdict: free tier **usable now (check that "Source: PandaScore" is shown)**. Paid tiers are not worth it for LoL because Leaguepedia and lolesports give game detail for free.

### Liquipedia LoL

Same as for the other games (see the RL section). Not usable.

**LoL bottom line:** the only official, documented route is **GRID Open Access**. It is free and non-commercial, display rights are unclear, and a commercial licence is custom-priced. The best licensed free source remains **Leaguepedia (CC BY-SA)**.

---

## Rocket League

### Who runs RLCS

- **BLAST operates RLCS** for Psyonix/Epic (2025 and 2026 seasons). The Boston Major (Feb 2026, won by Gentle Mates) and the Paris Major (Apr 2026, won by Karmine Corp) were BLAST events [S]. **RLCS 2027 restructures** into a partner-club "Club Championship". The Kickoff runs **9 to 13 Dec 2026 at Copper Box, London** with 20 invited clubs plus open qualifiers [S] (https://rg.org/news/esports/rlcs-2027-club-championship-…, https://www.sheepesports.com/…rlcs-2027…). Reports say RL moves to UE6 in spring 2027, possibly with a pause [S].

### start.gg GraphQL API

- RLCS data there: the **RLCS 2026 online Opens ran on start.gg** (hub `start.gg/hub/rlcs-2026`, league `rocket-league-championship-series-2026`, plus NA/EU/APAC/SSA Opens and 2v2 and 1v1 hubs) [S]. The LAN Majors and Worlds appear to be BLAST-run and are **probably not** on start.gg [A]. I could not check this without a token. Whether the RLCS 2027 open qualifiers will use start.gg is unknown [S: "still unclear whether this online period will feature Open Qualifiers"].
- Data available: brackets, sets, game-by-game winners and, where the organiser reports them, game scores. No goals or player stats [A, based on the start.gg data model].
- Access: free personal token (needs a start.gg account). Tokens expire after 1 year [S].
- Rate limits [R] https://developer.start.gg/docs/rate-limits: "You may not average more than 80 requests per 60 seconds." "maximum of 1000 objects per request".
- Terms: https://www.start.gg/about/apitos is a JS page I could not render, so I have **snippets only** [S]: "limited, non-exclusive, non-assignable, non-transferable, revocable license to use the APIs to develop, test, and support your application or website". The prohibited list includes using API data "for advertising or marketing, including targeting or serving ads". The version I saw was dated 14 Feb 2025. **Read the full text before monetising with ads.**
- Verdict: **usable now (free token) for RLCS Open brackets and series/game results. Ads may conflict with the terms.**

### ballchasing.com API

- Gives: replay-level stats (goals, shots, saves, boost, positioning, per player) for any uploaded replay, grouped into "groups". RLCS coverage is **community-uploaded**: for example "RLCS26 Open 1" (created 2025-11-16, "patreon only") [V]. There is no official RLCS uploader, and since RLCS players use pooled generic Steam accounts, identities need mapping [V, from the group page text].
- Access: an API key from a ballchasing account (Steam/Epic login) [A]. Free.
- Rate limits [V, openapi.json 2026-11]: "All others | 2 calls/second, 500 to 1000/hour". Gold patrons 1,000 to 2,000/h. Diamond 2,000 to 5,000/h. Champion 8/s. GC/Legend 16/s. "Organisation and bot accounts (approved by hand) | 16 calls/second". New in Nov 2026: a daily limit on downloading other users' replay files.
- Terms [V, https://ballchasing.com/terms, changed 18 Nov 2026]: API use "within its documented limits, with a key belonging to an account you control" is allowed. You must not "combine accounts, keys or coordinated downloads to get around an allowance". Scraping the site is banned except through the API. "We do not own any data … that you submit", meaning uploaders own the replays. **No clause on commercial use or attribution.**
- Reliability: one maintainer, who asks for Patreon support. Coverage depends on who uploads.
- Verdict: **usable now for goals and player stats on RLCS games that someone uploaded.** Coverage is patchy, and mapping replays to series takes work. Ask the maintainer before any commercial use.

### octane.gg

- **Dead.** The API host `zsr.octane.gg` gives NXDOMAIN, and `octane.gg` redirects to a domain-for-sale page (Atom) [V]. Verdict: **not usable.**

### BLAST (blast.tv / api.blast.tv)

- BLAST Terms of Use (last updated 19 Jun 2024) [R] https://blast.tv/privacy-policy (yes, the ToU sits at that URL): §2 permitted use is "for watching streaming video". §3 forbids you to "copy or exploit any part of the Website or the content it contains". §2 claims "database rights". blast.tv also shows RL player stats "Aggregated stats from uploaded replays" [S].
- Verdict: **not usable** without a licence (contact BLAST). BLAST works with GRID for other titles, but GRID lists **no Rocket League coverage** [R] https://grid.gg/open-access/.

### Psyonix / Epic official data

- The only official interface is the **Rocket League Stats API**: a _local_ in-match socket for broadcast HUDs that you enable through `DefaultStatsAPI.ini`. It is not a results API [S] https://www.rocketleague.com/en/developer/stats-api (that page returned 403 to curl). A promised public API never shipped [S, Epic dev forums].
- Verdict: **no official esports data source exists.**

### PandaScore (RL)

- Free fixtures tier covers RL series and brackets (Bearing already uses it). Per-game scores need "Historical & Post-Match", **from 400 €/month** [R]. Whether that includes goals or players for RL is **unverified**. Same terms as LoL ("Source: PandaScore", purge on termination).
- Verdict: **if paid**, and only after confirming RL game-level fields with sales.

### Liquipedia (RL and all games)

- [V] https://liquipedia.net/api-terms-of-use: "The MediaWiki API is designed for users who are creating / editing pages … Use of the API for non-editing purposes is not supported - please see our data API". "Automated access to non-API endpoints (i.e., generated HTML pages) is not permitted." LiquipediaDB access is "Upon approved request", and the free request was already refused, so paid Enterprise is the only option. The content licence is CC BY-SA 3.0.
- Verdict: **not usable** (no sanctioned free machine access). Third-party price claims for LPDB plans ($49/$199) are unverified [S].

### Other

- **ShiftRLE** (shiftrle.gg): a human-curated RL roster-move news site. No API [S]. Use it for links only.
- **Esports Earnings API**: free key (needs an account), "at most once per second". Gives tournaments, placements and prize money, including for RL and TM. Its "Development Area Terms of Use" were not readable [R] https://www.esportsearnings.com/apidocs. Possibly usable for prize-pool history, with the terms still to be confirmed.

**RL bottom line:** no official or licensed source has goals. The realistic stack is **start.gg (Opens: brackets and game results) + ballchasing (goals and player stats where uploaded) + PandaScore free (fixtures for Majors)**. The 2027 format change (club league, possible UE6 pause) adds uncertainty.

---

## Trackmania

### The 2026 pro scene [R] https://www.trackmania.com/news/8950 (26 Jan 2026)

- "In 2026, the Trackmania World Tour will take a break" to focus on the **Esports World Cup** (Riyadh, Aug 2026, 32 players, $500k, won by Gwen/AG.AL) and the **Esports Nations Cup** (19 to 22 Nov 2026, 16 players, $250k).
- Qualification ran through the in-game **Elite Cup**: "10 Cups of the Week (COTW) on Black Tracks during the Winter and Spring seasons".
- TMGL is not mentioned (it ended before TMWT). Community events get Ubisoft support but need a licence. TMWT 2025 (2v2) ran on **Toornament** [R] https://blog.toornament.com/?p=10401.
- No announcement for 2027 found [S].
- Results are published on: Liquipedia Trackmania, the EWC site (esportsworldcup.com news), trackmania.com news, and in-game/Nadeo data for COTD/COTW. The official esports.trackmania.com failed TLS today [V]. **There is no structured, licensed public results feed for the big LAN events.**

### Nadeo game APIs (Core, Live, Meet), documented by Openplanet

- Gives (Meet API): competitions, competition leaderboards, participants, rounds, teams, **current COTD**, **official cups**, club competitions, matches, matchmaking, Super Royal [V, the docs index]. This covers COTD and COTW (and therefore the Elite Cup qualifiers) and any event run in Nadeo's competition tool. Whether EWC/ENC LAN events were run in it is **unknown** [A].
- Access [V]: since **April 2026** the Ubisoft-ticket flow "stopped working, and Nadeo implemented the service account flow as a permanent replacement". You create a **service account** (bound to a Ubisoft account, one per account) or a **dedicated-server account** on trackmania.com, then call `POST https://prod.trackmania.core.nadeo.online/v2/authentication/token/basic` with `{"audience":"NadeoLiveServices"}` (Meet is at `meet.trackmania.nadeo.club`). Openplanet's advice: "it's recommended to create a separate Ubisoft account", because bans affect the linked account.
- Rate limits [V]: "There are no official rate limits, but Nadeo developers have said in the past that the upper limit of acceptable usage is at about two requests/second for short-term bursts."
- Required User-Agent [V]: "includes what your project is, who you are (your name or some username/handle), and how to contact you (your email address)". Example: `My awesome leaderboard / @miss / miss@example.com`. Bearing would need a project contact address, not a personal one.
- Terms: **Nadeo publishes no terms for these game APIs.** The docs are community-written: "not affiliated with or endorsed by Nadeo or Ubisoft". The Ubisoft Terms of Use (updated 26 Jan 2026) grant a "revocable right and license to use the Services and access the Content, for your entertainment, **non-commercial use**" and prohibit AI training [S] https://www.ubisoft.com/legal/documents/termsofuse/en-US. Nadeo "can and will ban your accounts/IPs" for disruptive use [V].
- The official, documented **OAuth API** (api.trackmania.com, registration via Ubisoft login) is the only API Nadeo documents itself [V] https://doc.trackmania.com/web/web-services/auth/. It covers account and display-name lookups, clubs and favourites. **No competition data.**
- Verdict: **usable now for non-commercial use** (COTD/COTW/Elite Cup results, ranked) once the owner creates a separate Ubisoft account and service account. It is tolerated, not licensed. **Commercial use is not covered**, so you would need to ask Nadeo (contact@nadeo.com).

### trackmania.io API

- Rules [V] https://openplanet.dev/tmio/api: "Yes, you are allowed to use the Trackmania.io private API". "The API is unsupported … undocumented". "Use a proper user agent header that describes your project or purpose … If you pretend to be a browser, you will be blocked." "please credit us for your data, preferably using the line **Powered by Trackmania.io**." "rate limit of **40 requests per minute**". An API key for 150/min is available on request. Banned: leaderboard-rank-lookup apps and "24/7 monitoring … at most 1 request per minute".
- **But robots.txt disallows `/api`** [V], so I did not call it. The robots rule probably targets crawlers, while the rules page explicitly permits API clients [A]. Ask Miss (Discord) to confirm before use.
- Gives: COTD results, competitions (including community cups), clubs, players, TOTD [A, from the API's known shape].
- Commercial: not addressed. Upstream it is Nadeo data, so the same non-commercial Ubisoft limits apply [A].
- Verdict: **usable now (non-commercial) with credit**, after confirming the robots/API question. It is simpler than running your own Nadeo auth, but unsupported.

### Toornament (TMWT 2025 and community events)

- [V] https://developer.toornament.com/terms-guidelines: "Access to the Toornament API will be granted to customers who have chosen an API plan." It is "licensed … for a **non-commercial use**". The old public Viewer API is marked "Deprecated". The new API needs an API key plus OAuth.
- Verdict: **not usable** without a paid API plan, and TMWT is paused anyway.

### Others

- Liquipedia Trackmania: not usable (see the RL section).
- PandaScore: **no Trackmania coverage** [R, pricing page game list].
- GRID: no Trackmania coverage [R]. GRID does hold the EWC data contract, but that is for betting and media [S].
- Esports Earnings API: prize-money results for TM events, terms unread (see RL).

**TM bottom line:** the data exists only in Nadeo's game APIs (tolerated, non-commercial, needs a Ubisoft service account) and in trackmania.io (credit required, 40 req/min, robots conflict). The marquee 2026 events (EWC, ENC) have **no structured feed**. Their results live on Liquipedia and in EWC news, so they would need manual entry or a licence. With TMWT paused, the regular pro calendar is thin: COTD/COTW/Elite Cup plus community events.

---

## Summary verdict table

| Source                  | Game    | Verdict                                                                        |
| ----------------------- | ------- | ------------------------------------------------------------------------------ |
| GRID / Riot Open Access | LoL     | **Usable now if display is allowed (ask)**, non-commercial. Custom price later |
| lolesports internal API | LoL     | Grey, usable today. Not for commercial                                         |
| Leaguepedia Cargo       | LoL     | **Usable now, also commercial** (CC BY-SA). Use a bot password                 |
| Oracle's Elixir         | LoL     | Not usable (terms unknown)                                                     |
| gol.gg                  | LoL     | Not usable                                                                     |
| PandaScore free / paid  | LoL, RL | Free usable with "Source: PandaScore". Paid from 400 €/mo/game                 |
| start.gg                | RL      | **Usable now** (token). Check the ads clause                                   |
| ballchasing             | RL      | **Usable now**, patchy coverage. Ask before commercial use                     |
| octane.gg               | RL      | Dead (domain for sale)                                                         |
| BLAST                   | RL      | Not usable without a licence                                                   |
| Psyonix Stats API       | RL      | Not a results source                                                           |
| Liquipedia (all)        | all     | Not usable (LPDB approval refused, MediaWiki API editing-only)                 |
| Nadeo Meet API          | TM      | **Usable now, non-commercial** (service account)                               |
| trackmania.io           | TM      | Usable non-commercial with credit. Confirm the robots rule                     |
| Toornament              | TM      | Not usable (paid plan)                                                         |
| Esports Earnings        | all     | Maybe, for prize money (terms unread)                                          |
