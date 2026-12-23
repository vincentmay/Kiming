# More games: which, in what order, from where

Written 2026-11-30. Research only: nothing was built, nothing was run against Kiming's Convex
deployments. Tags: **[read]** from the page linked, **[ran]** checked by a request from here,
**[assume]** an estimate, **[unverified]** to check before building. Viewer figures are Esports
Charts' (they exclude Chinese platforms); escharts.com refuses automated readers, so they come
from its tournament pages as search results quote them, or from outlets citing it.

## Recommendation

**Add now, in this order:**

1. **Valorant.** The largest team game Kiming lacks with a Western scene (Champions 2026 final:
   1.49 M peak). PandaScore's free plan names it as one of its four major titles. Riot's
   official data comes through GRID Open Access, whose key Kiming already holds. Five against
   five, best-of-three maps: the CS2 rating model applies unchanged.
2. **Dota 2.** The International 2026 peaked at 1.79 M. Also a PandaScore major title, and
   it has the deepest free source of any game: OpenDota gives every professional map since
   about 2012 with draft and player lines, with no key. Best-of-two group series mean draws,
   which Kiming's per-map Bradley–Terry already handles.
3. **Rainbow Six Siege.** A smaller audience (Six Invitational 2025: about 380 k), but mostly
   European, North and South American. PandaScore's free fixtures cover it. Kiming adds it with
   one `PANDA_GAMES` entry and no second source; there is no free source for more.

**Later, in this order:** Street Fighter 6 and Tekken 8 (start.gg, already in use), Call of
Duty, Overwatch, StarCraft II, Mobile Legends, EA FC.

**No:** PUBG, PUBG Mobile, Apex Legends and Fortnite (battle royale), Honor of Kings, Marvel
Rivals, Deadlock and Wild Rift (reasons below).

**The real limit is PandaScore's 1,000 requests an hour, not Convex.** The jobs' planned
ceilings already add up to about 950 (`apps/web/convex/pandascore.ts`), and since version 2.63.0
free tokens are also held to 60 a minute [read]. Each game costs about 80 requests an hour for
tiers S–B and 25–30 for C–D. Three new games therefore need the history job to give way, which
it already does below 250 requests left. That slows the backfill. Alternatively, follow five
editions per new game instead of ten and leave out their tiers C–D at first.

## Comparison

