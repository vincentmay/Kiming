# Where Kiming goes from here

Research of 2026-11-28, on `master` as released that day. Written for the owner, to decide from.

How evidence is marked:

- **[ran]** checked today by calling the endpoint or reading the store; the command and the answer
  are in [Appendix A](#appendix-a-what-was-run-today-and-what-came-back).
- **[read]** read today on the page linked.
- **[2nd]** secondhand: a search result, a news report, a third party's summary.
- **[assume]** my inference. Treat it as a hypothesis.

The longer notes behind sections 1 and 3, with every link, are in `docs/research/`:
[cs2-sources.md](research/cs2-sources.md), [lol-rl-tm-sources.md](research/lol-rl-tm-sources.md),
[product-benchmark.md](research/product-benchmark.md). The checks that were run are in
`scripts/research/`.

## The short answer

1. **The biggest problem today is not missing depth. It is that the store does not keep what the
   sources already say.** [ran] Against Lichess's own standings, 289 of 1,635 chess players in the
   store have the wrong score, 54 players who have played are missing, and 12 team leagues have
   no team table. The Rocket League world championship has its rounds but no matches. The running
   Major's playoff is labelled double elimination; it is single elimination. Most of this is
   Bearing's own doing (rounds never fetched, a retention job that deletes matches of events still
   under way, scoring and tie-break rules not taken from the source), and all of it is fixable
   at no cost. Until it is fixed, adding sources adds more of the same.
2. **Depth is a question of rights, and the answer differs by game.**
   - **League of Legends** is solved, and an official route has just opened: Riot and GRID
     offer official League data free for non-commercial use since mid-November 2026 ("Riot Games
     Open Access"); whether a public site may show it is not stated, so it needs one question to
     GRID. Bearing already shows full drafts and player lines for 100 % of finished games through
     Leaguepedia, whose licence (CC BY-SA) allows any use with credit.
   - **Chess** is solved: Lichess gives everything, openly, including the organiser's standings
     and team tables Bearing does not read yet.
   - **Counter-Strike** has no free, legal source for map names, map scores and rounds outside
     the Majors. For Majors, Wikipedia carries every map with its score (54 maps the store lacks
     in the running Major alone [ran]). Beyond that: PandaScore Historical at 400 € a month (clean),
     BALLDONTLIE at 39.99 $ a month (cheap, upstream rights not cleared), or a licence for HLTV's
     demos and parsing them.
   - **Rocket League** has no official data source at all. octane.gg is dead (its domain is for
     sale [ran]); BLAST, which runs RLCS, forbids copying. start.gg (free token) has the online
     Opens with game results; ballchasing.com has goals and player lines for the replays fans
     upload, and allows API use since 18 November 2026 [ran].
   - **Trackmania**: Nadeo's own game services carry the in-game cups (Cup of the Day, the Elite
     Cup), which in 2026 are the regular pro calendar; non-commercial, tolerated rather than
     licensed, and they need a Ubisoft service account. The year's two big LAN events have no
     data source anywhere except Liquipedia.
   - **Rosters with dates, transfers, prize by place, what a place leads to**: partly free (Valve's
     ranking files date every CS2 lineup change to the match; Leaguepedia has League's roster
     changes; organisers must publish prize splits and slots), the rest only from Liquipedia's
     paid plan or from keeping it by hand.
3. **A "proper platform" is one people open daily without thinking.** What earns that, from the
   products studied: a calendar that syncs, alerts that are on time and name the game, a spoiler
   mode that also hides who went through, a one-second "today", and no betting clutter. None of
   the big sites does all of these across games, and none covers chess and esports together.
   That is the opening.
