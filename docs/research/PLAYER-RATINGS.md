# Player ratings: can Kiming rate individual esports players properly?

Status: research only; nothing in the product is changed. Written 2026-12-04 on the branch
`t3/player-ratings-research`. It builds on [RATINGS-V2.md](RATINGS-V2.md) §6 (round 1: win
impact from team results is too unsure to rank players) and [RATINGS.md](RATINGS.md), and does
not repeat them. The inventory of per-player data *sources* (free and paid, prices, terms) is
round 2's job in RATINGS-V2.md; this document is about *method*. Every number about data comes
from a script in `scripts/research/ratings/players/` (§4.3 says how to run them).

<!-- SUMMARY -->

## 1. The question

The owner wants player ratings only if they can be done properly, with terms and measures that
have a real scientific basis. That splits into four questions:

1. What do the literature and the documented industry systems do, what do they assume, and how
   were they validated (§2)?
2. What makes a player rating "proper", and how should Kiming test one (§3)?
3. On data Kiming can get for free and gently (Dota 2 from OpenDota, League from Leaguepedia),
   which methods pass those tests (§4–§5)?
4. Per game: which method, what minimum data, achievable or not, and what to show instead
   (§6); then a design, a build plan and the owner's decisions (§7–§8).

Chess is individual already and out of scope. Words used below: a **map** is one game of a
series (a League "game", a Dota 2 "match" on OpenDota); a **line** is one player's statistics on
one map; **win impact** is a player's part in a team's results read from who played (no
statistics); **performance** is read from a player's lines.

## 2. Literature and documented systems

### 2.1 Two families and their hybrids

Hvattum (2019) and Hvattum & Gelade (2021) frame the field well. **Top-down** ratings start
from the team's results and divide them among the players who were on the field (plus-minus,
adjusted plus-minus, TrueSkill's team of players). **Bottom-up** ratings value what each player
did (box scores, possession or action values, win probability added) and sum it. Hybrids use one
as the prior or extra evidence for the other (box-score priors for plus-minus; TrueSkill 2).