| Game                  | Format                     | Peak viewers                                                         | Western scene                 | PandaScore free                                                                        | Other free source               | Ratings fit                      | Effort beyond a `PANDA_GAMES` entry                               | Series a year [assume] |
| --------------------- | -------------------------- | -------------------------------------------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------- | ------------------------------- | -------------------------------- | ----------------------------------------------------------------- | ---------------------- |
| **Valorant**          | 5v5, Bo3/Bo5 maps          | 1.49 M (Champions 2026); 1.47 M (2025); 185 M Twitch hours 2025, 4th | Strong: VCT Americas and EMEA | Yes, a major title: `/valorant/matches/*`, teams, players, leagues, tournaments [read] | GRID Open Access (key held)     | As CS2, per map                  | GRID adapter for Valorant (reuse `grid.ts`), rounds-per-map score | 5,000–9,000            |
| **Dota 2**            | 5v5, Bo1/2/3/5             | 1.79 M (TI 2026); 1.78 M (TI 2025); 213 M Twitch hours, 3rd          | Strong in Europe              | Yes, a major title [read]                                                              | OpenDota, no key; Steam Web API | Per map; Bo2 draws handled       | OpenDota enricher, matched by teams and day like Leaguepedia      | 3,000–6,000            |
| **Rainbow Six Siege** | 5v5, Bo1/Bo3 maps          | ~380 k (Six Invitational 2025); 35 M Twitch hours, 5th               | Strong: EU, NA, BR            | Fixtures (`/r6siege/`) [read]                                                          | None                            | Per map                          | UI only                                                           | 2,000–3,500            |
| SF6, Tekken 8         | 1v1, double elimination    | 320 k (Evo 2025 SF6); 185 k (EVO Japan 2025 Tekken)                  | Strong: US, EU, JP            | No                                                                                     | start.gg (in use)               | Players, as chess without draws  | Solo discipline, cut to premier events' top 64                    | 3,000–5,000 sets       |
| Call of Duty          | 4v4, Bo5 maps, three modes | 354 k (CDL Champs 2025)                                              | NA only                       | Fixtures (`/codmw/`)                                                                   | None                            | 12-team closed league: few links | UI and modes                                                      | 500–1,000              |
| Overwatch             | 5v5, Bo5 maps              | 244 k (OWCS Midseason 2026)                                          | Moderate; KR/JP strong        | Fixtures (`/ow/`)                                                                      | None                            | Per map                          | UI only                                                           | 1,000–2,000            |
| StarCraft II          | 1v1, Bo3–Bo7               | Low; no firm 2025 figure found                                       | Small, EU/KR                  | Fixtures (`/starcraft-2/`)                                                             | Aligulac (key by email)         | Ideal (Aligulac rates already)   | Solo discipline                                                   | 3,000+                 |
| Mobile Legends        | 5v5, Bo3–Bo7               | 4.13 M (M6)                                                          | Almost none (SEA)             | Fixtures (`/mlbb/`)                                                                    | None                            | Per game                         | UI only                                                           | 2,000–4,000            |
| EA FC                 | 1v1                        | Low                                                                  | Small                         | Fixtures (`/fifa/`)                                                                    | None                            | Players                          | Solo discipline                                                   | unknown                |
| PUBG / PUBG Mobile    | Battle royale              | 1.39 M (PUBG Mobile, mobile-led)                                     | PC: small                     | `/pubg/` fixtures                                                                      | PUBG's own API                  | **No**: lobby points             | —                                                                 | —                      |
| Apex Legends          | Battle royale              | 540 k (ALGS Champs, Jan 2025)                                        | Yes                           | No                                                                                     | None                            | **No**                           | —                                                                 | —                      |
| Fortnite              | Battle royale              | 948 k (FNCS 2025)                                                    | Yes                           | No                                                                                     | No public competitive API       | **No**                           | —                                                                 | —                      |
| Honor of Kings        | 5v5                        | 653 k (HoK World Cup 2025), China not counted                        | Almost none                   | `/kog/`                                                                                | None                            | Yes                              | —                                                                 | —                      |
| Marvel Rivals         | 6v6                        | 78–85 k (Ignite 2025)                                                | Some                          | No                                                                                     | Only Liquipedia (refused)       | —                                | —                                                                 | —                      |
| Deadlock              | 6v6                        | No pro circuit                                                       | —                             | No                                                                                     | None                            | —                                | —                                                                 | —                      |