4. **Recommendation: Path A, "the one you can trust", now; Path B, "licensed depth", only when
   there are people to pay for it.** First fix truth (four weeks of work, no money), then build
   the habit features (calendar, alerts, spoiler mode), then add the free depth that exists
   (Riot Open Access, Lichess teams, Wikipedia for Majors, Valve's lineups, start.gg). Decide on
   paying for Counter-Strike depth when the site has a few hundred weekly users, not before.
   Details and first steps in section 4.

---

## 1. Data: how to make it true, complete and current

### 1.1 What the store gets wrong today

All [ran] on production, read-only; method and numbers in Appendix A.

| Problem                                   | Seen                                                                                                                             | Cause                                                                                                                                      | Fix                                                                                                                                           |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Chess rounds never fetched                | Tajikistan President's Cup: rounds 1–7 empty, 31 players absent                                                                  | The hourly job looks at a round when it is due; a round missed then is never looked at again                                               | A backfill: compare each event's round list with the store every day, fetch what is missing                                                   |
| Matches deleted while their event goes on | Dutch league round 1 gone (season Sep–Apr); RLCS Worlds: 47 match ids, 0 matches                                                 | `retention.ts` deletes matches older than 60 days by date, not by event; `digests` then stops the unchanged source from writing them again | Delete by event (only events over for 60 days), or keep finished events in a cold table; clear an event's digests when its matches are pruned |
| Organiser's scoring ignored               | Hainan Rapid: 2/1 per win/draw; Wang Hao 15.5 official, 5.5 shown. Total Chess groups: Firouzja 15 official, 6 shown             | Events stored before `customScoring` was read; never rewritten                                                                             | Take `score` and `rank` from `/broadcast/{id}/players` as the record; recount stored events once                                              |
| Organiser's tie-breaks ignored            | 335 players' official rank lies outside the place Bearing's own Sonneborn–Berger order gives them                                | Bearing computes its own order                                                                                                             | Show the organiser's `rank`; name the tie-break only where the source names it                                                                |
| Team leagues shown as boards              | 12 events (Asian Nations Cup, Dutch, Austrian, Croatian, Spanish, Chinese leagues)                                               | `teams/standings` not read                                                                                                                 | Read it; a team competition becomes a table of teams with match points and game points                                                        |
| Organiser not stored                      | 0 of 50 events have one; Lichess gives the website and the official standings link for most                                      | Not mapped                                                                                                                                 | Map `tour.info.website` and `tour.info.standings`; show "Official standings" as a link                                                        |
| Wrong format words                        | PGL Major Singapore playoff stored as double elimination ("the losers play on…"); Wikipedia: "8-team single-elimination playoff" | A third-place match read as a lower bracket [assume]                                                                                       | A test case in `format.test.ts`; a check against Wikipedia's infobox for Majors                                                               |
| Stale states                              | 28 chess games "scheduled" 11 days after their time; one "live" for 30 hours                                                     | Nothing notices                                                                                                                            | The monitoring of section 2                                                                                                                   |
| No dates on rosters                       | CS2 and Rocket League: 0 % of stints dated; no former players anywhere                                                           | PandaScore free gives none                                                                                                                 | Valve's lineups (CS2), Leaguepedia `RosterChanges` (League), start.gg or by hand (RL)                                                         |
| Tier C not followed                       | 4 CS2 events in the store on a Major week                                                                                        | Tier S–B and ten editions per game                                                                                                         | A choice, not a fault. Follows should pull in an event of any tier a followed team plays in                                                   |

What is right: LoL detail is complete (339 of 339 finished games with draft, lines, objectives,
length) [ran]; every Counter-Strike winner checked against Wikipedia agreed (34 of 34) [ran];
chess events that are fetched whole agree with Lichess to the half point (London Masters and
Challengers, Jerusalem, the junior championships) [ran]; live chess on lists trails Lichess by at
most the thirty-second refresh, and not at all on a game's own page [ran].

### 1.2 Sources, per game

Verdicts are for a **public site that earns nothing today**, with what changes if it starts to earn.

#### Chess

| Source                        | Gives                                                                                                                                                                                                                                                                                                                                                               | Access, price, limits                                                                                                       | Terms                                                                                                                                                                                                                                                                                  | Verdict                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Lichess broadcasts (in use)   | Every elite and most national events with electronic boards: rounds, pairings, moves, clocks, evals; **organiser's standings and rank** (`/broadcast/{id}/players`) [ran]; **team standings** with match points, game points, every match (`/broadcast/{id}/teams/standings`) [ran]; organiser website, regulations and official standings link (`tour.info`) [ran] | Free, no key; one request at a time, a minute's pause on 429. No CORS on the two standings addresses, so backend only [ran] | Open; Lichess is a non-profit and asks only for politeness ([API](https://lichess.org/api)) [read]                                                                                                                                                                                     | **Usable now, commercial too.** Read the two standings addresses                 |
| Lichess FIDE players (in use) | Photo with credit, FIDE id, ratings                                                                                                                                                                                                                                                                                                                                 | Free                                                                                                                        | Same                                                                                                                                                                                                                                                                                   | Usable                                                                           |
| FIDE rating lists             | Monthly lists of every rated player (TXT/XML) ([download](https://ratings.fide.com/download.phtml)) [2nd]                                                                                                                                                                                                                                                           | Free download                                                                                                               | No terms found [2nd]. Facts                                                                                                                                                                                                                                                            | Usable for ratings history; no results API                                       |
| chess-results.com             | The organiser's own standings with tie-breaks for nearly every event; Lichess links to it [ran]                                                                                                                                                                                                                                                                     | robots.txt allows all crawlers except one [ran]                                                                             | No terms found; it is Swiss-Manager's publication of organisers' files [assume]                                                                                                                                                                                                        | **Ask before reading by program.** For now a link "Official standings" is enough |
| Chess.com PubAPI              | Players, clubs, Chess.com's own online events; not over-the-board events                                                                                                                                                                                                                                                                                            | Free                                                                                                                        | Help centre: allowed if you do not "copy our features"; tools should be non-commercial ([help](https://support.chess.com/en/articles/9650547-what-is-the-pubapi-and-how-do-i-use-it)) [2nd]; the user agreement forbids scraping ([legal FAQ](https://www.chess.com/legal/faqs)) [2nd] | Not useful for events                                                            |

#### Counter-Strike 2

From [research/cs2-sources.md](research/cs2-sources.md), where every claim has its link.

| Source                                                  | Gives                                                                                                                                                                                                                                                                           | Access, price, limits                                                                                                                                  | Terms                                                                                                                                                                                                                                                          | Verdict                                                   |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| PandaScore free (in use)                                | Events, stages, series score, map winner, rosters without dates, prize pool                                                                                                                                                                                                     | 1,000 req/h                                                                                                                                            | Credit "Source: PandaScore" (6.4); data only on Bearing's own site (6.3) [read]                                                                                                                                                                                | In use                                                    |
| PandaScore Historical                                   | Per-game and per-player stats after each map; map names and scores [2nd, confirm in a trial]                                                                                                                                                                                    | **From 400 € per game per month**, 10,000 req/h, month to month ([pricing](https://pandascore.co/pricing)) [read]. Rounds only with Live, from 1,000 € | "Source: PandaScore" must be shown; data must be deleted on cancellation, 500 € a day penalty otherwise ([terms](https://pandascore.co/terms) 6.4, 6.5, 7) [read]. Commercial use allowed, betting excluded                                                    | **Usable if paid.** The clean way to depth                |
| BALLDONTLIE GOAT                                        | Matches, maps with scores, round by round, player lines per map, vetoes, from 2023                                                                                                                                                                                              | **39.99 $ a month**, 600 req/min ([prices](https://www.balldontlie.io/)) [read]                                                                        | Any use including commercial, no attribution (§6); but "not legal clearance from any third party" (§11) ([terms](https://www.balldontlie.io/terms.html)) [read]. Source not named; likely HLTV-derived [assume]                                                | Usable if paid, **legal risk carried by Bearing**         |
| Valve's regional standings                              | Monthly ranking; per ranked roster **every counted match with date, opponent, result and the five players**, and winnings by event date ([repo](https://github.com/ValveSoftware/counter-strike_regional_standings)) [ran]                                                      | Free, GitHub                                                                                                                                           | No licence file; facts, provided by HLTV per the files [ran]                                                                                                                                                                                                   | **Usable now** for lineup history (dated to the match)    |
| Wikipedia                                               | Majors and a few big events: every map with name and score, prize by place, rosters, qualification [ran]                                                                                                                                                                        | Free API; the running Major was edited 37 minutes before it was read [ran]                                                                             | CC BY-SA 4.0; facts free ([terms](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use)) [2nd]                                                                                                                                                            | **Usable now** for Majors                                 |
| FACEIT Data API                                         | FACEIT-run competitions (ESL Challenger League cups, ESEA): map scores, player stats                                                                                                                                                                                            | Free key                                                                                                                                               | Terms pages refuse automated readers; must be read in a browser ([docs](https://docs.faceit.com/docs/data-api/)) [read]                                                                                                                                        | Possibly, for tier 2–3; read the terms first              |
| Organiser posts                                         | Valve requires every ranked event to publish prize distribution and invite slots, archived (rules 4.3.2, 4.4) [ran]; ESL's "Additional Information" posts do ([example](https://pro.eslgaming.com/tour/2026/05/esl-challenger-league-season-52-additional-information/)) [read] | Manual                                                                                                                                                 | Facts                                                                                                                                                                                                                                                          | **Usable now** for prize by place and "leads to", by hand |
| Demos + parser                                          | Everything: rounds, economy, ADR, KAST, clutches (demoparser2, awpy; MIT) [read]                                                                                                                                                                                                | Parsers free; a pro map 150–500 MB, seconds to parse [2nd]                                                                                             | **No legal supply**: Valve does not publish them; organisers do not; HLTV hosts them and licenses them privately (Refrag, March 2026 ([post](https://refrag.gg/blog/hltv-demos-now-available-on-refrag))) [read]; FACEIT's demo API is paid and by application | Only with a licence from HLTV. One email                  |
| GRID                                                    | Official data for ESL FACEIT Group events (exclusive since 2025), BLAST, CCT [2nd]                                                                                                                                                                                              | "Every plan … commercial and custom-priced"; Open Access for CS is gone (`grid.gg/open-access/` redirects to `/plans/`) [ran]                          | Per contract                                                                                                                                                                                                                                                   | Not at hobby scale                                        |
| HLTV, bo3.gg, BLAST, Liquipedia                         | Everything                                                                                                                                                                                                                                                                      | —                                                                                                                                                      | Scraping forbidden (HLTV, BLAST); robots disallows the API (bo3.gg); free plan refused, Enterprise only (Liquipedia)                                                                                                                                           | **Not usable** without permission                         |
| Sportradar, Oddin, Runestone, Abios/Kambi, SportsDataIO | Betting feeds                                                                                                                                                                                                                                                                   | No public price                                                                                                                                        | Betting first                                                                                                                                                                                                                                                  | Not usable                                                |

#### League of Legends, Rocket League, Trackmania

From [research/lol-rl-tm-sources.md](research/lol-rl-tm-sources.md), where every claim has its link.

**League of Legends**

| Source                                 | Gives                                                                                                                                                                                                                                                                                                         | Access, price, limits                                                                                                       | Terms                                                                                                                                                                                                                                         | Verdict                                                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Riot Games Open Access (GRID)**, new | Official Central Data Feed and Series State API; live on a five-minute delay; Worlds 2026 is the first event, so league and history coverage is unknown ([GRID](https://grid.gg/riot-open-access/), [lolesports news](https://lolesports.com/news/build-with-official-league-of-legends-esports-data)) [read] | Free, self-serve account and key ([register](https://riot.grid.gg/register)); rate limits not published                     | "Non-commercial use", "No betting"; **whether a public site may show the data is not stated**, and GRID's terms page is still a placeholder [read]                                                                                            | **The one official route.** Register, and ask GRID in writing about public display. Commercial: custom-priced GRID licence |
| lolesports feed (in use)               | Schedule, live windows: kills, gold, objectives, player lines during a game                                                                                                                                                                                                                                   | The key the site sends                                                                                                      | No terms; Riot's Terms of Service forbid reaching "areas of the Riot Services that are not made available to the public" (7.1(12)) and business use without consent (7.1(17)) ([terms](https://www.riotgames.com/en/terms-of-service)) [read] | Grey today; replace with Open Access where it overlaps; drop if commercial                                                 |
| Leaguepedia (in use)                   | Drafts, player lines, `Tenures` (join, leave, next team), `RosterChanges` (same-day: a move dated today was there [ran]), `TournamentResults` (prize by place, "Qualified"), `Tournaments` (organiser, prize pool)                                                                                            | Free; Fandom now throttles logged-out Cargo queries and asks for a bot password with a confirmed email [ran: the help page] | CC BY-SA 3.0 [ran: siteinfo]; commercial use with credit and share-alike                                                                                                                                                                      | **Usable now, also commercially.** Add `RosterChanges`; make a bot account                                                 |
| PandaScore                             | As in CS2                                                                                                                                                                                                                                                                                                     | Free plan in use; paid from 400 €                                                                                           | Every page showing its data must say "Source: PandaScore" (6.4) [read]: Bearing says it on match and event pages, not on lists [ran: code]                                                                                                    | In use; add the credit to lists                                                                                            |
| Oracle's Elixir, gol.gg                | Stats                                                                                                                                                                                                                                                                                                         | Terms unreadable; old download bucket 404; gol.gg has no API [ran]                                                          | —                                                                                                                                                                                                                                             | Not usable; not needed                                                                                                     |

**Rocket League**

| Source                   | Gives                                                                                                                              | Access, price, limits                                                                                    | Terms                                                                                                                                              | Verdict                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| PandaScore free (in use) | Series, brackets, rosters without dates                                                                                            | 1,000 req/h                                                                                              | As above                                                                                                                                           | In use; game scores only paid (from 400 €), RL fields unconfirmed |
| start.gg                 | RLCS 2026 online Opens: brackets, sets, game winners and scores where reported; the BLAST-run Majors and Worlds probably not [2nd] | Free personal token; 80 requests a minute ([limits](https://developer.start.gg/docs/rate-limits)) [read] | Licence to "develop, test, and support your application or website"; forbids using the data "for advertising" [2nd: snippet, full text unreadable] | **Usable now** for the Opens; read the terms before ads           |
| ballchasing.com          | Goals, shots, saves, boost per player, from uploaded replays; RLCS groups uploaded by fans [ran]                                   | Free key; 2 calls a second, 500–1,000 an hour [ran: OpenAPI of 2026-11]                                  | API use allowed since 18 Nov 2026; no clause on commercial use [ran: terms]                                                                        | **Usable now**, coverage patchy; ask before commercial use        |
| BLAST (runs RLCS)        | Everything since 2021                                                                                                              | —                                                                                                        | Copying forbidden ([terms](https://blast.tv/privacy-policy) §3) [read]                                                                             | Not usable without a licence; one email                           |
| octane.gg                | —                                                                                                                                  | API host gone, domain for sale [ran]                                                                     | —                                                                                                                                                  | Dead                                                              |
| Psyonix                  | Only a local in-game stats socket for broadcast overlays [2nd]                                                                     | —                                                                                                        | —                                                                                                                                                  | No official results source exists                                 |

RLCS changes shape: the 2027 season becomes a club championship, starting with a Kickoff in
London on 9–13 December 2026 [2nd]. Whether its qualifiers run on start.gg is not known.

**Trackmania**

| Source                                   | Gives                                                                                                                                                                       | Access, price, limits                                                                                                                                                                                                         | Terms                                                                                      | Verdict                                                     |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Nadeo's game services (Meet, Live)       | Cup of the Day, weekly cups, the Elite Cup qualifiers, club competitions, any competition run in Nadeo's tool ([Openplanet docs](https://webservices.openplanet.dev)) [ran] | A service account bound to a Ubisoft account (since April 2026); Openplanet advises a separate Ubisoft account because bans hit the account; about two requests a second; a User-Agent naming the project and a contact [ran] | No API terms; Ubisoft's terms allow "non-commercial use" [2nd]                             | **Usable non-commercially**, tolerated rather than licensed |
| trackmania.io                            | Cup of the Day, competitions, clubs                                                                                                                                         | 40 requests a minute; credit "Powered by Trackmania.io" ([rules](https://openplanet.dev/tmio/api)) [ran]                                                                                                                      | Its rules page allows API use; its robots.txt disallows `/api` [ran], so it was not called | Ask the maintainer first                                    |
| The 2026 pro events                      | Esports World Cup (August), Esports Nations Cup (19–22 November); the World Tour is paused for 2026 ([trackmania.com](https://www.trackmania.com/news/8950)) [read]         | No feed: results are on Liquipedia and in news; `esports.trackmania.com` fails its TLS handshake [ran]                                                                                                                        | —                                                                                          | **No source.** By hand, or not at all                       |
| Toornament, Liquipedia, PandaScore, GRID | —                                                                                                                                                                           | Paid plan (Toornament); refused (Liquipedia); no Trackmania (PandaScore, GRID) [read]                                                                                                                                         | —                                                                                          | Not usable                                                  |

Trackmania's honest position: the regular calendar in 2026 is in-game cups, which Nadeo's
services carry; the two big LAN events of the year have no data source at all.

### 1.3 What is legally usable for a public site

|               | Free, non-commercial                                                                                    | Also once it earns money                                                                                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chess         | Lichess (all of it), FIDE lists                                                                         | Same                                                                                                                                                             |
| League        | PandaScore free, Riot Open Access (public display to be confirmed), Leaguepedia (CC BY-SA), Data Dragon | Leaguepedia (CC BY-SA, share-alike), Data Dragon under Riot's fan policy [assume]; Riot Open Access and the lolesports feed are non-commercial: GRID's paid plan |
| CS2           | PandaScore free, Valve's files, Wikipedia, organiser posts                                              | Wikipedia, Valve's facts, organiser posts; PandaScore paid                                                                                                       |
| Rocket League | PandaScore free, start.gg, ballchasing                                                                  | start.gg without ads [2nd], ballchasing after asking; PandaScore paid                                                                                            |
| Trackmania    | Nadeo's services, trackmania.io (after asking)                                                          | Nothing without Nadeo's word                                                                                                                                     |

Everything Bearing uses today is free **because** it earns nothing. Earning money, even a
supporter tier, moves PandaScore, the lolesports feed and Riot Open Access onto paid terms
[read: PandaScore's terms; Riot's programme page, see the League notes].

### 1.4 Where there is no way

Said plainly, so it is not hoped for:

- **Round-by-round Counter-Strike for tier-1 events, free and legal**: none. It exists in
  demos (not published), in GRID and PandaScore Live (paid, 1,000 € a month and up), and at
  HLTV and bo3.gg (not permitted).
- **Liquipedia's breadth** (every tier, every transfer, every prize split, every game) from one
  free source: none. Liquipedia refused, and its terms forbid reading the wiki by program.
  Bearing can reach the same facts game by game (above), slower, and for tier C and below only
  by hand.
- **Logos**: no source licenses team logos. Teams stay discs unless each organisation agrees.

---

## 2. Correctness as a system

How platforms that are trusted keep data right, and what that would take here. The principle is
already in PRODUCT.md ("provenance on every fact"); what is missing is the machinery.

### 2.1 What it consists of

1. **One record per fact, with its source.** For each kind of fact, one source is the record
   (chess standings: Lichess `players`; League game detail: Riot Open Access, then Leaguepedia;
   CS2 series result: PandaScore). Other sources check it. Today the app computes chess standings
   itself; that is the one place where Bearing overrules its source, and it is where it is wrong.
2. **An identity map.** Every source names a team its own way ("NIP", "Ninjas in Pyjamas";
   "TheMongolz", "The MongolZ") [ran: the Wikipedia check needed aliases for exactly these]. A
   table `sourceIds` (source, its id, Bearing's id, who decided, when) replaces matching by name
   and day. It is also where a correction of identity lives.
3. **Reconciliation jobs.** After an event (and every few hours during it), compare the record
   with a second source and write what disagrees into a `checks` table: Lichess `players` vs the
   store; Wikipedia vs PandaScore for Majors; Leaguepedia vs PandaScore winners (already done
   in `leaguepedia.ts`, which leaves a series alone when the winners disagree). The prototypes
   `scripts/research/chess-check.mjs` and `wiki-major.mjs` are exactly these, run by hand.
4. **Invariants checked on every write.** A finished best-of-three has a winner with two maps; a
   match in a stage belongs to that stage's participants; a match "scheduled" six hours after its
   time is suspect; a "live" match for more than its format's longest length is suspect; every
   round id points at a match the store has; points sum to the round's scoring. Today's numbers
   (28 stuck, 1 stuck live, 184 dangling ids) would each have raised one.
5. **Freshness targets, measured.** Per kind of thing: live score within 60 s; result within
   10 min of the end; standings within 15 min of a round's end; rosters within a day. A cron
   writes the age of the oldest unmet target per source into a `health` table, and a page shows
   it. Lichess's `tour.dates`, round `startsAt` and `finished` make this exact for chess [ran].
6. **Backfill instead of hope.** Every day, list each live event's rounds at the source and
   fetch what the store lacks. Retention by event, not by match date; finished events kept
   (moved to a cold table if Convex reads are the worry).
7. **Provenance shown to the viewer.** A small "from Lichess, checked 2 min ago" on every table
   and match, a link to the official standings where the source names one, and a visible flag
   where two sources disagree ("Wikipedia says 2–1; PandaScore 2–0; checking"). Sofascore and
   FotMob show nothing of this; Lichess shows the source of every broadcast. It is cheap and it is
   what makes people trust numbers they cannot check.
8. **Corrections.** A "something's wrong?" control on every match and table that files what the
   viewer saw and what they say is right, with a link. The owner reviews; an accepted correction
   is stored as an override with its own provenance, and is dropped when the source agrees. With
   few users, the owner is the moderator; that is fine for years.
9. **Tests from real cases.** Every wrong thing found becomes a fixture: the Major playoff, the
   Hainan scoring, a team league. `format.test.ts` already works this way.

### 2.2 What it would take here

- Tables: `sourceIds`, `checks`, `health`, `overrides`, `reports` (corrections). All small.
- Crons: a daily backfill per source; a reconciliation per finished event; a health pass every
  ten minutes. Lichess politeness holds: the chess checks for 42 events took 3 minutes at one
  request every three seconds [ran].
- Convex cost: today's database I/O was already twice the free plan in November (DATA-SOURCES.md).
  Reconciliation reads are small next to that, but the plan is the real constraint: Convex's
  paid plan is the first money this needs [assume: price to confirm on
  [convex.dev/pricing](https://www.convex.dev/pricing)].
- Engineering: about two weeks for chess (standings and teams from the source, backfill,
  retention by event), one week for the identity map and checks, one week for health and the
  correction flow. [assume]

---

## 3. What a "proper platform" is

From [research/product-benchmark.md](research/product-benchmark.md), which has the links.

### 3.1 What the best products do well and badly

| Product                       | Does well                                                                           | Does badly                                                                                                      | Paid for by                                                           |
| ----------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| HLTV                          | Authority on CS: ranking, ratings, every match deep                                 | Cluttered, slow, betting ads; the app lacks the site's features                                                 | Betting affiliates (Better Collective, about 34.5 M € in 2020) [read] |
| Liquipedia                    | Completeness, every tier, history                                                   | Organised like a wiki: hard to find when things start; app rated 3.6                                            | Ads; data licensing (Enterprise)                                      |
| VLR.gg                        | Community, forums, pick'em                                                          | Odds on by default; users ask for calendars, follows, alerts and get "we never read anything" from staff [read] | Betting affiliates [2nd]                                              |
| bo3.gg                        | Modern, rich CS data                                                                | Betting; data closed                                                                                            | Betting affiliates [assume]                                           |
| Strafe                        | Multi-game calendar, personal feed, alerts, prediction game; 4.8 stars              | Alerts that did not name the game; people "uninstall between seasons" [read]                                    | Became a betting affiliate [read]                                     |
| Sofascore, FotMob, Flashscore | The benchmark for speed, a personal feed, granular alerts, clean live view (FotMob) | Ads, paywalls creeping in, alert settings that reset, betting even for paying users (Flashscore) [read]         | Ads incl. betting; ad-free tiers                                      |
| Lichess broadcasts            | Open data, no ads, live board with engine                                           | Finding the events you care about; no follow across events                                                      | Donations                                                             |
| Chess.com events              | Dashboard of games, results and standings in one view                               | "A bit of a mess" during big events [read]                                                                      | Memberships                                                           |
| lolesports.com                | **A "reveal spoilers" button on every result** [read]                               | Removed match histories in 2019; next-round teams still spoil                                                   | Riot                                                                  |
| start.gg                      | Official brackets for many games                                                    | Built for organisers, not viewers                                                                               | Registration fees                                                     |

### 3.2 What followers want, and what makes it daily

From what users ask for (the VLR thread is the clearest list) and complain about:

1. When does my team play, in my time — **and in my own calendar**.
2. Tell me when it starts — alerts that are on time and say which game.
3. Don't spoil it — hide results, and hide who went through.
4. Just the score, fast — no clutter.
5. Remember me — follows, a feed of my things.
6. A reason to come back between matches — rankings, recaps, a light prediction game.

Kiming already does 1 (in-app), 4 and 5. **Table stakes it lacks**: alerts and calendar sync.
**Differentiators within reach**: one feed for esports and chess together; spoiler control that
also hides bracket progress (nobody does that); no betting at all; provenance shown.

### 3.3 Features, in order

| #   | Feature                                                                                                              | Why                                                                                                       | Effort                                                           |
| --- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 1   | Truth fixes of section 1.1 and the checks of section 2                                                               | Everything else rests on it                                                                               | 3–4 weeks                                                        |
| 2   | Calendar feed (.ics) per account and per team or event                                                               | Asked for everywhere; served today only by a third-party Liquipedia scraper [read]; one Convex HTTP route | Days                                                             |
| 3   | Spoiler mode, global and per follow, that also hides advancement                                                     | Rare; the leak through brackets is unsolved elsewhere                                                     | 1–2 weeks                                                        |
| 4   | Web push for follows: "starts in 15 min", "live now", results only if asked, never a spoiler, always the game's name | The habit loop. iPhone needs the site installed to the home screen                                        | 2 weeks; Web Push and a service worker are new pieces to approve |
| 5   | Installable site (manifest, icons, offline shell)                                                                    | Needed for iPhone push; stands in for an app                                                              | Days                                                             |
| 6   | Where to watch and the VOD after, spoiler-safe                                                                       | Turns Kiming into the place you go before watching                                                        | Days                                                             |
| 7   | Daily digest at a chosen hour                                                                                        | Brings people back                                                                                        | 1 week (email is a new service)                                  |
| 8   | Rankings pages (Valve's for CS2; others where official)                                                              | Reading between matches                                                                                   | Days                                                             |
| 9   | Depth pages: CS2 maps for Majors, League detail as it is, chess teams                                                | Uses the free depth of section 1                                                                          | 2–3 weeks                                                        |
| 10  | Pick'em with points only, no prizes, no odds                                                                         | Reason to return; must stay clearly not gambling                                                          | 3 weeks                                                          |
| —   | Forums, news, fantasy, native apps, a public API                                                                     | Low value for one person, or forbidden by upstream licences (an API would redistribute others' data)      | Not now                                                          |

---

## 4. Paths from here

### Path A — "The one you can trust" (free data, non-commercial)

- **What**: everything in 3.3 rows 1–9; free depth from section 1; chess and League as the
  showpieces because their data is complete and official; CS2 and Rocket League at series level
  with Major maps from Wikipedia and dated lineups from Valve.
- **Needs**: data at no cost; about three months of the owner's evenings [assume]; money only for
  Convex's paid plan as reads grow; legal: stay non-commercial, credit every source (Lichess,
  PandaScore, Leaguepedia and Wikipedia under CC BY-SA, Riot Open Access, Valve).
- **Gives**: a site that is right, current, and has the two features (calendar, alerts) people
  ask for and do not get elsewhere without betting clutter.
- **Risks**: no income; the depth gap in CS2 stays visible to the people who care most about CS2;
  every free source can change its terms (GRID's Open Access for CS disappeared this way).

### Path B — "Licensed depth" (pay for data, earn to cover it)

- **What**: Path A, plus PandaScore Historical for CS2 (400 € a month), later Rocket League or a
  GRID media plan; a supporter tier (3–5 € a month is the norm: Tracker.gg 3.99 $ [read]) or
  sponsorship to pay for it.
- **Needs**: about 5,000 € a year for one game, before Convex; a business (Gewerbe) and
  terms of service; every non-commercial source must then be replaced or licensed (Riot: GRID's
  paid plan; the lolesports feed: dropped).
- **Gives**: maps, scores and player lines for every CS2 event; a reason for CS fans to switch.
- **Risks**: 400 € a month needs over 100 supporters at 4 € to break even [assume]; data must be
  deleted if the subscription ends (PandaScore 6.5); betting money, the way the big sites pay for
  themselves, is narrow in Germany (no betting ads next to live scores, §5 GlüStV 2021 [read in the
  benchmark notes]) and is against what makes Kiming different.

### Path C — "Kiming keeps its own record" (first-party data)

- **What**: a curated layer Kiming owns: prize splits and slots from organiser posts, transfers
  with dates from official announcements, organisers and venues, corrections from viewers; later
  CS2 demos parsed in-house if HLTV grants a licence.
- **Needs**: hours of data entry every week, or a few trusted contributors; a review flow (the
  `overrides` table of section 2); for demos a worker outside Convex (Cloudflare can host it, a
  parser runs in WebAssembly [read]) and storage of 10–30 GB a week of tier-1 demos [2nd].
- **Gives**: what no API gives anyone for free: dated transfers, prize by place, "what this place
  leads to", across games. Over time, a licence of its own Kiming can grant.
- **Risks**: it is a second job; quality depends on care; Liquipedia's lead is fifteen years of
  volunteers.

### Path D — "Best where the data is open" (focus)

- **What**: make chess and League the best following experience anywhere (both have complete,
  official, open data), add Trackmania if Nadeo's services allow it, keep CS2 and Rocket League
  as schedules and results.
- **Needs**: chess team leagues, standings from the source, game pages; Riot Open Access instead
  of the unofficial feed.
- **Gives**: a clear identity (over-the-board chess has no good follower's app; Lichess lists
  broadcasts but does not let you follow players across events [assume from the benchmark]).
- **Risks**: the owner's own interest in CS2 and Rocket League is left underserved.

### Recommendation

**Path A now, with D's emphasis and C's cheapest pieces; B as a decision with a trigger.**

Reasons: the verified errors of 1.1 hurt more than the missing depth, and fixing them costs only
time. The habit features (calendar, alerts, spoilers) are what people say they want and do not
get, and they need no new data. Chess and League are where Kiming can already be the best, so
they show what the whole site should feel like. Paying for CS2 depth before anyone uses the site
buys data for nobody; the trigger should be use (for example 300 weekly users, or 50 who follow a
CS2 team), and at that point PandaScore Historical is the clean choice, BALLDONTLIE the cheap one
with its rights caveat.

### First steps, in order

1. **Chess from the source** (1–2 weeks): read `/broadcast/{id}/players` and
   `/teams/standings` in the backend; show the organiser's score and rank; team competitions as
   team tables; recount stored events once; store `tour.info.website` and `standings` as the
   organiser and an "Official standings" link.
2. **Nothing lost, nothing missing** (1 week): retention by event; a daily backfill of rounds;
   clear digests of pruned events. Re-run `scripts/research/chess-check.mjs` until it reports no
   score differences.
3. **Health page and invariants** (1 week): the checks of 2.1 items 4–5, visible at a private
   address.
4. **Calendar feed** (days).
5. **League from licensed sources** (days to a week): register for Riot Open Access and ask
   GRID about public display; on a yes, replace the unofficial feed where it overlaps. Add
   Leaguepedia's `RosterChanges` for dated transfers, through a bot account.
6. **Wikipedia for Majors and Valve's lineups for CS2** (1 week): map names and scores for the
   Major now running ends 13 December, so this is worth doing before then if possible.
7. **Spoiler mode, then push** (3–4 weeks).
8. **A few emails** (an hour): GRID about public display of Open Access data; HLTV about a demo
   or data licence for a non-commercial site; BLAST about RLCS data; FACEIT after reading its
   developer terms; chess-results.com about reading standings by program; trackmania.io's
   maintainer about its robots rule.
9. **Rocket League and Trackmania** (a week each, after the above): start.gg for RLCS game
   results; Nadeo's services for Cup of the Day.

---

## 5. Open questions for the owner

| #   | Question                                                                                                                                            | Recommended answer                                                                                                                                                                                                                                                          |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Stay non-commercial for now?                                                                                                                        | **Yes.** Every free source depends on it; decide again at the trigger in section 4                                                                                                                                                                                          |
| 2   | Is it acceptable that the app takes standings, ranks and tie-breaks from the organiser instead of computing them?                                   | **Yes.** The source is right where Bearing is wrong; compute only where the source says nothing, and say so                                                                                                                                                                 |
| 3   | Register for Riot Games Open Access (an account at GRID, accepting its terms) and ask GRID whether a public, non-commercial site may show the data? | **Yes, both.** It is official and free for this use, and would replace a feed with no terms at all; build on it only once GRID says yes to public display                                                                                                                   |
| 4   | Keep the unofficial lolesports feed for live League while Open Access delays live data by five minutes?                                             | **Yes, while non-commercial**, behind its switch; drop it the day Kiming earns anything                                                                                                                                                                                     |
| 5   | Pay for CS2 depth (PandaScore Historical 400 €/month, or BALLDONTLIE 39.99 $/month)?                                                                | **Not yet.** At the trigger, PandaScore for a commercial Kiming, BALLDONTLIE only for a non-commercial one and only after reading §11 of its terms with that risk in mind                                                                                                   |
| 6   | Send the emails of first step 8?                                                                                                                    | **Yes.** They cost nothing; the owner has to send them as a person. HLTV and GRID matter most                                                                                                                                                                               |
| 7   | Web Push (service worker, VAPID keys) and an email service for digests are new technology. Allowed?                                                 | **Push yes** (it is a web standard, no vendor); email later, and then Cloudflare Email Service if it fits, since Cloudflare is already in the stack                                                                                                                         |
| 8   | Keep finished events and their matches for good (cold storage) instead of sixty days?                                                               | **Yes for events, results and standings**; moves and in-game detail can still be pruned. History is half of what "proper" means                                                                                                                                             |
| 9   | Show tier-C events when a followed team plays in them?                                                                                              | **Yes**, for followed teams only; the home stays top tiers                                                                                                                                                                                                                  |
| 10  | Accept viewer corrections?                                                                                                                          | **Yes, reviewed by the owner**, stored as overrides with provenance                                                                                                                                                                                                         |
| 11  | Trackmania: create a separate Ubisoft account and service account for Nadeo's services, or leave Trackmania on sample data?                         | **Create it, after the chess and calendar work.** Cup of the Day is daily and is the regular pro calendar in 2026; label the big LAN events "results by hand" or leave them out. If not, take Trackmania off the list of games rather than show a sample as if it were real |
| 12  | Rocket League: make a start.gg token, and a ballchasing key?                                                                                        | **start.gg yes** (Opens and the 2027 qualifiers if they run there); ballchasing later, once there is a page that shows goals                                                                                                                                                |
| 13  | Leaguepedia: make a Fandom account with a bot password, as Fandom now asks?                                                                         | **Yes.** It is the source Bearing leans on most for League, and logged-out queries are being throttled                                                                                                                                                                      |

---

## 6. Further, without paying

The owner's answer to this report (2026-11-28): go ahead with the first steps, go far beyond
them, and pay for nothing unless it is really reasonable. This section is the plan for that.

### 6.1 Built the same day

On branch `research/next-steps`, tested, not yet deployed:

- **Chess from the organiser.** Standings, places with the organiser's tie-breaks, and scores as
  the organiser counts them come from Lichess (`/broadcast/{id}/players`); team competitions get
  the teams' table (`/teams/standings`), a team opens to its players; the organiser's site,
  official standings and rules are linked. Everyone in the table is a participant.
- **Nothing lost.** Retention is gone: no match, event or player is removed any more. The screens
  read the last sixty days at once; an older event, team or player is read by the page that shows
  it (`world:archive`). `repair:forgetLost` makes the sources hand over again every event whose
  matches were lost (the Dutch league's round 1, Rocket League's Worlds).
- **Nothing missing.** A chess backfill every six hours reads again what a round lacks.
- **Health.** `health:report` and a daily log: stuck, late, unchecked, missing.
- **Counter-Strike depth.** Map names and round scores for Majors from Wikipedia (credited); the
  playoff with a third-place match is no longer read as double elimination; Valve's lineup files
  date when each player started playing in their lineup.
- **Calendar feeds.** Per team, player, event, and a private one per account; spoiler-free.
- **Six emails drafted** in the owner's mailbox, unsent: GRID (public display of Riot Open
  Access), HLTV (non-commercial licence for map data or demos), BLAST (RLCS data), chess-results
  (reading standings), trackmania.io (its robots rule), PandaScore (a hobby rate for map data).

### 6.2 Depth Kiming can make itself

The richest free source is the results Kiming already has. Numbers it derives are its own; no
licence covers them and nobody can withdraw them.

| What                       | From                                                                                                                      | Gives                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| A rating for every team    | Every series PandaScore's free plan returns, years back (`/{game}/matches/past`, 100 a page) [read: in use for histories] | A ranking for League and Rocket League, which have no official one; one comparable across regions |
| A chance before each match | The rating                                                                                                                | "64 % Vitality", no odds, no betting                                                              |
| Form, streaks, upsets      | Results in the store and `histories`                                                                                      | Why a match matters, said in a mark, not a paragraph                                              |
| Chess accuracy per game    | Lichess's evaluations, already kept in `records`                                                                          | Who played well, not only who won                                                                 |
| What a result means        | The format reader (`format.ts`) and organisers' slots                                                                     | "Wins this and they are through"; what a place leads to                                           |

The rating is the largest piece: about a week. It needs a one-off read of past series per game
(about a hundred requests each at PandaScore's free allowance [assume: two years of tiers S–B])
and a job that updates it as results come in.

### 6.3 Free sources that need only an account

Each is free; each needs the owner to make an account or a key, because terms must be accepted
by a person:

| Source                 | Needs                       | Unlocks                                                                                                    |
| ---------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Riot Games Open Access | GRID account; GRID's answer | Official League data, replacing the unofficial feed                                                        |
| FACEIT Data API        | Developer key; terms read   | Map scores and player statistics for FACEIT-run Counter-Strike (ESL Challenger League, ESEA), tier 2 and 3 |
| start.gg               | Personal token              | Rocket League Opens and community events: brackets and game scores                                         |
| ballchasing.com        | Key                         | Rocket League goals and player statistics where replays are uploaded                                       |
| Nadeo services         | A separate Ubisoft account  | Trackmania Cup of the Day and weekly cups                                                                  |
| Leaguepedia            | Fandom bot password         | Dated transfers (`RosterChanges`), steadier queries                                                        |

### 6.4 What is worth paying for, if anything

A rule that matches "really reasonable": pay only for something no free source has, at most
about the price of a streaming subscription, month to month.

- **Convex's paid plan**, when the free plan's limits are reached; it keeps everything else
  running. [assume: price to read on convex.dev/pricing before deciding]
- **A hobby rate from PandaScore** for Counter-Strike map data, if the drafted email gets one.
- Not BALLDONTLIE (declined at 39.99 $ on 2026-11-16) and nothing at 400 € or more.

### 6.5 Next, in order

1. Deploy what is built (backend first, then the app), run `repair:forgetLost` and
   `lichess:backfill '{"days":30}'` once, and check `health:report`.
2. The owner sends the six emails and makes the accounts of 6.3.
3. Team ratings and match chances (6.2).
4. Spoiler mode, then push alerts: designs shown first, then built.
5. FACEIT, start.gg and Nadeo as their keys arrive.

---

## Appendix A: what was run today, and what came back

All on 2026-11-28, from this machine, one request at a time, with the client name
`research-client/1.0` and nothing personal. The store was read through the same public queries
the app uses (`world:frame`, `world:settled`, `world:live`, `world:detail`); nothing was written.
The scripts are on this branch under `scripts/research/`.

### A.1 What the store holds (`audit-store.mjs`, `audit-detail.mjs`)

Snapshot of production at 11:43 UTC (the owner's `world.json`) and again at 13:30 UTC.

| Game          | Events | Matches (finished) | Inside a finished game                                                                                 |
| ------------- | -----: | -----------------: | ------------------------------------------------------------------------------------------------------ |
| Chess         |     41 |      3,323 (3,232) | Moves, clocks and engine judgements: yes                                                               |
| CS2           |      4 |           147 (85) | 166 maps: **0 %** with a map name, **0 %** with a score, 0 % rounds, 0 % player lines. Only the winner |
| LoL           |      4 |          153 (153) | 339 games: 100 % draft, player lines, objectives, length (Leaguepedia and the lolesports feed)         |
| Rocket League |      1 |              0 (0) | RLCS World Championship 2026: the event is there with 47 match ids in its rounds; **no matches**       |
| Trackmania    |      0 |                  0 | –                                                                                                      |

- Rosters: CS2 218 stints and Rocket League 67, **none with a start date**; LoL 410, 64 % dated
  (Leaguepedia `Tenures`). No stint anywhere has an end, so no team has former players.
- Events: no organiser on any event; prize by place only for 3 LoL events; "what a place leads
  to" on none.
- Holes: 184 round entries point at matches the store no longer has; 72 rounds are empty.
- Stale: 28 chess games still "scheduled" 11 days after their time (Asian Nations Cup, Women);
  one Chinese League game "live" for 30 hours; the Dutch Meesterklasse last checked 162 hours
  ago while it is under way.
- Only four CS2 events of tiers S–B were in the store on a day with a Major running. That is
  the "up to ten editions per game" cut and PandaScore's tiering, not a fault, but it means
  tier-C events (where most teams play most weeks) are not followed at all.

**Why matches go missing (read from the code, consistent with what was seen).** Retention
(`convex/retention.ts`) deletes every match scheduled more than 60 days ago, whether or not its
event is still on. Ingestion skips anything whose fingerprint in `digests` has not changed, so a
deleted match whose source data has not changed is never written again. RLCS Worlds (ended
20 September) kept its shell and lost every match; the Dutch league, a season from September to
April, lost its first round.

### A.2 Chess against the organiser's own standings (`chess-check.mjs`)

For every chess event in the store, `GET https://lichess.org/broadcast/{tourId}/players` (and
`/teams/standings` where players carry a team), compared with what the store's finished games add
up to. Run twice: at 11:43 against the morning dump (time lag included) and at 13:30–13:33
against a fresh snapshot.

Result of the fresh run: **42 events, 1,635 players; 289 players' scores differ from the
organiser's, 54 players who have played are missing from the store entirely, 335 players' official
rank falls outside the band the store's order would give them, and 12 events are team
competitions whose team table the store does not have at all.**

The differences fall into four causes, each checked against the round list
(`GET https://lichess.org/api/broadcast/{tourId}`):

| Cause                                               | Example                                                                                                                                                                                                                    | Seen                               |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Rounds never fetched                                | President's Cup Tajikistan, Group A: rounds 1–7 have no matches in the store, 8–9 do                                                                                                                                       | 31 players absent, 47 scores wrong |
| Rounds deleted by retention while the event goes on | Dutch Meesterklasse: round 1 has 50 ids, 0 matches; last checked 162 h ago                                                                                                                                                 | 71 of 131 scores wrong             |
| The organiser's scoring                             | Hainan Danzhou Rapid: every round has `customScoring` 2/1 per win/draw; the store counted 1/½ (stored before that was read) — Wang Hao 15.5 official, 5.5 stored. Total Chess group stages: Firouzja 15 official, 6 stored | 8 + 8 + 24                         |
| Tie-breaks                                          | Organiser's rank differs from the store's own Sonneborn–Berger order among players level on points: Croatian league B, 57 of 66                                                                                            | 335                                |

And events where everything agreed: London Chess Classic Masters and Challengers, Jerusalem
Masters, the junior championships, the Spanish and Austrian team leagues (players' scores), the
Women's Chess Tour. The source is right; the store is not keeping up with it.

What the endpoints carry: `players` gives name, FIDE id, federation, rating, games played,
score, rating change, performance and the organiser's rank. It does **not** give the tie-break
values themselves. `teams/standings` gives each team's match points, game points, every match
with its opponent and result, and the players with their scores. `api/broadcast/{id}` gives in
`tour.info` the format in words, the time control, the location and time zone, the organiser's
website and a link to the official standings (often `chess-results.com`) — Bearing stores
"organiser" empty for every event while the source names it.

### A.3 How far live chess trails (`live-lag` check, 13:34 UTC)

76 live games across four rounds were compared position by position with
`/api/broadcast/-/-/{roundId}`: 63 identical, 13 a move or more behind. That matches the
thirty-second refresh: lists are at most half a minute behind, and a game's own page, which
listens to Lichess's stream, is not behind at all.

### A.4 The running Major against Wikipedia (`wiki-major.mjs`, 13:37 UTC)

`https://en.wikipedia.org/w/api.php?action=parse&page=PGL_Major_Singapore_2026&prop=wikitext`
(revision 1388501247, saved at 13:00 UTC, 37 minutes before it was read). Its 41
`{{Esports match}}` templates were matched to the store's 47 finished matches of the event.

- 40 matched; 6 of them not yet filled in on Wikipedia; **winners agree in 34 of 34**.
- Wikipedia adds **54 maps with name and score** that the store has only as "Map 1, won by…".
- 7 store matches found no partner, all from the latest day (Wikipedia not yet updated).
- Matching needed rules and aliases ("Ninjas in Pyjamas" / "NIP", "The MongolZ" /
  "TheMongolz", "FUT Esports" / "FUT"): the reason section 2 asks for an identity map.
- The infobox says "8-team single-elimination playoff"; the store has the playoff as
  `double-elim` with the explainer "Losing an early match does not end it here: the losers play
  on in elimination matches." Its rounds are Quarterfinals, Semifinals, 3rd place decider,
  Grand final.

### A.5 Commands

```sh
pnpm install --frozen-lockfile        # for convex/browser
node scripts/research/snapshot.mjs <env file with VITE_CONVEX_URL> <out.json>
node scripts/research/audit-store.mjs <world.json>
node scripts/research/audit-detail.mjs <world.json> <env file>
node scripts/research/chess-check.mjs <world.json>          # about 3 minutes, 1 request / 3 s
node scripts/research/wiki-major.mjs <world.json> "PGL Major Singapore 2026" "PGL Major Singapore 2026"
```

The env file holds only the public address of the production deployment. The source research of
the three notes in `docs/research/` was done by reading public pages and calling public,
unauthenticated endpoints; each note lists its commands and answers. No account was made, no
terms accepted, nothing paid.