The two families fail in opposite ways. Top-down ratings measure what matters (winning) but can
only tell players apart when line-ups vary: players who always play together share one number,
and the prior decides how it is split (collinearity). Bottom-up ratings separate players easily
but measure what was counted, which is not the same as what wins, and the counts depend on the
team (a strong team's players get more kills) and the role (a support's statistics look nothing
like a carry's).

### 2.2 Plus-minus and regularised adjusted plus-minus (RAPM)

| Work | Model | Data it needs | How validated | Known weaknesses |
|---|---|---|---|---|
| Rosenbaum (2004), basketball | **Adjusted plus-minus (APM)**: the point margin of each stint regressed on +1/−1 indicators of the ten players on court | play-by-play with substitutions (who was on court, the score at each change) | face validity; standard errors reported | huge standard errors; collinear line-ups |
| Sill (2010), basketball | **RAPM**: APM with a ridge (Gaussian prior) penalty, λ chosen by cross-validation | as above | out-of-sample prediction of stint margins: ridge beats unregularised APM, which overfits | shrinks everyone toward average; prior decides for collinear players |
| Macdonald (2011, 2012), hockey | ridge APM for goals, shots, Fenwick, Corsi | shift-level play-by-play | out-of-sample error; year-to-year stability | goals are rare; shot proxies needed |
| Gramacy, Jensen & Taddy (2013), hockey | **regularised logistic regression** of *which side scored each goal* on who was on the ice, with team effects; Laplace (lasso-type) priors | every goal with the skaters on the ice | posterior intervals; most players are not distinguishable from average | only goals; many players' effects are exactly 0 under the lasso |
| Thomas, Ventura, Jensen & Ma (2013), hockey | competing-process hazard model of goal rates on players on ice | shifts and goal times | out-of-sample likelihood | complex; needs event times |
| Fearnhead & Taylor (2011), basketball | Bayesian APM with hierarchical priors, separate offence/defence | play-by-play | predictive checks | as RAPM |
| Deshpande & Jensen (2016), basketball | Bayesian regression of the **change in win probability** over each shift on players on court | play-by-play plus a win-probability model | posterior summaries; a ranking that differs from box-score fame | win-probability model is an input; collinearity remains |
| Kharrat, McHale & Peña (2020), football | plus-minus in **expected goals** and points, ridge | event data with substitutions | correlation with outcomes; prediction of match results | few substitutions in football, so few line-up changes |
| Matano, Richardson, Pospisil, Politsch & Qin (2023), football | **augmented APM**: Bayesian APM with FIFA video-game ratings as the prior mean | line-ups and results, plus an outside rating | predicts match outcomes better than APM and than the FIFA ratings alone | result depends on the outside rating |
| Clark, Macdonald & Kloo (2020), Dota 2 | Bayesian APM on **gold difference** (argued to be a continuous stand-in for wins), player effects then used to forecast games | professional maps with line-ups and gold | forecasts games better than models on common team-level statistics (abstract) | gold is a proxy; pro rosters change little |
| Xu & Moka (2024), CS:GO (preprint) | ridge, elastic-net, logistic and Bayesian (HLTV Rating 2.0 as prior mean) plus-minus per map | HLTV big-event maps 2018–2023 | correlation of predicted and realised plus-minus on held-out maps (p-values only) | no opponent or team adjustment in the text; no effect sizes |

What it assumes: a side's strength is the **sum or mean of its players' effects** (plus a team or
home term), effects are constant within the window, and the response (goals, points, wins, gold)
is what we want to credit. What it needs: **who was on the field for each unit of play**. In
esports the unit is the map: line-ups change only between maps and rarely inside a series, so
identification comes almost entirely from **transfers and substitutions**. Hvattum's (2019)
review notes that every successful RAPM in the literature relies on many line-up changes per game
(basketball, hockey); football, with three substitutions, is already hard, and esports has none
inside a map.

### 2.3 Wins above replacement (WAR) and win shares

WAR systems convert a player's run, point or expected-point contributions into wins and subtract
what a freely available **replacement-level** player would add: openWAR (Baumer, Jensen &
Matthews 2015) for baseball and nflWAR (Yurko, Ventura & Horowitz 2019) for American football,
both open and both reporting **resampled uncertainty**; earlier, Win Shares (James & Henzler
2002). They assume (a) contributions can be valued in a common currency (runs, expected points),
(b) a contribution to that currency converts to wins at a known rate, and (c) a replacement level
can be defined. Baseball meets (a) best, because a plate appearance is nearly a one-on-one event;
football needs play-by-play with expected-points models. openWAR's authors validate by the spread
of resampled WAR and by its correlation with team wins; nflWAR by year-to-year stability of its
components. In esports there is no public equivalent: the "currency" (round wins in CS, gold or
win probability in MOBAs) exists, but crediting it to individuals needs event-level data (§2.4).

### 2.4 Possession value, action value and win probability added

Football and basketball value **each action** by how it changes the chance of a good outcome:
expected possession value in basketball (Cervone, D'Amour, Bornn & Goldsberry 2016), **VAEP**
(Decroos, Bransen, Van Haaren & Davis 2019: the change in the probabilities of scoring and
conceding in the next actions), **expected threat (xT)** (Singh 2019; compared with VAEP by Van
Roy, Robberechts, Decroos & Davis 2020), and expected possession value in football (Fernández,
Bornn & Cervone 2021). PlayeRank (Pappalardo et al. 2019) learns weights for event counts from
their relation to match outcomes and ranks players **within roles** found by clustering. They
assume a model of the state (pitch position, possession, time) that predicts outcomes well, and
that credit for a change belongs to the player who acted. They need event or tracking data. They
are validated by the calibration of the underlying outcome model, by stability over seasons and
(PlayeRank) by agreement with scouts. Their weakness: what a player enables without touching the
ball is invisible, and team context still shapes which actions are available.

The esports analogues:

- **CS and Valorant, win probability added (WPA) per round.** Xenopoulos, Doraiswamy & Silva
  (2020) model the round-win probability from the state (map, time, equipment, players alive,
  health, bomb) on 70 million events from 4,682 professional LAN demos (test log-loss 0.535 for
  XGBoost, against 0.692 for the map's base rate), and credit each damage event's change in
  probability to the attacker (and its negative to the victim). Month to month, WPA per round
  correlated 0.40 for 479 players, against 0.38 for kill/death ratio, 0.30 for KAST and 0.29 for
  HLTV Rating 2.0. The industry has followed: Leetify's rating is the average change in round-win
  probability credited to the player (Leetify, n.d.), and **HLTV Rating 3.0** (August 2025) added
  "Round Swing", the change in win probability around each kill given map, side and economy, and
  made its other parts economy-adjusted (HLTV 2025). Needs: round- and event-level data (demos).
- **League of Legends, win probability from the game state.** Maymin (2021) builds a live
  win-probability model from tracked positions and values kills and deaths by the change in win
  probability ("smart kills" and "worthless deaths"), which explain team results far better than
  raw kills and deaths. Needs: timelines or positions, not end-of-game lines.
- **Dota 2, gold and experience.** Live win prediction from net-worth and experience
  differences reaches high accuracy within minutes in professional games (Hodge et al. 2021);
  Clark, Macdonald & Kloo (2020) credit players with gold differential (§2.2). OpenDota's
  per-minute gold and experience series (`gold_t`, `xp_t`) would allow a per-player
  "gold added" measure; end-of-map lines do not.

### 2.5 Skill models that separate individuals inside teams

- **TrueSkill** (Herbrich, Minka & Graepel 2006): each player has a Gaussian skill; a team's
  performance is the **sum** of its players' performances; Bayesian updates by message passing.
  Validated by predicting outcomes of matchmade Xbox games. In fixed professional rosters it
  inherits the collinearity of plus-minus.
- **TrueSkill 2** (Minka, Cleven & Zaykov 2018): adds **individual statistics (kills, deaths) as
  extra evidence** about skill, plus experience, squad and quitting effects; on Halo 5 it raised
  the accuracy of predicting matches from 52% to 68%. This is the cleanest published test of the
  hybrid idea: statistics are worth keeping exactly insofar as they improve the forecast.
- **Weng–Lin** (Weng & Lin 2011, JMLR) gives closed-form Bayesian updates for teams of players
  (the basis of OpenSkill).
- **How to combine players into a team**: Dehpanah, Ghori, Gemmell & Mobasher (2021) compared
  sum, maximum and minimum of players' ratings in Elo, Glicko and TrueSkill on online games and
  found the maximum predicted best there (matchmade strangers; untested for fixed pro rosters).
- **PandaSkill** (De Bois, Parmentier, Puget, Tanti & Peltier 2025, preprint by PandaScore):
  League, 37,388 professional games 2019–2024 from Leaguepedia. A per-role model maps a game's
  end-of-game statistics to a win probability; that is turned into a 0–100 percentile
  "performance"; OpenSkill then ranks the ten players of each game by it, *without the result*.
  Validated by predicting game outcomes (65.6% accuracy, small gains over outcome-only ratings;
  70.1% against 67.4% between regions) and by 80.6% agreement with experts. Note that its
  performance model predicts each game's result from that same game's statistics (90.7%
  accuracy), which measures how much the statistics follow the result, not skill.
- **SIDO** (Zhang & Naidu 2024, preprint): hierarchical Bayesian models of gold and damage per
  game phase with player, champion and ally/enemy effects, in high-ranked solo queue (where
  teammates are random, so individuals are identified); validated with Franks et al.'s
  meta-metrics (§3); explicitly *not* validated on professional play.

### 2.6 Roles

Every serious system compares a player with their role. PlayeRank (Pappalardo et al. 2019)
clusters roles from events and ranks within them. In Dota 2, Eggert, Herrlich, Smeddinck &
Malaka (2015) classify roles from behaviour, and Demediuk, York, Drachen, Walker & Block (2019)
label each hero's role in a game from movement, resource priority and ability use, showing that
analysis per role is more accurate. STRATZ's IMP compares a player with others on the same hero
and position (STRATZ 2021); SiegeGG normalises its rating by operator averages (SiegeGG, n.d.);
Oracle's Elixir publishes League statistics as **shares** of the team's totals (gold, damage)
and as differences to the lane opponent at 10 and 15 minutes. Two different questions hide in
"role": *standardisation* (put a support's numbers on the same scale as a carry's) and
*fairness* (does the top of the ranking contain every role, or only the role the metric favours?).

### 2.7 Esports performance papers

Beyond those above: Xia, Wang & Zhou (2019) study which in-game factors go with winning in Dota
2; Novak, Bennett, Pluss & Fransen (2020) model the outcome of 119 games of the 2018 League World
Championship from 14 team statistics (tower share and inhibitors carry most of it); Sapienza,
Zeng, Bessi, Lerman & Ferrara (2018) show that individual performance in Dota 2 changes over a
session; Hodge et al. (2021) predict professional Dota 2 games live; Makarov, Savostyanov,
Litvyakov & Ignatov (2018) predict CS:GO and Dota 2 results with TrueSkill-type player ratings.
None of them publishes a validated *professional player rating* with year-to-year reliability
and out-of-sample forecasting gains; the preprints PandaSkill and Xu & Moka come closest.

### 2.8 Documented industry systems

| System | Game | What it is | Published validation |
|---|---|---|---|
| HLTV Rating 1.0 (2010), 2.0 (2017), 2.1, 3.0 (2025) | CS | 2.0: kills, survival, KAST, damage (ADR) and an "impact" part, each scaled so 1.00 is average; 3.0 replaces impact by Round Swing (win probability) and multi-kills, and adjusts for economy (HLTV 2017, 2025) | weights stated for 3.0 (kills 25%, Round Swing 33% after the October 2025 update); no published out-of-sample or reliability test; 2.0's exact formula was never published |
| Leetify Rating | CS | mean change in round-win probability credited to the player, split among killer, damage dealers, flash assists and traded players (Leetify, n.d.) | probability model recalibrated on CS2 professional matches; no published reliability |
| VLR.gg rating 1.0 (2022), 2.0 (2024) | Valorant | linear combination of kill, death, assist, damage and (1.0 only) survival parts, fights weighted by players alive, trades and economy; scaled to mean 1.0, SD ⅓ (VLR.gg 2022, 2024) | none published; the authors call 1.0 "no substitute for a detailed statistical analysis" |
| Oracle's Elixir | League | per-game statistics, shares and lane differences (no single rating) | none (descriptive) |
| STRATZ IMP | Dota 2 | "Individual Match Performance": a neural network over 28 inputs, scaled −50 to +50 against the same hero and position (STRATZ 2021) | none published |
| OpenDota | Dota 2 | statistics and percentile "benchmarks" per hero; no rating | – |
| SiegeGG Rating | Siege | statistics normalised by operator and weighted (opening kills, trades, KOST, multi-kills, plants/defuses) (SiegeGG 2019, n.d.) | none published |
| Dexzy Rating / BLAST.tv RL rating | Rocket League | scoreboard statistics per minute (goals, assists, saves, shots); BLAST's version weights by an expected-goals model (Dexzy 2017; BLAST, n.d.) | none published |
| Liquipedia | all | results and rosters; no rating | – |

None of the industry ratings publishes the two tests that matter (§3): whether it holds from one
period to the next once team changes are accounted for, and whether it improves forecasts of
games not yet played. That does not make them wrong; it means Kiming cannot borrow their
validity.

### 2.9 What the literature agrees on

1. **Top-down ratings are more valid where they are identified.** In football, Hvattum & Gelade
   (2021) found plus-minus ratings more reliable and better at forecasting match results than
   bottom-up ratings built from actions. TrueSkill 2's gain came from adding statistics *to*
   a results model, not from replacing it.
2. **Priors from statistics help results models** (box-score priors in basketball's RPM; Matano
   et al. 2023; Xu & Moka 2024), because results alone cannot split collinear players.
3. **Raw statistics carry the team and the result.** Players on winning teams accumulate kills
   and gold; shares and differences to the direct opponent remove part of that (Oracle's
   Elixir's practice; §5.3 measures how much).
4. **Event-level values (WPA, VAEP) beat counts only modestly in stability** (CS: 0.40 against
   0.38 for kill/death month to month) but are better grounded, because they are in the currency
   of winning.
5. **Validation is rare outside the academic papers**, and even there it is often only face
   validity (top-10 lists that "pass the eye test").

## 3. What makes a player rating "proper"

### 3.1 Criteria from the literature

A rating is a measurement, so the measurement literature applies. Messick (1995) treats
validity as one question with several kinds of evidence (content, internal structure, relations
to other variables, consequences); sports analytics has made that concrete:

- **Discrimination** (Franks, D'Amour, Cervone & Bornn 2016): does it tell players apart within a
  season beyond chance? Measured as the share of between-player variance in the observed spread,
  i.e. a reliability.
- **Stability** (Franks et al. 2016): does it hold from one season to the next? A skill should;
  a measure of luck or of the team should not survive a change of team.
- **Independence** (Franks et al. 2016): does it say something other measures do not?
- **Reliability and validity** (Hvattum & Gelade 2021): reliability as the agreement of ratings
  from disjoint samples; validity as the ability to **forecast match results** out of sample.
- **Shrinkage and uncertainty**: estimates from few games must be pulled toward the mean (Efron &
  Morris 1975; Brown 2008 showed it predicts the second half of a baseball season better), and an
  honest rating carries an interval (openWAR, nflWAR report resampled intervals).
- **Proper scoring**: forecasts are judged by proper scoring rules such as log-loss (Gneiting &
  Raftery 2007), compared paired on the same games with dependence taken into account (Diebold &
  Mariano 1995; block bootstrap, Künsch 1989), as Kiming's team study does (RATINGS-V2.md §2.3).

### 3.2 Kiming's test battery

A player rating may be shown as a **rating** (a number that ranks players and claims to measure
skill) only if it passes all of P1–P6 on data the method has not seen. Otherwise it is shown as
**statistics** (what happened, per role, with sample sizes), never as a ranking of skill.

| Test | Question | Measure | Pass |
|---|---|---|---|
| **P1 Reliability** | Is it a property of the player within a year? | split-half correlation within a calendar year (odd/even maps), Spearman–Brown to the full year; maps needed for 0.7 | year reliability ≥ 0.7 at the minimum sample shown, and the minimum sample stated |
| **P2 Stability across teams** | Is it the player's, or the team's? | year-to-year correlation for players who **changed team**, beside those who stayed | movers ≥ 0.4 and not far below stayers (a score that holds only for stayers carries its team) |
| **P3 Result independence** | Does it just restate the scoreboard? | mean score in won minus lost maps (in SDs); correlation of a player's yearly mean with the team's win rate | reported; a measure where most of the spread is the team's result fails P2 anyway |
| **P4 Role fairness** | Can a support rank as high as a carry? | mean and spread of yearly ratings per role; share of each role in the top 50 | means within ±0.1 SD across roles; every role 10–30% of the top 50 |
| **P5 Predictive validity** | Does it know something about games not yet played? | walk-forward map forecasts: log-loss of the best results model **with** the players' ratings minus **without**, test window 2025-01 to 2026-11, paired, block bootstrap over weeks; overall and where a roster changed | a gain whose 95% interval is below 0 against Kiming's team model, at least where rosters changed |
| **P6 Honest uncertainty** | Are its intervals right? | coverage of the stated 80% interval for the next period's value | 75–85% |

P5 is the hard one, and the one the industry never reports. It is also the right one for Kiming:
the owner's rule for ratings (RATINGS-V2.md) is that a rating is what forecasts; a "player rating"
that does not improve the forecast of the player's next games knows nothing a team rating does
not, or knows something that does not matter for winning.

## 4. Data and protocol

### 4.1 Dota 2: OpenDota's explorer

OpenDota offers a public read-only SQL interface over its database (`/api/explorer`). One
request per month, with each map's ten lines packed into one row, read every map of the leagues
OpenDota rates "premium" or "professional" from 2021-01 to 2026-11: **125,469 maps in 71
requests** (about 140 MB, 4 s apart; the per-map `/matches/{id}` route Kiming's job uses would
have needed 125,000 requests, six weeks of the free daily allowance). A second pass of 71
requests read each player's gold, experience and last hits at minute 10 (`pull-opendota-lane.mjs`).
Kept: maps with both team ids, ten account ids and at least 10 minutes: **118,734**.

| Year | Maps | Teams | Players | Players with 20+ maps |
|---|--:|--:|--:|--:|
| 2021 | 16,045 | 1,908 | 8,239 | 1,376 |
| 2022 | 23,614 | 1,498 | 6,463 | 1,539 |
| 2023 | 29,603 | 1,456 | 5,982 | 1,494 |
| 2024 | 24,951 | 1,821 | 6,420 | 1,305 |
| 2025 | 18,694 | 1,906 | 6,974 | 1,132 |
| 2026 (to Nov) | 5,827 | 765 | 2,676 | 469 |

(`inventory.ts`.) OpenDota's "professional" tier reaches down to third-tier leagues, so this is
broader than Kiming's tiers S–B; it covers 2026 thinly because OpenDota has tiered few of 2026's
leagues. **Roles** are not in the data: a map's positions 1–5 come from each player's lane
(`lane_role`) and farm (the most last hits in the safe lane is position 1, in the off lane 3, the
mid laner 2, the others supports 4 and 5 by farm), and a player's role in a year is then the
position played most often that year. After that, 59–77% of sides field five distinct roles
(stand-ins and role swaps make up the rest).

### 4.2 League: Leaguepedia's Cargo tables

<!-- LOL DATA -->

### 4.3 Protocol

The windows are round 1's (RATINGS-V2.md §2.2): **warm-up** before 2022 (ratings learn, nothing
is scored; the `win` weights of §5.1 are fitted here), **tuning** 2022–2024 (every combination's
coefficients are fitted here), **test** 2025-01 to 2026-11 (read once). Settings were fixed
before the test was read (half-life 180 days, prior 15 maps, Elo K 24 for teams and 16 for
players); §5.4 shows other settings only as a sensitivity check. Forecasts are compared by
log-loss, paired on the same maps, with 95% intervals from a block bootstrap over weeks.

```sh
# data (gentle: ~75 + ~75 OpenDota explorer requests 4 s apart; ~600 Leaguepedia requests 15 s apart)
RATINGS_DATA=~/kiming-ratings-data node scripts/research/ratings/players/pull-opendota.mjs
RATINGS_DATA=~/kiming-ratings-data node scripts/research/ratings/players/pull-opendota-lane.mjs
RATINGS_DATA=~/kiming-ratings-data node scripts/research/ratings/players/pull-leaguepedia.mjs
# studies (add --max-old-space-size=8000 for Dota 2)
RATINGS_DATA=~/kiming-ratings-data node scripts/research/ratings/players/inventory.ts       # §4
RATINGS_DATA=~/kiming-ratings-data node scripts/research/ratings/players/reliab.ts dota2|lol   # §5.2
RATINGS_DATA=~/kiming-ratings-data node scripts/research/ratings/players/forecast.ts dota2|lol # §5.3
RATINGS_DATA=~/kiming-ratings-data node scripts/research/ratings/players/ship.ts dota2|lol     # §5.4 base, cached
RATINGS_DATA=~/kiming-ratings-data BASE=ship,pelo node scripts/research/ratings/players/forecast.ts dota2|lol
```

## 5. Experiments

### 5.1 The candidates

Bottom-up, from each player's line on a map, every score a z-score against the player's role
(Dota 2 positions 1–5; League Top, Jungle, Mid, Bot, Support) measured on the two quarters before
the map's quarter, so that a score never sees the future and follows patches:

| Score | What it is | Literature or practice |
|---|---|---|
| `box` | mean of the z-scores of per-minute kills, deaths (−), assists, gold, farm, damage to heroes; Dota 2 also experience, tower damage, healing, wards, stuns; League also vision score | box-score ratings: HLTV 2.0, VLR, SiegeGG, Oracle's Elixir's per-minute statistics |
| `boxhero` | `box` against the same role **and hero/champion** (where it has 30+ lines) | STRATZ IMP |
| `share` | the player's share of the team's kills+assists (kill participation), deaths (−), gold, damage, farm, wards/vision | Oracle's Elixir's shares |
| `opp` | gold, experience, farm, damage, vision and kills−deaths per minute **minus the opponent in the same role** | lane differentials (GD@15) over the whole map |
| `lane` | gold, experience, last hits at **minute 10** minus the same-role opponent's (Dota 2) | Oracle's Elixir's GD@15/XPD@15/CSD@15 |
| `win` | the `box` z-scores weighted per role by a logistic regression of the map's result on them (fitted on 2021 only) | PandaSkill's performance model, STRATZ IMP |

Top-down, from results and line-ups only:

| Rating | What it is | Literature |
|---|---|---|
| `rapm` | per calendar year, ridge logistic regression of each map's result on +1/−1 indicators of the ten players (λ = 3) | Sill 2010; Gramacy et al. 2013 |
| `hybrid` | `rapm` shrunk toward a prior mean from the player's own mean `box` (slope fitted across players) | RPM's box-score prior; Matano et al. 2023 |
| `pelo` | online: an Elo per player, a side being the mean of its five, every player moved by K·(result − forecast) | TrueSkill's mean; Kiming's players' parts in online form |

For forecasts, a player's **performance rating** is the exponentially weighted mean of their
past map scores (half-life 180 days) shrunk toward the role average by a prior worth 15 maps
(empirical Bayes; 15 is about (1 − ρ)/ρ for a single map's reliability ρ ≈ 0.06 found in §5.2).
A side's value is the mean of its five players.

### 5.2 Is it the player's? Reliability, stability, roles (P1–P4, P6)

Players with 20+ maps in a calendar year, 2021–2025, medians over the years (`reliab.ts`).
"Moved" means the team the player played most for differs between the two years.

**Dota 2** (about 1,100–1,500 such players a year, median 95 maps each):

| Score | Year reliability (P1) | Maps for 0.7 | Year→next r: stayed / **moved** [n] (P2) | Won − lost, in map SDs (P3) | r with team's win rate (P3) | Top 50 by role, pos 1–5 (P4) | 80% interval holds next year (P6) |
|---|--:|--:|---|--:|--:|---|--:|
| `box` | 0.86 | 35 | 0.50 / **0.40** [1,119 / 2,158] | 1.19 | 0.56 | 12 10 12 8 8 | 53% |
| `boxhero` | 0.76 | 70 | 0.50 / **0.37** | 1.09 | 0.56 | 18 6 11 8 7 | 58% |
| `share` | **0.90** | **25** | 0.50 / **0.47** | **0.03** | **0.06** | 16 15 10 3 6 | 47% |
| `opp` | 0.84 | 43 | 0.47 / **0.33** | 1.21 | 0.66 | 10 13 18 3 6 | 59% |
| `lane` | 0.84 | 41 | 0.33 / **0.22** | 0.37 | 0.40 | 4 15 18 6 7 | 62% |
| `win` | 0.75 | 72 | 0.55 / **0.35** | 1.54 | 0.78 | 11 10 9 8 12 | 61% |
| `rapm` (results only) | 0.70 | 97 | 0.64 / **0.38** | – | 0.64 | – | – |
| `hybrid` (RAPM, box prior) | 0.70 | 95 | 0.62 / **0.38** | – | 0.66 | – | – |

<!-- LOL RELIAB -->

What it says:

- **Within a year, every statistic-based score is reliable** (0.75–0.90 over a season's ~95
  maps; 25–70 maps reach 0.7). Win impact from results reaches 0.70 only because teammates share
  it: its split halves agree largely because the same team won in both.
- **Across a change of team, none holds well.** For players who moved, year-to-year
  correlations are 0.22–0.47, against 0.33–0.64 for those who stayed. The best is `share`
  (0.47 / 0.50: almost no drop), the only score whose stability does not depend on staying.
  Results-only win impact (`rapm`) falls from 0.64 to 0.38: much of it was the team.
- **Box scores restate the result.** A player's `box` is 1.2 SDs higher in won maps than in lost
  ones, and a player's yearly `box` correlates 0.56 with the team's win rate (`win`, built to
  follow winning, 0.78). `share` is free of that (0.03 SD; r = 0.06), as it must be: a share is
  measured against one's own team.
- **Role fairness differs.** `box` and `win` spread the top 50 across all five positions;
  `share`, `opp` and `lane` hardly admit supports (3–7 of 50 for position 4 or 5): standardising
  within role equalises means and spreads, but not who stands out at the top.
- **Intervals from one year are too narrow.** An empirical-Bayes 80% interval for next year's
  mean holds only 47–62% of the time: players' levels move between years by more than sampling
  noise. An honest interval must add that drift (or be built from the year-to-year spread).

### 5.3 Does it improve forecasts? (P5)

Walk-forward map forecasts, test window 2025-01 to 2026-11, log-loss (lower is better); Δ is the
paired difference to the base with its 95% interval; "roster changed" are maps where a side
fielded a player with fewer than 3 maps for that team in the 60 days before (`forecast.ts`).

**Dota 2**, 24,521 test maps (11,959 with a changed roster). Against a team Elo:

| Model | Test log-loss | Δ, all | Δ, roster changed | Δ, settled |
|---|--:|---|---|---|
| team Elo | 0.6653 | base | base | base |
| player Elo from results (`pelo`) | **0.6449** | **−0.0204** [−0.0237, −0.0170] | **−0.0294** [−0.0347, −0.0239] | −0.0118 [−0.0152, −0.0085] |
| `box` alone | 0.6741 | +0.0089 [+0.0052, +0.0124] | +0.0015 | +0.0159 |
| team + `box` | 0.6602 | −0.0051 [−0.0064, −0.0038] | −0.0087 | −0.0017 |
| team + `opp` | 0.6590 | −0.0062 [−0.0076, −0.0049] | −0.0103 | −0.0024 |
| team + `boxhero` | 0.6598 | −0.0055 [−0.0067, −0.0042] | −0.0095 | −0.0016 |
| team + `win` | 0.6608 | −0.0045 [−0.0060, −0.0029] | −0.0094 | +0.0001 |
| team + `lane` | 0.6622 | −0.0031 [−0.0040, −0.0021] | −0.0046 | −0.0016 |
| team + `share` | 0.6638 | −0.0015 [−0.0021, −0.0008] | −0.0022 | −0.0008 |

Against the player Elo (`team + pelo`, 0.6449), adding any performance rating:

| Added | Δ, all | Δ, roster changed | Δ, settled |
|---|---|---|---|
| `box` | −0.0003 [−0.0008, +0.0003] | −0.0006 [−0.0015, +0.0003] | −0.0000 |
| `boxhero` | −0.0004 [−0.0009, +0.0001] | −0.0008 [−0.0015, +0.0000] | −0.0000 |
| `opp` | −0.0003 [−0.0009, +0.0004] | −0.0005 [−0.0016, +0.0006] | −0.0001 |
| `lane` | −0.0003 [−0.0008, +0.0002] | −0.0002 [−0.0009, +0.0005] | −0.0004 |
| `share` | −0.0001 [−0.0005, +0.0002] | −0.0000 [−0.0007, +0.0006] | −0.0002 |
| `win` | +0.0001 [−0.0004, +0.0007] | −0.0002 [−0.0012, +0.0006] | +0.0005 |
| `box` + `share` + `opp` | −0.0003 [−0.0010, +0.0004] | −0.0004 [−0.0015, +0.0007] | −0.0002 |

Sensitivity (read on test, so not a choice): a shorter memory (half-life 90 days, prior 5 maps)
gives `box` −0.0007 [−0.0014, −0.0000] overall and −0.0014 where rosters changed; a longer one
(365 days, prior 30) gives −0.0001. Recent statistics carry a trace of form, nothing more.

What it says:

- **Players matter, and results alone find it.** Rating each player from results and averaging
  the five beats rating the team by 0.020 log-loss, most where rosters changed (0.029), because a
  player's record follows them to the next team (round 1 found the same inside the shipped model).
- **Statistics know less than results, and nothing beyond them.** On top of a team Elo,
  statistics help (−0.0015 to −0.0062), mostly by the same mechanism, carrying players across
  roster changes. On top of the player Elo, no performance rating adds anything distinguishable
  from zero. This is TrueSkill 2's test (§2.5), and in professional Dota 2 it fails.

<!-- SHIP RESULTS -->

## 6. Per game: method, minimum data, verdict

Three levels of data decide what is possible:

- **L1, line-ups only** (who played each series or map; Kiming has this for every game from
  PandaScore, per event): only top-down win impact. It improves team forecasts (round 1, and
  `pelo` in §5.3) but cannot tell teammates apart: P1/P2 fail for individuals (round 1: median
  deviation ~300 points; year-to-year r ≈ 0.3).
- **L2, per-map lines** (kills, deaths, gold, damage per player per map): bottom-up scores
  standardised by role, as tested in §5. Reliable within a year, but (§5.3–5.4) they add little or
  nothing to forecasts beyond L1, so they are **statistics**, not a skill rating.
- **L3, round- or event-level data** (every kill with the game state; minute-by-minute gold):
  win-probability-added or laning measures (§2.4) in the currency of winning. The literature's
  best candidate for a proper rating; for Kiming, only Dota 2's minute-10 values (`lane`) are
  free, and they were tested.

<!-- PER GAME -->

## References

Peer-reviewed first; then preprints; then documented industry systems (web pages, as read on
2026-12-04).

**Peer-reviewed**

- Baumer, B. S., Jensen, S. T., & Matthews, G. J. (2015). openWAR: An open source system for evaluating overall player performance in Major League Baseball. *Journal of Quantitative Analysis in Sports*, 11(2), 69–84. https://doi.org/10.1515/jqas-2014-0098
- Brown, L. D. (2008). In-season prediction of batting averages: A field test of empirical Bayes and Bayes methodologies. *Annals of Applied Statistics*, 2(1), 113–152. https://doi.org/10.1214/07-AOAS138
- Cervone, D., D'Amour, A., Bornn, L., & Goldsberry, K. (2016). A multiresolution stochastic process model for predicting basketball possession outcomes. *Journal of the American Statistical Association*, 111(514), 585–599. https://doi.org/10.1080/01621459.2016.1141685
- Clark, N., Macdonald, B., & Kloo, I. (2020). A Bayesian adjusted plus-minus analysis for the esport Dota 2. *Journal of Quantitative Analysis in Sports*, 16(4), 325–341. https://doi.org/10.1515/jqas-2019-0103
- Decroos, T., Bransen, L., Van Haaren, J., & Davis, J. (2019). Actions speak louder than goals: Valuing player actions in soccer. *Proceedings of KDD 2019*, 1851–1861. https://doi.org/10.1145/3292500.3330758
- Dehpanah, A., Ghori, M. F., Gemmell, J., & Mobasher, B. (2021). Evaluating team skill aggregation in online competitive games. *IEEE Conference on Games (CoG 2021)*. https://doi.org/10.1109/CoG52621.2021.9618994
- Demediuk, S., York, P., Drachen, A., Walker, J. A., & Block, F. (2019). Role identification for accurate analysis in Dota 2. *Proceedings of AIIDE*, 15(1), 130–138. https://doi.org/10.1609/aiide.v15i1.5235
- Deshpande, S. K., & Jensen, S. T. (2016). Estimating an NBA player's impact on his team's chances of winning. *Journal of Quantitative Analysis in Sports*, 12(2), 51–72. https://doi.org/10.1515/jqas-2015-0027
- Diebold, F. X., & Mariano, R. S. (1995). Comparing predictive accuracy. *Journal of Business & Economic Statistics*, 13(3), 253–263. https://doi.org/10.1080/07350015.1995.10524599
- Efron, B., & Morris, C. (1975). Data analysis using Stein's estimator and its generalizations. *Journal of the American Statistical Association*, 70(350), 311–319. https://doi.org/10.1080/01621459.1975.10479864
- Eggert, C., Herrlich, M., Smeddinck, J., & Malaka, R. (2015). Classification of player roles in the team-based multi-player game Dota 2. *Entertainment Computing – ICEC 2015*, LNCS 9353. https://doi.org/10.1007/978-3-319-24589-8_9
- Fearnhead, P., & Taylor, B. M. (2011). On estimating the ability of NBA players. *Journal of Quantitative Analysis in Sports*, 7(3). https://doi.org/10.2202/1559-0410.1298
- Fernández, J., Bornn, L., & Cervone, D. (2021). A framework for the fine-grained evaluation of the instantaneous expected value of soccer possessions. *Machine Learning*, 110, 1389–1427. https://doi.org/10.1007/s10994-021-05989-6
- Franks, A. M., D'Amour, A., Cervone, D., & Bornn, L. (2016). Meta-analytics: tools for understanding the statistical properties of sports metrics. *Journal of Quantitative Analysis in Sports*, 12(4), 151–165. https://doi.org/10.1515/jqas-2016-0098
- Gneiting, T., & Raftery, A. E. (2007). Strictly proper scoring rules, prediction, and estimation. *Journal of the American Statistical Association*, 102(477), 359–378. https://doi.org/10.1198/016214506000001437
- Gramacy, R. B., Jensen, S. T., & Taddy, M. (2013). Estimating player contribution in hockey with regularized logistic regression. *Journal of Quantitative Analysis in Sports*, 9(1), 97–111. https://doi.org/10.1515/jqas-2012-0001
- Herbrich, R., Minka, T., & Graepel, T. (2006). TrueSkill™: A Bayesian skill rating system. *Advances in Neural Information Processing Systems 19* (NIPS 2006), 569–576.
- Hodge, V. J., Devlin, S., Sephton, N., Block, F., Cowling, P. I., & Drachen, A. (2021). Win prediction in multi-player esports: Live professional match prediction. *IEEE Transactions on Games*, 13(4), 368–379. https://doi.org/10.1109/TG.2019.2948469
- Hvattum, L. M. (2019). A comprehensive review of plus-minus ratings for evaluating individual players in team sports. *International Journal of Computer Science in Sport*, 18(1), 1–23. https://doi.org/10.2478/ijcss-2019-0001
- Hvattum, L. M., & Gelade, G. A. (2021). Comparing bottom-up and top-down ratings for individual soccer players. *International Journal of Computer Science in Sport*, 20(1), 23–42. https://doi.org/10.2478/ijcss-2021-0002
- Kharrat, T., McHale, I. G., & Peña, J. L. (2020). Plus–minus player ratings for soccer. *European Journal of Operational Research*, 283(2), 726–736. https://doi.org/10.1016/j.ejor.2019.11.026
- Künsch, H. R. (1989). The jackknife and the bootstrap for general stationary observations. *Annals of Statistics*, 17(3), 1217–1241. https://doi.org/10.1214/aos/1176347265
- Macdonald, B. (2012). Adjusted plus-minus for NHL players using ridge regression with goals, shots, Fenwick, and Corsi. *Journal of Quantitative Analysis in Sports*, 8(3). https://doi.org/10.1515/1559-0410.1447
- Makarov, I., Savostyanov, D., Litvyakov, B., & Ignatov, D. I. (2018). Predicting winning team and probabilistic ratings in "Dota 2" and "Counter-Strike: Global Offensive" video games. *Analysis of Images, Social Networks and Texts (AIST 2017)*, LNCS 10716. https://doi.org/10.1007/978-3-319-73013-4_17
- Matano, F., Richardson, L., Pospisil, T., Politsch, C. A., & Qin, J. (2023). Augmenting adjusted plus-minus in soccer with FIFA ratings. *Journal of Quantitative Analysis in Sports*, 19(1), 43–49. https://doi.org/10.1515/jqas-2021-0005
- Maymin, P. Z. (2021). Smart kills and worthless deaths: eSports analytics for League of Legends. *Journal of Quantitative Analysis in Sports*, 17(1), 11–27. https://doi.org/10.1515/jqas-2019-0096
- Messick, S. (1995). Validity of psychological assessment. *American Psychologist*, 50(9), 741–749. https://doi.org/10.1037/0003-066X.50.9.741
- Novak, A. R., Bennett, K. J. M., Pluss, M. A., & Fransen, J. (2020). Performance analysis in esports: modelling performance at the 2018 League of Legends World Championship. *International Journal of Sports Science & Coaching*, 15(5–6), 809–817. https://doi.org/10.1177/1747954120932853
- Pappalardo, L., Cintia, P., Ferragina, P., Massucco, E., Pedreschi, D., & Giannotti, F. (2019). PlayeRank: Data-driven performance evaluation and player ranking in soccer via a machine learning approach. *ACM Transactions on Intelligent Systems and Technology*, 10(5), 59. https://doi.org/10.1145/3343172
- Sapienza, A., Zeng, Y., Bessi, A., Lerman, K., & Ferrara, E. (2018). Individual performance in team-based online games. *Royal Society Open Science*, 5(6), 180329. https://doi.org/10.1098/rsos.180329
- Thomas, A. C., Ventura, S. L., Jensen, S. T., & Ma, S. (2013). Competing process hazard function models for player ratings in ice hockey. *Annals of Applied Statistics*, 7(3), 1497–1524. https://doi.org/10.1214/13-AOAS646
- Weng, R. C., & Lin, C.-J. (2011). A Bayesian approximation method for online ranking. *Journal of Machine Learning Research*, 12, 267–300.
- Xenopoulos, P., Doraiswamy, H., & Silva, C. T. (2020). Valuing player actions in Counter-Strike: Global Offensive. *2020 IEEE International Conference on Big Data*, 1283–1292. https://doi.org/10.1109/BigData50022.2020.9378154 (preprint arXiv:2011.01324)
- Xia, B., Wang, H., & Zhou, R. (2019). What contributes to success in MOBA games? An empirical study of Defense of the Ancients 2. *Games and Culture*, 14(5), 498–522. https://doi.org/10.1177/1555412017710599
- Yurko, R., Ventura, S., & Horowitz, M. (2019). nflWAR: a reproducible method for offensive player evaluation in football. *Journal of Quantitative Analysis in Sports*, 15(3), 163–183. https://doi.org/10.1515/jqas-2018-0010

**Conference papers without peer-reviewed journal versions, and preprints**

- De Bois, M., Parmentier, F., Puget, R., Tanti, M., & Peltier, J. (2025). PandaSkill – Player performance and skill rating in esports: Application to League of Legends. arXiv:2501.10049. https://arxiv.org/abs/2501.10049
- Macdonald, B. (2011). An improved adjusted plus-minus statistic for NHL players. *MIT Sloan Sports Analytics Conference*.
- Minka, T., Cleven, R., & Zaykov, Y. (2018). TrueSkill 2: An improved Bayesian skill rating system. Microsoft Research Technical Report MSR-TR-2018-8.
- Rosenbaum, D. T. (2004). Measuring how NBA players help their teams win. 82games.com.
- Sill, J. (2010). Improved NBA adjusted +/− using regularization and out-of-sample testing. *MIT Sloan Sports Analytics Conference*. https://www.sloansportsconference.com/research-papers/improved-nba-adjusted-using-regularization-and-out-of-sample-testing
- Singh, K. (2019). Introducing Expected Threat (xT). https://karun.in/blog/expected-threat.html
- Van Roy, M., Robberechts, P., Decroos, T., & Davis, J. (2020). Valuing on-the-ball actions in soccer: a critical comparison of xT and VAEP. *AAAI-20 Workshop on Artificial Intelligence in Team Sports*.
- Xu, H., & Moka, S. (2024). Rating players of Counter-Strike: Global Offensive based on plus/minus value. arXiv:2409.05052. https://arxiv.org/abs/2409.05052
- Zhang, A. X., & Naidu, P. (2024). The SIDO performance model for League of Legends. arXiv:2403.04873. https://arxiv.org/abs/2403.04873
- James, B., & Henzler, J. (2002). *Win Shares*. STATS Publishing.

**Documented industry systems**

- BLAST (n.d.). Rating explained (Rocket League). https://blast.tv/rl/news/rating-explained
- Dexzy (2017). Player Efficiency Rating in Rocket League. https://medium.com/@dexzy_RL/player-efficiency-rating-in-rocket-league-7e8631bb814a
- HLTV (2017). Introducing Rating 2.0; (2025) Introducing Rating 3.0 and its October 2025 update. hltv.org (secondary reports: https://www.dust2.us/news/64901/hltv-launches-rating-30, https://dust2.us/news/67183/hltv-releases-update-for-rating-30)
- Leetify (n.d.). Leetify Rating explained. https://leetify.com/blog/leetify-rating-explained
- SiegeGG (2019). Player rating rebalance. https://siege.gg/blog/946-player-rating-rebalance ; (n.d.) Support value in Siege explained with the new rating model. https://siege.gg/news/support-value-in-siege-explained-with-the-new-rating-model
- STRATZ (2021). IMP is back. https://medium.com/stratz/imp-is-back-9a4280f34d62
- VLR.gg (2022). VLR.gg player rating explained. https://www.vlr.gg/post/1680114/vlr-gg-player-rating-explained ; (2024) VLR Rating 2.0 update. https://www.vlr.gg/post/4025796/vlr-rating-2-0-update