PandaScore's free game list comes from three pages. The [plan reference](https://developers.pandascore.co/docs/plan-reference.md)
lists CS, League, Dota 2 and Valorant with their free endpoints. The [pricing page](https://pandascore.co/pricing)
shows "Fixtures included for free" for MLBB, SC2, SC:BW, Wild Rift, Rocket League, R6, Overwatch,
King of Glory, EA FC and Call of Duty. The [API index](https://developers.pandascore.co/llms.txt)
marks those other games' endpoints as open to all customers [read]. On every game the free plan
lacks map names, per-game statistics and live frames. Rocket League already runs this way.
No token was available outside Convex, so the series counts above are estimates.

## Sources and terms

| Source                                                     | Games                         | Terms                                                                                                                                                                                                                                   | Limits                                                                                                                     |
| ---------------------------------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| [PandaScore](https://pandascore.co/terms) free             | All above marked "Fixtures"   | Non-betting; shown only on Kiming's own site; "Source: PandaScore" on each page (already followed, DATA-SOURCES)                                                                                                                        | 1,000/hour, 60/minute [read: [changelog 2.63.0](https://developers.pandascore.co/changelog/updated-free-tier-rate-limits)] |
| [GRID Riot Open Access](https://grid.gg/riot-open-access/) | Valorant (and League, in use) | "Two titles. One key"; non-commercial; no betting; no AI training; no raw or bulk re-serving; credit "Official Riot Esports Data powered by GRID" with Riot's notice ([terms PDF](https://cdn.grid.gg/gridgg/terms_and_conditions.pdf)) | 5-minute delay; ~120 requests per series per hour; no file download or event stream                                        |
| [OpenDota](https://docs.opendota.com/)                     | Dota 2                        | No terms page found beyond the API page; code MIT; the data is Valve's match data. Credit it as a courtesy. Paid key only above the free calls                                                                                          | No key: 60/minute, 3,000/day [ran: `X-Rate-Limit-Remaining-Day: 2999`]                                                     |
| [Steam Web API](https://steamcommunity.com/dev/apiterms)   | Dota 2 (fallback)             | Free key; Valve name, logo and link allowed; tell users what is stored and where                                                                                                                                                        | 100,000 calls/day [read]                                                                                                   |
| [STRATZ](https://stratz.com/api)                           | Dota 2                        | Its pages refuse automated readers; terms not read                                                                                                                                                                                      | not read                                                                                                                   |
| [start.gg](https://www.start.gg/about/apitos)              | SF6, Tekken 8 (RL in use)     | Licence to build an app; no reselling or redistribution of API data; credit start.gg                                                                                                                                                    | 80 requests/minute, 1,000 objects a request ([rate limits](https://developer.start.gg/docs/rate-limits))                   |
| Aligulac                                                   | StarCraft II                  | Key by email to the maintainer; a database dump is offered for heavy use; the about page refused automated readers                                                                                                                      | not read                                                                                                                   |

**Riot's Valorant feed is not like lolesports'.** valorantesports.com is now a Next.js site that
renders its data on the server through a private GraphQL endpoint. Its scripts name no public
schedule or `livestats` address, and the old `esports-api.service.valorantesports.com` answers
403 [ran]. The lolesports approach (the site's own key plus an open live feed) has no Valorant
equivalent. GRID Open Access is the official and better route. Which Valorant tiers it holds
(VCT only, or also Challengers and Game Changers) and whether its Series State has players'
lines for Valorant is **[unverified]**. Check it with Kiming's key in Central Data:
`tournaments(filter: {title: VALORANT})`.

## Cost on Convex [assume]

Per series over its life: about 5–8 writes (listed, times moved, live scores, final, `results`
row, line-ups), and only what changed, thanks to `digests`. The three games now add about
10,000–18,000 series a year, which is under 150,000 writes a year or about 12,000 a month,
around 1% of the free plan's million calls. The heavier cost is reads:

- **Daily ratings recompute.** It reads all of `results`, about 280 B a row
  (HISTORY-FREE-TIER). Two years of three more games add about 25,000 rows, about 7 MB a day or
  0.2 GB a month of I/O. On pay-as-you-go that is about $0.05 a month, and it disappears with the
  incremental ratings of HISTORY-PLAN phase 0.
- **The snapshot** (`/data/world.json`) grows with sixty days of matches, about 40–60% more.
  Keep the new games' tiers C–D out of it, as with Trackmania's night cups.
- **Live refresh** costs one PandaScore request per running match. Valorant and Dota 2 run
  mostly in European and Asian evenings and overlap CS2.

## What each recommended game takes

**Valorant**

1. Add `{ slug: "valorant", videogame: "valorant", discipline: "valorant" }` to `PANDA_GAMES`.
   Extend `DisciplineId` (`packages/domain/src/model.ts`) and `convex/lib/validators.ts`. Add the
   game's mark, colour and tier labels: about 35 files name a game today.
2. Check on the free token that `/valorant/series/past` and the `games` of each match (map
   winners) answer **[unverified]**. The plan reference lists `/csgo/series` but not
   `/valorant/series`. The generic `/series?filter[videogame]=` is the fallback.
3. Draw the score like CS2: maps, with round scores where GRID gives them.
4. Ratings: add the game to `ratingsNode.ts` with CS2's settings, backtest as in RATINGS §3,
   and show chances only once it passes §5's gate.
5. GRID: extend `convex/grid.ts` to Valorant series, in the same `official` table, shown only
   on match and event pages with the credit.

**Dota 2**

1. Add a `PANDA_GAMES` entry (`dota2`) and do steps 1, 2 and 4 as for Valorant.
2. Add an OpenDota enricher (`convex/opendota.ts`). `GET /api/proMatches?less_than_match_id=`
   pages a hundred maps at a time. Match a map to a PandaScore series by the two teams, the day
   and the winner, as Leaguepedia is matched, and leave a series alone where they disagree. Then
   `GET /api/matches/{id}` once per map of tiers S–B for heroes, picks and bans, kills, net
   worth and length. That is about 10–30 requests a day, far under 3,000. Hero pictures come
   from Valve's CDN; store only the hero name.
3. OpenDota's list also holds amateur leagues without teams; keep only the matched maps.

**Rainbow Six Siege**

1. Add a `PANDA_GAMES` entry (`r6siege`) and do steps 1, 2 and 4 as for Valorant.
2. Score: map dots with the winner only. The free plan has no map names or rounds, and no free
   source has them (siege.gg has no API; Liquipedia refused Kiming).

**Built on 2026-11-30:** the three games through PandaScore, rated but not yet predicted
(RATINGS.md §5.4), and OpenDota for Dota 2. The census and how the hour is now shared are in
DATA-SOURCES.md ("How the hour's 1,000 requests are shared"): 3,376 Valorant, 4,130 Dota 2 and
906 Siege series in 2025, fewer than the estimates above for Valorant and Siege.

**Before any of them:** take a census with the token (one `per_page=1` request per game and
year; read `X-Total`) to replace the series estimates. Decide how to share the 1,000 requests an
hour: history backfill first, or new games first.

## Why not the others

- **Battle royale** (PUBG, PUBG Mobile, Apex, Fortnite): sixteen to twenty teams score
  placement and kill points in a lobby over many games. There is no head-to-head series, so
  Bradley–Terry does not apply (Plackett–Luce would, RATINGS §2.6). Fortnite has no public
  competitive API. PUBG's official API has tournaments, and Kiming could show them as fields of
  finishers, the way it shows Trackmania cups, but not with predictions.
- **Honor of Kings, Mobile Legends:** large but Asian audiences, with almost no Western teams.
  MLBB is an easy entry if reach outside the West ever matters; HoK's audience is mostly on
  Chinese platforms, which no measurement counts.
- **Marvel Rivals:** about 80 k peaks, not on PandaScore, and Liquipedia is refused.
- **Deadlock:** no organised professional circuit.
- **Wild Rift:** a shrinking scene, and League is already covered.

## Sources for audiences

[Valorant Champions 2026 and TI 2026](https://icon-era.com/statistics/valorant-esports-growth/);
[2025 events](https://respawn.outlookindia.com/esports/esports-news/most-watched-esports-games-2025-lck-season-beats-worlds);
[Twitch 2025 by game](https://esports-news.co.uk/2026/01/29/the-most-watched-esports-on-twitch-2025/);
[Six Invitational 2025](https://escharts.com/tournaments/rainbow-6/six-invitational-2025);
[Evo 2025 SF6](https://escharts.com/tournaments/sfv/evolution-championship-series-2025-sf6);
[EVO Japan 2025 Tekken](https://escharts.com/tournaments/tekken/evolution-championship-series-japan-2025-tekken);
[CDL Champs 2025](https://esportsinsider.com/?p=192138);
[OWCS 2026](https://escharts.com/news/overwatch-ewc-26-viewership);
[HoK World Cup 2025](https://esportsinsider.com/2025/07/honor-of-kings-esports-viewership-record);
[Marvel Rivals Ignite](https://escharts.com/tournaments/mr/marvel-rivals-ignite-grand-finals);
[MLBB, PUBG Mobile, Fortnite](https://sqmagazine.co.uk/esports-statistics/).
