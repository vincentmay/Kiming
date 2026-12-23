# More sports: further esports, and beyond gaming

Written 2026-12-01. Research only: nothing was built. It builds on
[MORE-GAMES.md](MORE-GAMES.md) (2026-11-30), which chose Valorant, Dota 2 and Siege (all three
built the same day), and does not repeat its comparison. Tags: **[read]** from the page linked,
**[ran]** checked by a request from here on 2026-12-01, **[assume]** an estimate,
**[unverified]** to check before building. Nothing here is legal advice; the legal notes say
what courts decided and where the risk sits.

## In short

| Option                                 | Source (free)                                               | Cost                                 | Effort [assume]                            | Ratings                       | Verdict                                        |
| -------------------------------------- | ----------------------------------------------------------- | ------------------------------------ | ------------------------------------------ | ----------------------------- | ---------------------------------------------- |
| **Street Fighter 6, Tekken 8**         | start.gg (token held, adapter built for Rocket League)      | 0                                    | 3–5 days for both                          | Yes, players, no draws        | **Next**                                       |
| **StarCraft II**                       | PandaScore fixtures + Aligulac (key by email)               | 0                                    | 2–3 days                                   | Ideal; Aligulac already rates | **Next, if Aligulac says yes**                 |
| Overwatch, Call of Duty                | PandaScore fixtures only                                    | 0                                    | 1 day each (as Siege)                      | Per map                       | Later: each costs ~50 PandaScore requests/h    |
| Smash Ultimate, 2XKO                   | start.gg                                                    | 0                                    | 1–2 days once SF6 is in                    | Players                       | Later, after SF6/Tekken                        |
| Mobile Legends, Honor of Kings, EA FC  | PandaScore fixtures                                         | 0                                    | 1 day each                                 | Yes                           | Later or never: little Western audience        |
| osu!, Go, shogi, poker, battle royales | None fit                                                    | —                                    | —                                          | —                             | No                                             |
| **Football** (Bundesliga, UCL, Pokal)  | OpenLigaDB (ODbL, no key), football-data.org free, Wikidata | 0 (€12/mo for faster live, optional) | 5–8 days to a first season; +3 for ratings | Yes, with draws (Davidson)    | **Later, as an opt-in section; owner decides** |
| Ice hockey (DEL), darts                | OpenLigaDB                                                  | 0                                    | 2–3 days once football exists              | Yes                           | Maybe, after football                          |
| Basketball, F1                         | balldontlie (1 league free), Jolpica/OpenF1 (history only)  | 0–$10/mo                             | 3–5 days each                              | NBA yes; F1 is a field        | Not now                                        |
| Tennis                                 | None clean                                                  | —                                    | —                                          | —                             | No                                             |

**The two limits that decide everything:** PandaScore's 1,000 requests an hour (950 already
planned, DATA-SOURCES) and the owner's time. start.gg and OpenLigaDB cost neither PandaScore
requests nor money, which is why they lead.

## 1. More esports titles

### What a title costs in this codebase [read]

- A game is a `DisciplineId` (`packages/domain/src/model.ts`) with a `Discipline` record: name,
  `competitor: "team" | "player"`, the unit of a series (map, game, track) and a palette. The
  validator mirrors it (`apps/web/convex/lib/validators.ts`). Outside docs, 22 files name `"dota2"`:
  marks, colours, tier labels, sample data, tests.
- A PandaScore title is one entry in its list plus a `FOLLOW` budget
  (`apps/web/convex/pandascore.ts`: Valorant, Dota 2 and Siege each get 5 editions and 50
  requests an hour). Valorant, Dota 2 and Siege were all built on 2026-11-30, UI included
  (MORE-GAMES, DATA-SOURCES).
- A solo title already has a model: chess and Trackmania use `competitor: "player"`, and
  `Match.ranking` draws a field (Trackmania cups), which F1 or a battle royale would reuse.
- **The hour is full.** 950 of 1,000 PandaScore requests are planned; the history backfill
  gives way below 250 left. Each further fixtures-only title takes ~50 an hour from the
  history. Two more (say Overwatch and Call of Duty) would cut history from 210 to ~110 an
  hour; four would stop it. So: **at most one more PandaScore title until the history
  backfill is done.** start.gg titles do not touch this hour.

### Titles, ranked by fit

| #   | Title                          | Free data                                                                                                                                                                                       | History                                                        | Audience (from MORE-GAMES or [assume])          | Ratings and predictions                                                             |
| --- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------- |
| 1   | Street Fighter 6, Tekken 8     | start.gg GraphQL: tournaments by `videogameIds`, sets, games, standings, entrants. 80 requests/min, 1,000 objects a request ([rate limits](https://developer.start.gg/docs/rate-limits)) [read] | Evo, Capcom Cup, Tekken World Tour events on start.gg [assume] | Evo 2025 SF6 320 k peak; EVO Japan Tekken 185 k | Bradley–Terry on players by game, no draws. Many players, many sets: well connected |
| 2   | StarCraft II                   | PandaScore fixtures (`/starcraft-2/`) [read: llms.txt]; Aligulac for history and ratings (key by email; its pages refuse automated readers, 403 [ran])                                          | Aligulac: every pro game since 2010 [assume]                   | Small, EU/KR                                    | Aligulac's own rating is the reference; Kiming's model can be checked against it    |
| 3   | Overwatch                      | PandaScore fixtures (`/ow/`) [read]                                                                                                                                                             | PandaScore's, back years                                       | 244 k (OWCS 2026)                               | Per map, as Siege                                                                   |
| 4   | Call of Duty                   | PandaScore fixtures, slug `codmw` (named after one title; whether the current CDL title sits under it is **[unverified]**)                                                                      | PandaScore's                                                   | 354 k (CDL Champs 2025); NA only                | 12-team closed league: few links, ratings weak                                      |
| 5   | Smash Ultimate, 2XKO           | start.gg (Smash is videogame 1386 [read: [docs](https://developer.start.gg/docs/examples/queries/videogame-id-by-name)])                                                                        | Smash: years of events                                         | Large entrant counts, modest viewers [assume]   | Players                                                                             |
| 6   | Mobile Legends                 | PandaScore fixtures (`/mlbb/`)                                                                                                                                                                  | PandaScore's                                                   | 4.13 M (M6), almost all SEA                     | Yes                                                                                 |
| 7   | Honor of Kings = King of Glory | One game: PandaScore's slug `kog`. Mostly Chinese platforms                                                                                                                                     | PandaScore's                                                   | 653 k (outside China)                           | Yes; no Western teams                                                               |
| 8   | EA FC                          | PandaScore fixtures (`/fifa/`)                                                                                                                                                                  | PandaScore's                                                   | Low                                             | Players                                                                             |
| —   | Wild Rift, Brood War, PUBG     | PandaScore (`lol-wild-rift`, `starcraft-brood-war`, `pubg`)                                                                                                                                     | —                                                              | Small or battle royale                          | PUBG: no (lobby points)                                                             |
| —   | osu!                           | Official API v2: 60/min, "use for good… ask before serious long term use" ([docs](https://osu.ppy.sh/docs/index.html)) [read]. Tournaments are lobbies, no schedule source                      | Only lobbies, no events                                        | Niche                                           | Possible, but nothing to schedule                                                   |
| —   | Go                             | No live API. Game records: JGDB public domain; Go4Go paid (€9.99); GoGoD claims collection copyright ([search](https://go4go.net/go/games/delivery)) [read]                                     | Rich, but files, not fixtures                                  | Large in East Asia, small here                  | Yes (goratings.org rates pros; its terms unread)                                    |
| —   | Shogi                          | Japan Shogi Association: no API found [assume]                                                                                                                                                  | —                                                              | Japan                                           | —                                                                                   |
| —   | Chess variants                 | Freestyle (Chess960) events already come through Lichess broadcasts; nothing to add                                                                                                             | —                                                              | —                                               | —                                                                                   |
| —   | Poker                          | Gambling; no head-to-head; no clean data                                                                                                                                                        | —                                                              | —                                               | No                                                                                  |

PandaScore's free list is unchanged since 2026-11-30: 15 slugs (`csgo`, `lol`, `dota2`,
`valorant`, `codmw`, `fifa`, `kog`, `lol-wild-rift`, `mlbb`, `ow`, `pubg`, `r6siege`, `rl`,
`starcraft-2`, `starcraft-brood-war`), each with list and lookup endpoints "available to all
customers"; games, rounds and statistics need a paid plan ([llms.txt](https://developers.pandascore.co/llms.txt))
[read]. No "Rocket League-like" title has a free source beyond EA FC's fixtures.

**Terms.** start.gg: a licence to build an app, no reselling or redistributing its data,
credit start.gg (MORE-GAMES) [read]. PandaScore: non-betting, on Kiming's own site, "Source:
PandaScore" [read]. Both already followed.

**What start.gg fighting games need beyond Rocket League's adapter** [assume]: events are
huge (Evo SF6 had thousands of entrants), so follow only premier events (Capcom Pro Tour,
Tekken World Tour, Evo, Combo Breaker…) and only from top 64 or 128; sets are first-to-2 or 3
games in a double-elimination bracket, which Kiming draws already; players are the competitors
(no team page). Characters per game are in start.gg's `selections` where organisers enter them
(often missing). Pictures: none; monograms, as for chess people.

## 2. Beyond gaming

### 2.1 Football first

**What is on** [read]: Bundesliga 2026/27 is under way (matchday 11 played by 2026-11-29
[ran: OpenLigaDB]). The Champions League final is on 5 June 2027 in Madrid
([UEFA](https://www.uefa.com/uefachampionsleague/news/029d-1eb2d5faf53c-d67c9fed04fa-1000--2027-uefa-champions-league-final-estadio-metropolitano-madrid/)),
the Europa League final 2027 in Frankfurt
([UEFA](https://www.uefa.com/uefaeuropaleague/news/029d-1eb2d5faf53c-d67c9fed04fa-1000--2027-uefa-europa-league-final-waldstadion-frankfurt/)).
The Women's World Cup is in Brazil, 24 June to 25 July 2027
([FIFA](https://inside.fifa.com/news/womens-world-cup-brazil-2027-play-off-draw-sarai-bareman)).
Euro 2028 is in the UK and Ireland, 9 June to 9 July 2028, its qualifying draw on 6 December
2026 ([UEFA](https://www.uefa.com/euro2028/news/029f-1f2f36424d97-2486810a0d57-1000/)). The
World Cup 2026 ended in July. A start in spring 2027 would catch the UCL knockouts and the
Bundesliga's finish.

**Sources**

| Source                                                                      | Covers                                                                                                                                                                      | Limits and latency                                                                                                                                                                                                                                                                                                                                                                                                | Terms                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [OpenLigaDB](https://www.openligadb.de/)                                    | 1., 2., 3. Liga, Frauen-Bundesliga, DFB-Pokal, UCL, UEL, UECL, Premier League, Nations League, DEL ice hockey: 88 leagues for 2026 [ran]                                    | No key, no stated limit; asks to poll `getlastchangedate` first. Results entered by volunteers; Dortmund–Leverkusen on 29 Nov was complete minutes after the whistle (`lastUpdateDateTime` 21:24 local) [ran]                                                                                                                                                                                                     | **ODbL** [read]: credit, and a database made from it must stay ODbL. Anyone may enter results; after six days only the league's admin. User-made duplicate leagues exist (`bl1test`, `blclaude`): follow only the maintained shortcuts |
| [football-data.org](https://www.football-data.org/pricing) free             | 12 competitions: Bundesliga, Premier League, La Liga, Serie A, Ligue 1, Eredivisie, Primeira Liga, Championship, Brasileirão, UCL, World Cup, Euros [read; ran: `TIER_ONE`] | 10 requests/min with a key, 100/day without [read]. Scores **delayed** on free (by how much is not stated); live from €12/month [read]                                                                                                                                                                                                                                                                            | No usage terms readable by program; register page 404 [ran]. **[unverified]**: read the terms in a browser                                                                                                                             |
| [openfootball/football.json](https://github.com/openfootball/football.json) | Europe's top leagues since 2010-11                                                                                                                                          | Files, daily build; but the 2026-27 Bundesliga file had scores for 33 of ~99 played matches (to matchday 4) [ran]                                                                                                                                                                                                                                                                                                 | CC0 [read]. Good for old seasons only                                                                                                                                                                                                  |
| [TheSportsDB](https://www.thesportsdb.com/pricing)                          | Many sports, team badges                                                                                                                                                    | Free: 30/min, "most queries limited", no live; $9/month for 2-minute live [read]                                                                                                                                                                                                                                                                                                                                  | Data may be shown and monetised; badges are third-party artwork, cleared only where flagged Creative Commons ([terms](https://www.thesportsdb.com/docs_terms_of_use.php)) [read]                                                       |
| API-Football (api-sports)                                                   | Everything                                                                                                                                                                  | 100 requests/day free [read: search]; which seasons are free is disputed; pages refuse automated readers (403) [ran]                                                                                                                                                                                                                                                                                              | Not read                                                                                                                                                                                                                               |
| Wikidata / Commons                                                          | Clubs (founded, ground, official colours P6364), players with pictures                                                                                                      | As today                                                                                                                                                                                                                                                                                                                                                                                                          | CC0; pictures per file                                                                                                                                                                                                                 |
| [ClubElo](http://clubelo.com/)                                              | Elo of European clubs, with 1/X/2 chances for fixtures [read]                                                                                                               | Terms not found                                                                                                                                                                                                                                                                                                                                                                                                   | A benchmark for Kiming's own model, not a source to copy                                                                                                                                                                               |
| Official feeds (DFL, Premier League)                                        | Everything, to the second                                                                                                                                                   | Not public. DFL's match data is collected by Sportec Solutions; betting data outside DACH is licensed exclusively to Sportradar ([DFL](https://www.bundesliga.com/en/news/Bundesliga/noblmd-dfl-subsidiary-sportcast-setting-up-company-for-official-match-data.jsp), [Sportradar](https://sportradar.com/bundesliga-international-and-sportradar-announce-long-term-extension-of-exclusive-partnership/)) [read] | Commercial contracts only                                                                                                                                                                                                              |

So for the German competitions plus UCL, **OpenLigaDB is enough and free**; football-data.org
is a check and covers the other big leagues (Premier League, La Liga…) with delayed scores.
What no free source gives: line-ups, cards and substitutions reliably, statistics (shots,
possession), and a second-by-second minute. OpenLigaDB has goals with scorer, minute, penalty
and own goal [ran].

**The law, for an owner in the EU** (not advice; what courts decided):

- **Fixtures and results are facts.** The CJEU held that fixture lists are not protected by
  copyright merely for the skill and labour behind them (_Football Dataco v Yahoo_, C-604/10,
  1 March 2012), and earlier that the database right does not protect them, because the
  investment is in making the fixtures, not in gathering them (_Fixtures Marketing_, C-46/02
  and others, 9 November 2004) ([commentary](https://www.scl.org/2407-football-dataco-no-database-copyright-protection-for-fixture-lists/)) [read].
- **A collected live database is protected.** The English Court of Appeal found that
  Football DataCo's "Football Live" (scouts in stadiums) carries the database right, and that
  Sportradar infringed by taking a substantial part ([2013] EWCA Civ 27,
  [judgment](https://caselaw.nationalarchives.gov.uk/ewca/civ/2013/27)) [read]. So: read a
  score from a source that allows it (an API under its terms), never copy a provider's feed or
  scrape kicker, FotMob, ESPN or Sofascore.
- **Germany has no special right for sports organisers.** The BGH refused one even for amateur
  football (_Hartplatzhelden_, I ZR 60/09, 28 October 2010) [read: search]; organisers control
  matches through stadium access and contracts. The exclusive betting-data deals bind the
  leagues' partners, not a site showing a score learned lawfully.
- **UK:** Football DataCo still licenses fixture lists for commercial use there [assume]. A
  non-commercial Kiming is not its target; a paid Kiming should ask.
- **Off limits:** video and clips (broadcast rights); official live feeds; scraping; **crests**
  (trademarks, and often copyrighted drawings). Naming a club or "Bundesliga" to refer to it is
  referential use; showing crests is where clubs and the DFL enforce. OpenLigaDB's team icons
  point at Wikimedia files [ran] whose licences vary; even where Commons calls a crest free
  (a plain text logo), the trademark stays. Start with Kiming's monograms in the club's
  colours (Wikidata P6364). No "official", no implied partnership, no odds and no bookmaker
  links: football chances sit next to betting more than any esport does.
- **ODbL in practice:** credit "OpenLigaDB, ODbL" on pages that show it. `/data/world.json` is
  public and machine-readable, so football in it would make it a derived database that must
  be offered under ODbL. Either accept that for the football part or keep OpenLigaDB's data
  out of the snapshot, as GRID's is.

**What football needs in the model** [read, model.ts; assume for the effort]: a match is one
game with goals (`bestOf: 1`); draws exist already (`winner: "draw"`, chess); a league table
needs 3/1/0 points and the competition's tie-breakers; cups need extra time, penalties and
two-legged ties on aggregate; the UCL league phase is one 36-team table (the "swiss" format
exists but ranks by wins); a live match shows its minute. About 5–8 days to a first season of
Bundesliga, 2. Bundesliga, DFB-Pokal and UCL. Ratings: Bradley–Terry with Davidson draws, as
chess already uses, or a goals model (Dixon–Coles); backtest against ClubElo; ~3 days.
Volume is tiny: ~1,000 matches a season for those four, ~9 at once on a Saturday. Polling
`getlastchangedate` every 30 s only in match windows is far inside Convex's free plan.

**Fit with the brand.** Kiming is "esports and chess". Chess already shows the brand is about
competition, not screens. The case for football: one account follows a club, a CS2 team and a
chess player; one calendar subscription; spoiler mode (football fans who watch later have few
good tools); honest chances. The case against: a crowded field (kicker, OneFootball, FotMob,
Sofascore) that is live to the second with line-ups and statistics Kiming cannot get free;
football would dominate Today, search and rankings if on by default; and a non-esports
audience may confuse what Kiming is. Options:

1. **Not now.** Finish esports breadth and history first.
2. **Same app, opt-in.** "Football" as a discipline that is off until a viewer turns it on,
   German competitions and UCL only, one season as a trial. Recommended if the owner wants it.
3. **A sister site later** on the same code (another Pages project, another name). Only if
   option 2 shows the audience is different.

### 2.2 Other sports, briefly

| Sport      | Free source                                                                                                                                                                                                           | Problem                                                                                                                          | Verdict               |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Ice hockey | OpenLigaDB: DEL, DEL2, Champions Hockey League [ran]; NHL's undocumented `api-web.nhle.com` [assume]                                                                                                                  | Same model as football plus overtime and shoot-outs                                                                              | After football        |
| Darts      | OpenLigaDB has user-made PDC World Championship leagues [ran]                                                                                                                                                         | Quality unknown; no maintained source [assume]. 1v1 in sets and legs fits Kiming well; the PDC Worlds run every December–January | Maybe, after football |
| Basketball | [balldontlie](https://www.balldontlie.io/): one league free at 5/min, $9.99/month a league for 60/min [read]                                                                                                          | NBA's own stats site forbids scraping [assume]; EuroLeague has only unofficial endpoints [assume]                                | Not now               |
| Formula 1  | Jolpica (Ergast's successor; code Apache-2.0, data terms not read) [read]; [OpenF1](https://openf1.org/): history since 2023 free, live paid [read]                                                                   | A field, not head-to-head (reuse Trackmania's `ranking`); FOM guards "F1" marks hard [assume]                                    | Not now               |
| Tennis     | None clean: ATP data is centrally licensed through Tennis Data Innovations, betting and media rights to Sportradar from 2024 ([ATP](https://www.atptour.com/en/news/sportradar-atp-partnership-december-2023)) [read] | Only scraping or paid feeds                                                                                                      | No                    |

## 3. Recommendation

**Next (no money, no PandaScore hour):**

1. **Street Fighter 6 and Tekken 8** through start.gg. Premier events only, top 64. Player
   ratings with no draws, backtested as RATINGS §5.4 (rated, not predicted, until it passes).
   3–5 days [assume].
2. **StarCraft II**, if the owner emails Aligulac for a key and it says yes: PandaScore's free
   fixtures (one title's ~50 requests an hour, the one PandaScore slot) plus Aligulac's history.
   2–3 days. If Aligulac says no, give the PandaScore slot to **Overwatch** instead.

**Later:**

3. **Football as an opt-in trial** (option 2 above): Bundesliga, 2. Bundesliga, DFB-Pokal and
   UCL from OpenLigaDB, checked against football-data.org; monograms, no crests; football kept
   out of `world.json` or the snapshot's football put under ODbL. 5–8 days, then ratings.
   Cost 0, or €12/month if faster scores for the other leagues matter.
4. Smash Ultimate and 2XKO (start.gg), Overwatch or Call of Duty once history no longer needs
   the hour, ice hockey and darts after football.

**Not:** battle royales (as before), poker, tennis, live F1, shogi and Go (no source), osu!
(nothing to schedule), Wild Rift, Honor of Kings, and any paid football API beyond €12/month.
Never scrape a score site.

**Decisions for the owner:**

1. Go beyond gaming at all? If yes: opt-in section in Kiming (recommended), or a sister site.
2. Fighting games as player rankings, with only premier events followed: yes or no.
3. The one PandaScore slot left before history is done: StarCraft II, Overwatch or Call of Duty.
4. Email Aligulac for a key (and its terms, which could not be read here).
5. For football: crests never, or only where Commons marks them free (trademark risk stays);
   football in the public snapshot under ODbL, or kept out.
6. Pay €12/month for live football scores, or accept delayed ones outside OpenLigaDB's leagues.

**Uncertain, check before building:** football-data.org's terms and the free delay; whether
`codmw` holds the current Call of Duty League; how quickly OpenLigaDB's volunteers enter UCL
and Pokal goals (only one Bundesliga match was checked); Aligulac's and goratings.org's terms;
start.gg's coverage of Capcom Pro Tour and Tekken World Tour events.
