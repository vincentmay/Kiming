# Ratings v2: research for the best rating Kiming can build

Status: research only; nothing in the product is changed. Round 1 was written 2026-12-04 on
the branch `t3/ratings-v2-research`. Round 2, also 2026-12-04, on `t3/ratings-v2-research-round-2`,
answers the owner's eleven follow-up questions (§1) in sections marked "(round 2)" and revises
the summary, §11 (design), §12 (build plan) and §13 (decisions) in place; what changed there is
marked **[Round 2]**. It builds on [RATINGS.md](RATINGS.md) (the 2026-11-30 study, called "v1"
below) and does not repeat it. Every number about Kiming's data comes from a script in
`scripts/research/ratings/v2/` (§2.4 says how to run them); none was typed in by hand.

## Summary

### Recommendations

1. **One rating system for every game, not one per game.** Keep the shipped Bradley–Terry
   smoother of maps with players' parts (`strength.ts`) as the base. Use one shared setting:
   half-life **180 days** (now 120), players on, plus League's league part (as now). Tuning
   settings or calibration per game bought nothing out of sample (§4.4, §4.5). **[Round 2]** Add
   a **region part** per home region, one shared spread for every game: it helps in five games
   and never hurts, and the gain sits where regions meet (CS2 −0.019 log-loss on its
   cross-region test maps) (§4.8).
2. **Blend it 70/30 with an online player Elo.** The smoother is the best single model, but an
   online player rating knows something it doesn't. **[Round 2]** The partner changes from round
   1's Kalman filter to a **player Elo** (K = 24 per map, a side = mean of its line-up; the
   method of the parallel player study, PLAYER-RATINGS.md): equally good (±0.0005 in five games),
   and simpler. The weight, now chosen on 2022–2024 only, is again 0.7 for every game. Forecast
   from the blended chances; show the blended points (§4.10). With region parts, the proposed
   forecast beats the shipped model in **all six games** by 0.004 to 0.019 log-loss on the
   2025–2026 test window, and the site before 2026-12 by 0.024 to 0.074 (§4.11).
3. **Compare games only as chances, never as points.** The scale is nearly calibrated in every
   game (slopes 0.87–1.05; §3.2), so "#1 leads #2 by 28 points" means a 54% chance per map in
   any game. Absolute levels, whole-table spreads and percentiles are not comparable. No #1 has
   been 300 points ahead of #2 since 2020: the largest leads were 63–136 points, a 59–69%
   chance per map (§3). **[Round 2]** Keep 1500 per game and FIDE's unit: the top 10's level
   drifts 80–340 points across years, so a fixed "elite" anchor would mislead (§3.5). No
   organisation rating; at most an organisation card without a total (§3.4).
4. **Fix the table, not the forecast, for inactivity and rosters.** No decay: in most games
   teams back from a break do _better_ than forecast. **[Round 2]** Active windows per game: a
   series in the last **90 days** in CS2, Dota 2 and Rocket League, **120 days** in League,
   Valorant and Siege (their off-seasons are long), greyed to 180 (§5.6). A team's core is a
   **majority** of its last line-up (3 of 5; 2 of 3 in Rocket League); when the core plays for
   another team, "roster left (to X)" at once (§5.7). Join renamed ids (SKT → T1). Most stale
   top-10 places were identity breaks, not inactivity (§5).
5. **No player ranking from team results.** Win-impact parts are too unsure (median deviation
   ~300 points) and correlate only ~0.3 from year to year. Keep them inside the team model.
   Build a performance rating from free per-map lines for League (Leaguepedia) and Dota 2
   (OpenDota). Show it as a rating only if it improves forecasts. **[Round 2]** Every per-player
   source and its price is listed (§6.5); a proper player rating is achievable for League and
   Dota 2, partly for Rocket League, not for Valorant yet, and not for CS2 (paid data only) or
   Siege (§6.6).
6. **Treat form as description.** Form, momentum and streaks add nothing to the shipped
   strength's forecasts (they did to the old Glicko-2). Show "results against expectation"
   and a peak (best one-year average), labelled as what happened (§7). **[Round 2]** No
   importance or stage weights either: they made forecasts worse in every game tested. Finals
   are closer than ratings say in CS2 and Dota 2; say so in the info sheet, don't model it
   (§4.9).
7. **Chess: FIDE's lists plus a Kiming live rating per time control.** Mix a player's rapid or
   blitz rating with their classical one, then update after every round (K = 45). That
   forecasts better than FIDE's own list in every time control (3-way log-loss −0.0065; rapid
   −0.0125, blitz −0.0108). A rating from Kiming's games alone is worse in classical. All-time:
   an Edo/TTT-style smoother over Lumbra, shown as dominance over one's era (§8). **[Round 2]**
   Feed the live rating only FIDE-rated events (online events pushed one live blitz rating to
   3229). One overall number forecasts worse than the lists in every time control: show it as
   a view only (classical 4/7, rapid 2/7, blitz 1/7) (§8.6). Active: a game in the last 12
   months, per time control (§8.7). From FIDE take the unit, a prior for newcomers and a spread
   check, not its K schedule, 400-point cap or floors (§8.5).
8. **Keep history as derived, versioned data.** Store a point per team per match day ("as known
   then") for charts and a monthly smoothed path ("as known now") for peaks. Keep all years on
   R2 and rebuild when the model changes (§9). **[Round 2]** Every "as known now" fit must read
   each past month with that month's line-up (§9.4).
9. **[Round 2] An "Eras" page per game, as dominance over one's era**: the best 12-month spans
   by mean chance against the rest of the top 10, the longest runs at #1 and the largest leads
   (Astralis 2018–19, SK telecom T1 2015, Gen.G 2024, Team Secret 2020, Fnatic 2023, W7M 2023,
   Karmine Corp 2025). No cross-game "greatest ever" (§7.5).

Build order (§12): settings, region parts, blend and calibration check → table rules → history
→ views (eras, results against expectation) → chess live rating → player performance (League,
Dota 2) → Trackmania → all-time chess. The owner's decisions are in §13.

### Ten findings

1. **A smoother and a filter together beat either alone, in every game.** The 70/30 blend
   gained −0.0070 (CS2), −0.0045 (League), −0.0104 (Dota 2), −0.0061 (Valorant), −0.0062
   (Siege) and −0.0135 (Rocket League) on the test window against the shipped model, all with
   intervals below 0 (§4.6).
2. **Smoothing and players matter; the model family barely does.** Without players,
   TrueSkill, Weng–Lin and the Kalman filter are within ~0.004 of each other and 0.008–0.035
   worse than the smoother. Elo and Glicko-2 on maps are no clear improvement on the old site
   (§4.3).
3. **The shipped model is 0.018–0.055 log-loss better than the site before 2026-12** in every
   game on the test window (§4.3).
4. **Per-game tuning buys almost nothing.** A 180-day half-life beats 120 in all six games on
   test (−0.0015 to −0.0064). The league part helps only League. Players' parts help clearly
   in CS2, League, Dota 2 and Rocket League and are neutral in Valorant and Siege (§4.4).
5. **Calibration holds without correction.** A stretch per game gains at most 0.0008.
   LAN/online stretches make forecasts worse; tier and best-of stretches change nothing
   (§4.5).
6. **Leads at the top are modest and comparable as chances.** The median #1–#2 lead is 19–40
   points (53–56% per map). Today's leaders are 14–28 points clear, and only 57–63% likely to
   be truly ahead (§3.2).
7. **Inactivity is already priced in.** Back after 30–89 days, teams win 1.6–3.6 points more
   often than forecast in League, Dota 2 and Valorant. Only CS2's returners after 90+ days do
   worse (−3 points), and a tuned decay helps there by a negligible amount (§5.3).
8. **Stale top-10 places are rare (under 5% of places; Rocket League 9%).** The worst cases are
   identity breaks: PandaScore files a renamed team under a new id (§5.4).
9. **"Hot hands" are in the old model, not the teams.** Form predicts beyond M0 in five games,
   and beyond the shipped strength in none (β ≤ 0) (§7.1).
10. **Chess: the three FIDE lists together, made live, beat each list alone.** FIDE's blitz list
    is stale enough that a rating from Kiming's own games beats it in blitz (§8.2).

### Round 2 findings [Round 2]

1. **Region parts gain where regions meet.** On the test window, CS2's 1,842 cross-region maps
   gain −0.0189 and Dota 2's −0.0042; the whole test window −0.0009 to −0.0056 in CS2, Dota 2,
   Valorant and Rocket League, about 0 in Siege and League (whose league part already is a
   region term) (§4.8).
2. **Importance weights hurt.** Weighting tier S or finals up costs +0.0005 to +0.0037 in every
   game tested; finals ×2 cost +0.012 on Siege's finals (§4.9).
3. **Finals are less predictable in CS2 and Dota 2** (calibration slopes 0.78 and 0.68), but a
   stretch per stage beats one stretch for all by nothing (§4.9).
4. **A random walk beats the decay for a team alone** in CS2, League and Dota 2 (−0.003 to
   −0.008), and gains nothing once players' parts are in (§4.10).
5. **FIDE's K schedule improves Elo** by 0.003–0.008 but leaves it 0.016–0.041 behind the
   smoother (§4.10, §8.5).
6. **Rating players online from results beats rating teams** in five of six games on
   production's data, confirming the player study; as the smoother's partner it ties the
   Kalman filter (§4.10).
7. **The forecast follows roster changes on its own**: with players' parts the bias after a
   change stays within about ±1 point in four games; without them, rebuilt rosters cost up to
   0.070 log-loss (§5.7).
8. **League's and Valorant's off-seasons are long**: 84–86% of their teams idle for 90 days
   return, so a 90-day rule would grey their best teams every winter (§5.6).
9. **One overall chess number is worse** than a rating per time control, by 0.0006–0.0031 in
   every time control (§8.6).
10. **Levels drift; dominance does not.** The top 10's level moves 80–340 points across years;
    eras compare only as chances against one's own field (§3.5, §7.5).

## 1. What was asked, and what is new here

The owner asked for "the literal best rating system we can create", planned thoroughly, grounded
in peer-reviewed work and tested on Kiming's own data. Eight questions (one section each):

| §   | Question                                                                                |
| --- | --------------------------------------------------------------------------------------- |
| 3   | One shared system, or a model tailored to each game? Can gaps be compared across games? |
| 4   | Which core model is best for each game?                                                 |
| 5   | Inactivity and roster changes: who should stay #1?                                      |
| 6   | Ratings of individual players, and what free per-player data exists                     |
| 7   | "Power" views: form, momentum, peak, best of all time                                   |
| 8   | Chess: anything to add to FIDE's three lists? One overall rating? All-time ratings?     |
| 9   | Rating history: how to keep it and show it                                              |
| 10  | Trackmania and MCSR Ranked                                                              |

What changed since v1:

- **Every year, six games.** v1 had two years of CS2, League and Rocket League. Since
  2026-12-01 Kiming holds every PandaScore series of six games back to 2014 (216,678 series), with
  each series' league, event, stage and LAN flag, and 56,246 event line-ups. v1's conclusions
  are re-tested on four more years and three more games.
- **More models.** v1 compared Glicko-2, Elo and Bradley–Terry. v2 adds TrueSkill, Weng–Lin
  (OpenSkill), a simplified Kalman filter, each with and without players, and tests LAN, tier,
  margin, inactivity, form, momentum and streaks on top of the shipped model.
- **Chess at scale.** 744,380 broadcast games between two FIDE-identified players (2023–2026),
  each carrying the players' FIDE ratings as published at the time, and Lumbra's 10.7 million
  over-the-board games for the question of eras.

**Round 2** (the owner's follow-up of 2026-12-04, plus a request from the parallel player
study) asked eleven more questions; each is answered in a section marked "(round 2)":

| #   | Question                                                                                                                                              | §          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| 1   | Region and league strength, with inter-region play as the link                                                                                        | 4.8        |
| 2   | Every serious core option, and the blend: is 70/30 right, chosen on tuning only? Points or chances? An online player rating as partner (player study) | 4.10, 4.11 |
| 3   | FIDE's Elo as a teacher, and the scale's anchor                                                                                                       | 3.5, 8.5   |
| 4   | How long is "active", per game and per chess time control                                                                                             | 5.6, 8.7   |
| 5   | Roster changes per game (Rocket League has three players)                                                                                             | 5.7        |
| 6   | Event importance and stages                                                                                                                           | 4.9        |
| 7   | Every per-player data source, free and paid, and the method                                                                                           | 6.5, 6.6   |
| 8   | A rating for an organisation across games                                                                                                             | 3.4        |
| 9   | One overall chess rating                                                                                                                              | 8.6        |
| 10  | All-time and era dominance in every game                                                                                                              | 7.5        |
| 11  | Rating history, re-checked                                                                                                                            | 9.4        |

## 2. Data and protocol

### 2.1 Data

Read once from production on 2026-12-04, read-only (`pull.mjs --prod`, 55 calls of
`results:exportPage`; `pull-lineups.mjs --prod`, 29 calls of `ratings:changedLineups`): about
65 MB of reads, a small part of one day's free allowance. start.gg's sets are left out (v1 §15).

| Game             | Series | Teams | First   | Before 2022 | 2022–2024 | 2025–2026-11 | Decided | LAN flag known (LAN share) | Line-ups for both sides (2022+) | Bo1 / Bo3 / Bo5         |
| ---------------- | -----: | ----: | ------- | ----------: | --------: | -----------: | ------: | -------------------------: | ------------------------------: | ----------------------- |
| CS2 (with CS:GO) | 95,396 | 5,087 | 2016-01 |      25,707 |    40,866 |       28,823 |   99.5% |                  34% (17%) |                             97% | 32,821 / 61,550 / 656   |
| League           | 47,571 | 1,874 | 2014-06 |      21,854 |    17,594 |        8,123 |   98.5% |                  19% (31%) |                             93% | 26,569 / 15,628 / 4,674 |
| Dota 2           | 39,367 | 2,457 | 2015-10 |      18,410 |    13,160 |        7,797 |   91.8% |                  22% (14%) |                             89% | 4,360 / 30,684 / 985    |
| Valorant         | 18,610 | 1,919 | 2021-01 |       1,678 |    10,328 |        6,604 |   99.0% |                  36% (25%) |                             85% | 2,644 / 14,738 / 1,052  |
| Siege            |  8,487 |   635 | 2020-01 |       2,586 |     3,656 |        2,245 |   98.6% |                  28% (20%) |                             91% | 5,726 / 2,623 / 118     |
| Rocket League    |  7,247 |   587 | 2019-10 |       3,371 |     2,609 |        1,267 |   99.1% |                  21% (43%) |                             95% | 0 / 160 / 5,383         |

(`inventory.ts`.) Dota 2's undecided share is its best-of-twos. The LAN flag comes from the
stage's type and is known for a fifth to a third of series. Still missing everywhere: map
names, round scores and per-map player lines (except where Kiming enriches top-tier League,
Dota 2 and Rocket League games from Leaguepedia, OpenDota and ballchasing).

Chess: `~/kiming-history-data` (the history importer's canonical archive, scripts/history):
Lichess's broadcasts (CC BY-SA 4.0) and Lumbra's Gigabase (CC BY-NC 4.0). Both are read
locally; nothing is fetched.

### 2.2 Windows

Fixed before any v2 model was run:

- **Warm-up**, everything before 2022-01-01: results teach the models; nothing is scored.
- **Tuning**, 2022-01-01 to 2024-12-31: every setting is chosen here.
- **Test**, 2025-01-01 to 2026-11-30: read once for the chosen settings.

The walk-forward is v1's (§3.2): day by day, each day's series forecast from the days before.
The shipped model is walked as production runs it, a fit each day over the 730 days before it
(`REACH` in `convex/lib/ratings/walk.ts`). One caveat: v1 chose the shipped settings on
2025-06 to 2026-02, inside this test window, which flatters the shipped model a little against
the alternatives on test. Where it matters, the tuning window (which v1 never saw) is quoted too.

### 2.3 Measures

v1's (§3.3): log-loss first, Brier, accuracy, expected calibration error (ECE), paired
differences with 95% intervals from a block bootstrap over weeks (Künsch 1989), the standard way
of comparing two forecasters on the same events (Diebold & Mariano 1995 make the same point for
dependent errors). Added: the **calibration slope**, the b in y ~ σ(a + b · logit p) (Cox 1958):
1 is calibrated, below 1 over-confident.

### 2.4 Reproducing

```sh
# data, once (read-only; the CLI of any checkout with node_modules will do):
CONVEX_DEPLOYMENT=dev:fortunate-cassowary-371 node scripts/research/ratings/pull.mjs --prod
CONVEX_DEPLOYMENT=dev:fortunate-cassowary-371 node scripts/research/ratings/pull-lineups.mjs --prod
node scripts/research/ratings/v2/inventory.ts                       # §2.1
node scripts/research/ratings/v2/core.ts run <game|all> <spec…>      # §4, rows cached per model
node scripts/research/ratings/v2/select.ts <spec…>                   # §4.2, choice on tuning
node scripts/research/ratings/v2/core.ts report test <game|all> M0 <spec…>   # one game in full
node scripts/research/ratings/v2/select.ts compact|test $(cat scripts/research/ratings/v2/specs.txt)   # §4.2–4.3
node scripts/research/ratings/v2/select.ts vars bt:h=90 bt:h=180 bt:h=270 bt:h=180,lg=1.5 bt:p=0 bt:lg=1.5   # §4.4
BLEND_W=0.7 node scripts/research/ratings/v2/select.ts blend bt:h=180 kf:e=0.001,s0=1.2,p=1             # §4.6
node scripts/research/ratings/v2/scale.ts slope ship | top 2026-12-01 | leads   # §3
node scripts/research/ratings/v2/stretch.ts ship                    # §4.5
node scripts/research/ratings/v2/monthly.ts                         # tables at every month's end
node scripts/research/ratings/v2/inactive.ts cuts|remedy|audit      # §5
node scripts/research/ratings/v2/players.ts                         # §6
node scripts/research/ratings/v2/power.ts ship                      # §7
node scripts/research/ratings/v2/chess-v2.ts check|run              # §8
node scripts/research/ratings/v2/lumbra-eras.ts                     # §8.4
node scripts/research/ratings/v2/history-size.ts                    # §9
node --test scripts/research/ratings/v2/                            # the harness's own tests
```

Specs name models by their settings (`core.ts`'s header): `M0` is the site before 2026-12
(Glicko-2 on series, weekly), `ship` the shipped strengths with production's per-game options,
`bt:h=180,p=0,lg=1.5` a strengths variant, `ts:` TrueSkill, `wl:` Weng–Lin, `kf:` the Kalman
filter, `elo:` and `elomov:` Elo, `g2:` Glicko-2 on maps. Run times on this machine: the filters
take seconds; the shipped model 15 s (Rocket League) to 38 minutes (CS2) per walk.

**Round 2** (`RATINGS_DATA` points at the data copy; `CACHED_ONLY=1` makes a script use only
cached walks and fail instead of starting an hours-long one; `GAMES=cs2,lol` limits a run):

```sh
export RATINGS_DATA=C:/Users/vmay1/kiming-ratings-data CACHED_ONLY=1
node scripts/research/ratings/v2/core.ts run <game> "bx:ra=0.25" "bx:ra=0.5" "bx:pd=30,rw=0.2,h=365" "elok:k0=40,k1=16,n=30" pelo:k=24
BASE=bt:h=180 node scripts/research/ratings/v2/select.ts vars "bx:ra=0.25" "bx:ra=0.5" "bx:rgt=1.5"   # §4.8
node scripts/research/ratings/v2/round2.ts regions bt:h=180 "bx:ra=0.5"     # §4.8, same vs cross region
node scripts/research/ratings/v2/round2.ts stages bt:h=180 "bx:wf=1.5,wp=1.25"  # §4.9
node scripts/research/ratings/v2/round2.ts stagecal bt:h=180 | stagefit bt:h=180  # §4.9
node scripts/research/ratings/v2/round2.ts blend bt:h=180 kf:e=0.001,s0=1.2,p=1   # §4.10.4
node scripts/research/ratings/v2/round2.ts stack bt:h=180 kf:e=0.001,s0=1.2,p=1 pelo:k=24
node scripts/research/ratings/v2/round2.ts versus bt:h=180 kf:e=0.001,s0=1.2,p=1 pelo:k=24   # §4.10.3
node scripts/research/ratings/v2/round2.ts final "bx:ra=0.5|lol=bx:lg=1.5,ra=0.5" pelo:k=24 0.7   # §4.11
node scripts/research/ratings/v2/orgs.ts | anchor.ts | activity.ts | rosters.ts   # §3.4, §3.5, §5.6, §5.7
node scripts/research/ratings/v2/eras.ts all          # §7.5 (ERA_RA=0.25 for the region-adjusted run)
node scripts/research/ratings/v2/chess-r2.ts overall | activity   # §8.6, §8.7
node scripts/research/ratings/v2/spread.ts run && node scripts/research/ratings/v2/spread.ts report   # §4.12 (all games)
DRIFT="block + τ 50" node scripts/research/ratings/v2/spread.ts drift   # §4.12, the chance's drift
node scripts/research/ratings/v2/startgg-real.ts   # v1 §15.6, on a copy with start.gg's sets
```

New specs: `bx:` the research copy of the smoother (`strength-x.ts`) with region parts (`ra`),
a league prior by region and tier (`rgt`), a random walk in periods (`pd`, `rw`), importance
weights (`ws`, `wa`, `wb`, `wf`, `wp`); `elok:` Elo with a FIDE-style K schedule (`elo2.ts`);
`pelo:` the player Elo (`pelo.ts`). In `final`, `a|lol=b` uses spec b for League.

## 3. One system for every game, or one per game?

### 3.1 What the literature says

- **A common probability scale is the standard way to compare sports.** Lopez, Matthews &
  Baumer (2018) fit one state-space model to the NFL, NBA, MLB and NHL, each league with its own
  parameters (spread of team strength, week-to-week change, home advantage), and compare the
  leagues on one scale: the chance that the better team wins. Aoki, Assunção & Vaz de Melo
  (2017) measure "skill against luck" the same way across sports, and Ben-Naim, Vazquez &
  Redner (2006) by the frequency of upsets. None of them compares _ratings_ across sports; all
  compare _chances_.
- **Tailored and shared at once is partial pooling.** One model form for every game, each game
  with its own settings, settings that are poorly determined pulled towards the others'
  (hierarchical models, Gelman et al. 2013 ch. 5). That is what v1 already does inside a game
  (tier → league → team).
- **Calibration makes a scale mean the same thing.** A logistic scale means "a gap of 173.7
  points is a factor e in the odds of winning a map" only if the model is calibrated. A
  model that is over-confident in one game stretches that game's gaps. The standard fix is a
  stretch of the log-odds fitted on past forecasts (Platt 1999; Niculescu-Mizil & Caruana 2005).

### 3.2 On Kiming's data

**Calibration slopes** of the shipped model (`scale.ts slope ship`; 1 = calibrated, below 1 =
over-confident, i.e. gaps too big):

| Game          | Window |     n | Calibration slope b [95% CI] (1 = calibrated; < 1 over-confident) |
| ------------- | ------ | ----: | ----------------------------------------------------------------- |
| CS2           | tuning | 40685 | 0.928 [0.900, 0.958]                                              |
| CS2           | test   | 28708 | 0.905 [0.869, 0.939]                                              |
| League        | tuning | 17347 | 1.017 [0.971, 1.054]                                              |
| League        | test   |  8103 | 1.019 [0.962, 1.066]                                              |
| Dota 2        | tuning | 11822 | 0.871 [0.818, 0.929]                                              |
| Dota 2        | test   |  7602 | 0.928 [0.866, 0.983]                                              |
| Valorant      | tuning | 10238 | 0.942 [0.881, 0.999]                                              |
| Valorant      | test   |  6502 | 0.886 [0.810, 0.958]                                              |
| Siege         | tuning |  3656 | 0.993 [0.885, 1.102]                                              |
| Siege         | test   |  2245 | 0.993 [0.863, 1.126]                                              |
| Rocket League | tuning |  2576 | 0.754 [0.669, 0.854]                                              |
| Rocket League | test   |  1236 | 1.045 [0.868, 1.270]                                              |

**Leads at the top**, at every month's end since 2020 (`scale.ts leads`, placed teams only):

| Game          | Month-ends | Median lead #1–#2 | Largest lead (month, #1 over #2)                 | …as map / Bo3 chance | Median gap #1–#10 |
| ------------- | ---------: | ----------------: | ------------------------------------------------ | -------------------- | ----------------: |
| CS2           |         91 |                35 | 136 (2026-04-01, Vitality over Spirit)           | 69% / 77%            |               154 |
| League        |         76 |                40 | 121 (2024-09-01, Gen.G over Hanwha Life Esports) | 67% / 74%            |               184 |
| Dota 2        |         91 |                27 | 128 (2020-10-01, Team Secret over Quincy Crew)   | 68% / 75%            |               133 |
| Valorant      |         35 |                26 | 106 (2021-06-01, Sentinels over Fnatic)          | 65% / 72%            |               150 |
| Siege         |         19 |                19 | 63 (2020-12-01, Giants Gaming over TSM)          | 59% / 63%            |               125 |
| Rocket League |         90 |                30 | 124 (2025-05-01, Karmine Corp over Team Falcons) | 67% / 75%            |               134 |

**Today** (`scale.ts top 2026-12-01`):

| Game          | Placed | #1                    | #2                        | Gap #1–#2 | #1 wins a map / Bo3 vs #2 | P(#1 really ahead of #2) | Gap #1–#10 | #1 wins a map vs #10 | SD of placed | SD of top 20 |
| ------------- | -----: | --------------------- | ------------------------- | --------: | ------------------------- | -----------------------: | ---------: | -------------------: | -----------: | -----------: |
| CS2           |    250 | Vitality 1937 ± 55    | MOUZ 1923 ± 50            |        14 | 52% / 53%                 |                      57% |        149 |                  70% |          150 |           62 |
| League        |     40 | Gen.G 2132 ± 63       | Bilibili Gaming 2103 ± 54 |        28 | 54% / 56%                 |                      63% |        197 |                  76% |          119 |           77 |
| Dota 2        |     55 | Team Yandex 1960 ± 46 | PARIVISION 1940 ± 46      |        19 | 53% / 54%                 |                      62% |        166 |                  72% |          191 |           84 |
| Valorant      |     16 | 100 Thieves 1810 ± 71 | NRG 1782 ± 67             |        28 | 54% / 56%                 |                      61% |        232 |                  79% |          121 |          121 |
| Siege         |      7 | –                     |
| Rocket League |      9 | –                     |

Siege and Rocket League have fewer than ten teams under the shipped gate (deviation < 75)
today, too few for this row; their teams play fewer series, so fewer are sure enough. That is
a table rule question (§5.5), not a scale one.

What this shows:

- **The owner's example does not happen on this scale**: no game has had a #1 300 points
  ahead of #2 since 2020. The largest leads were 63–136 points (a 59–69% chance per map), the
  median 19–40 points. A gap of 300 would be an 85% chance per map, which no top two teams in
  any game have been apart. The shipped model's shrinkage (each team pulled towards its tier's
  middle) and the half-life keep leads modest; that is what made its chances calibrated.
- **Gaps are comparable across games, as chances.** On the shared logistic scale "#1 is 28
  points ahead of #2" means the same in every game: a 54% chance per map. That needs each
  game's slope to be 1, and it nearly is: 0.87–1.05, except Rocket League's 0.75 on
  2022–2024, which was 1.05 on the next window. CS2 (0.93, 0.91) and Dota 2 (0.87, 0.93) are a
  little over-confident in both windows, so their gaps are 7–10% too wide. A stretch fitted per
  game on 2022–2024 gains at most 0.0008 on 2025–2026 (CS2, Valorant) and costs in Rocket
  League (§4.5). No correction is needed today; a monthly check keeps it so.
- **What is not comparable**:
  - **absolute levels**: no team plays two games, so "2100 in CS2" and "2100 in League" share no
    reference. Each game's 1500 is the middle of its own tiers.
  - **spreads and percentiles of whole tables**: they depend on which teams a source lists.
    CS2 has 5,087 teams, most tier D; Siege 635. Being in the top 1% of CS2 and of Siege are
    different things.
  - **a "map"**: a League game (≈ 30 min, one result) and a Rocket League game (5 min) are both
    one "map". A 60% chance per map is a 65% chance per best of three in both, but a Rocket
    League series is usually a best of five or seven. Compare chances per map, or per the format
    a game's finals are played in, and say which.
  - **certainty**: placed teams differ by game (250 in CS2, 7 in Siege today), and a lead's
    chance to be real (57–63% today for #1 over #2) depends on how much each game's teams play.

### 3.3 Recommendation

**One model, tailored per game only where the data says so, on one calibrated scale:**

1. One code path (`strength.ts`) for every head-to-head team game, with one shared setting and
   per-game settings only where a game's structure differs and the test says so (§4.4: today
   only League's league part), and the same 70/30 blend with the Kalman filter in every game
   (§4.6).
2. A per-game calibration check, monthly over the last year's forecasts (the slope of §2.3).
   It is a monitor, not a correction: a stretch only if a game's slope stays outside
   [0.85, 1.15] for two years running, which none does today (§4.5). Then 100 points means the
   same chance in every game.
3. Show cross-game comparisons only as chances and gaps ("Vitality's lead over #2: 52% per map,
   57% sure it is real"; "CS2's top two are closer than League's"), never as one table of all
   games' teams by points, and never percentiles of whole tables.
4. If a common anchor is wanted for display, anchor each game at its own elite (e.g. 2000 = the
   mean of its top 10 today), so that "2100" reads "100 points above this game's top-10
   average" in every game. It is an owner decision (§13).

### 3.4 An organisation across games (round 2)

The owner asked whether an organisation (Vitality, Falcons, G2) can have one rating across the
games it plays. No peer-reviewed method rates a club across different sports or games; the
nearest relatives are multi-sport "club of the year" tables (points for titles), which are
descriptive by construction. The only common currency between games is a probability (§3.2),
so an honest cross-game number must be built from chances, and it can only describe.

Definition tested (`orgs.ts`): in each game, an organisation's **elite chance** = the mean chance
per map of its best placed team against that game's top 8 placed teams (itself left out), from
the fit of 2026-12-01. An organisation's number is the mean over the games where it has a placed
team. Teams are matched to organisations by name, after dropping words like "Esports" or
"Gaming"; that is a proxy and misses organisations whose teams carry different names.

Organisations placed in 3+ games on 2026-12-01: 9. Elite chance = mean chance per map against the game's top 8.

| Organisation | Games | Mean elite chance (top 8 / top 16) | Per game: place (elite chance vs top 8)                               |
| ------------ | ----: | ---------------------------------- | --------------------------------------------------------------------- |
| Vitality     |     3 | 58% / 63%                          | CS2 #1 (62%), Valorant #4 (57%), Rocket League #2 (54%)               |
| Falcons      |     4 | 56% / 60%                          | CS2 #6 (46%), Dota 2 #5 (49%), Siege #2 (60%), Rocket League #1 (70%) |
| FUT          |     3 | 44% / 51%                          | CS2 #5 (49%), Valorant #7 (40%), Rocket League #7 (44%)               |
| G2           |     3 | 43% / 52%                          | CS2 #14 (35%), League #10 (37%), Valorant #3 (57%)                    |
| NRG          |     3 | 42% / 48%                          | CS2 #38 (25%), Valorant #2 (60%), Rocket League #8 (42%)              |
| Liquid       |     3 | 38% / 45%                          | CS2 #20 (31%), League #21 (29%), Dota 2 #4 (54%)                      |
| FURIA        |     3 | 35% / 39%                          | CS2 #4 (49%), League #36 (14%), Siege #6 (43%)                        |
| Virtus.pro   |     3 | 34% / 39%                          | CS2 #23 (30%), Dota 2 #22 (22%), Siege #3 (50%)                       |
| Gentle Mates |     3 | 33% / 40%                          | CS2 #68 (17%), Valorant #10 (30%), Rocket League #3 (53%)             |

Spearman ρ between the top-8 and top-16 orders: 0.93 (n = 9). Median SD of an organisation's
per-game elite chances: 14 points.

- The order is fairly stable to the choice of reference field (ρ 0.93), but an organisation's
  games disagree a lot (a spread of 14 points per game), so a mean of three or four numbers is
  unsure by about ±8 points: Vitality and Falcons stand out; the rest are not separable.
- The number depends on choices with no scientific answer: which games count (a new
  organisation in one game is absent, not weak), how to weigh games of different sizes, and
  whether a weak team in a fourth game should lower the mean (playing more games is then
  punished) or not count.
- **Recommendation: no org rating and no org ranking.** If the owner wants the idea, show an
  **organisation card**: each game's place and elite chance side by side ("Vitality: CS2 #1,
  62% against the top 8; Valorant #4, 57%; Rocket League #2, 54%"), labelled as a description,
  with no total. That says everything the data supports and nothing it does not.

### 3.5 The scale's unit and anchor, with FIDE as the teacher (round 2)

**Unit.** Kiming's points already use FIDE's unit: 400 points is a factor of 10 in the odds
(Elo 1978; FIDE Rating Regulations 2024, table 8.1b), i.e. 173.7 points per logit of a map. Keep
it: it is the unit every chess and esports reader knows, and the scale is calibrated in it
(§3.2).

**Anchor.** Each game's 1500 is the middle of its tiers (the tier middles of the prior). How
much does the top of the scale drift on that anchor (`anchor.ts`, from the month-end tables of
the two-sided smoother of §7.5)?

| Game          |     Years | Yearly mean of the top 10 (first → last; lowest, highest) | Range (points) | #1 − #10, median month (points) |
| ------------- | --------: | --------------------------------------------------------- | -------------: | ------------------------------: |
| CS2           | 2016–2026 | 1624 → 1894; 1624, 1902                                   |            279 |                             140 |
| League        | 2015–2026 | 1778 → 2048; 1778, 2116                                   |            338 |                             158 |
| Dota 2        | 2016–2026 | 1902 → 1911; 1735, 1928                                   |            192 |                             119 |
| Valorant      | 2021–2026 | 1744 → 1801; 1744, 1823                                   |             80 |                              94 |
| Siege         | 2020–2026 | 1732 → 1865; 1712, 1865                                   |            153 |                             126 |
| Rocket League | 2020–2026 | 1676 → 1860; 1670, 1905                                   |            234 |                             113 |

The top 10's level moves by 80 (Valorant) to 340 points (League) over the years, in five games
more than the whole #1–#10 spread of a typical month.
Part of that may be real (a deeper top tier), part is the anchor: a results-based scale is
carried through time only by teams and players who span the years (Berry, Reese & Larkey 1999,
"bridging different eras"; Glickman 1999), and the pool below the top changes with PandaScore's
coverage. The two cannot be told apart from results alone. So **an absolute level does not mean
the same in different years**: "2050 in 2026" is not "better than 2000 in 2021".

What FIDE teaches here (Sonas 2024, the analysis behind FIDE's changes of 2024-03-01):

- FIDE's ratings had become **too spread out**: in 2019–2023 standard games, a 200-point
  favourite scored 68%, not the table's 76%; 1000- and 2000-rated players were about 600
  points apart in performance, not 1000. The cause was a "deflation engine": many new players
  entering with initial ratings too low, taking points from the pool. FIDE fixed it with a
  one-off compression (+0.4 × (2000 − R) below 2000), a floor of 1400, and **initial ratings
  that count two hypothetical draws against 1800-rated opponents**, i.e. a prior that pulls a
  newcomer's first estimate towards the middle (FIDE 2024; FIDE news of 2 January 2024).
- Kiming's smoother has no pool of points to leak: it is refitted on all results every day, and
  a newcomer starts at its tier's middle with a spread, which is the Bayesian form of FIDE's
  two hypothetical draws. Its calibration slope is checked (§3.2) and sits near 1, where FIDE's
  had drifted to about two thirds (68% instead of 76% at +200 is a slope of 0.65 on the
  log-odds scale). So none of FIDE's repairs is needed; the lesson is to keep
  checking the slope, which §11 does monthly.

**Recommendation: keep 1500 per game (tier middle) and FIDE's unit.** Do not re-anchor so that
the top 10 sits at 2000 each month: it would hide real changes in the gap between the top and
the middle, and move every team's number when others' change. Compare years only through
dominance over the era (§7.5) and chances, never through levels.

## 4. The best core model per game

### 4.1 The candidates, and what the literature says about them

Two kinds of model rate players from paired results:

- **Filters** update after every result and never look back: Elo (Elo 1978), Glicko and
  Glicko-2 (Glickman 1999, 2001), TrueSkill (Herbrich, Minka & Graepel 2006), the Weng–Lin
  Bayesian approximation behind OpenSkill (Weng & Lin 2011), and the simplified Kalman filter
  (Szczecinski & Tihon 2023). They are cheap and need no history, which is why games' ladders
  use them.
- **Smoothers** fit the whole history at once, each result informing the ratings both before
  and after it: dynamic Bradley–Terry (Glickman 1999's state-space view; Knorr-Held 2000;
  Cattelan, Varin & Firth 2013, who weight past results by an exponential decay as Kiming
  does), Whole-History Rating (Coulom 2008), TrueSkill Through Time (Dangauthier et al. 2007;
  Landfried & Mocskos 2025). The literature's consistent result: where pools meet rarely and
  newcomers are many, a smoother forecasts better than a filter, because a filter cannot
  revise what it believed about an opponent when that opponent turns out to be strong
  (Dangauthier et al. 2007; Coulom 2008; Landfried & Mocskos 2025, who find TTT's estimates
  far more stable than TrueSkill's on the same data). Kaggle's chess contest (Sonas 2010) was
  won by a regularised, time-weighted Bradley–Terry fit (Sismanis 2010), and v1 reached the
  same answer for esports.
- **Teams of players**: TrueSkill and Weng–Lin model a side as the sum of its players' skills;
  TrueSkill 2 (Minka, Cleven & Zaykov 2018) adds per-player statistics and squad effects;
  Elo-MMR (Ebtekar & Liu 2021) is built for large fields, not pairs. Kiming's smoother has the
  same idea in regularised form (team part + mean of players' parts, v1 §4.7).
- **Margin of victory**: a margin term must not reward running up the score against weak
  sides; FiveThirtyEight's multiplier (used here as `elomov`) and Kovalchik (2020) handle it.
  Kiming's models count maps, which is a margin in itself (a 2–0 is two results, a 2–1 is
  three); v1 §4.2 showed maps beat series. Rounds would be finer, but PandaScore's free plan
  has no round scores.

### 4.2 How each model was set

Each family's settings were chosen on the tuning window (2022–2024, `select.ts`) from a grid
(`scripts/research/ratings/v2/specs.txt`): Elo K ∈ {8, 16, 24, 32}, margin-Elo K ∈ {32, 48}; Glicko-2 periods of 1, 3, 7
days; TrueSkill and Weng–Lin β ∈ {2, 4.17, 8, 12, 16, 24} with τ² per day ∈ {0.01 … 0.2}, with
and without players (players: σ0 ∈ {8.33, 18}); Kalman ε ∈ {0.0005 … 0.008} per day, σ0 ∈ {0.7,
1.2} logits, with players σ0 ∈ {1.2, 2.5}; the smoother's half-life ∈ {90, 120, 180, 270} days,
with and without players, with and without a league part (`lg=1.5`). The players' versions of
the filters treat a side as the weighted mean of its line-up (each player counts 1/n), the same
form as the smoother's; a sum (TrueSkill's form) made ten-player event line-ups (main roster
plus substitutes) twice as strong and forecast far worse (log-loss 0.7–1.4).

Chosen on tuning:

| Family     | CS2                                | League                           | Dota 2                             | Valorant                          | Siege                             | Rocket League                       |
| ---------- | ---------------------------------- | -------------------------------- | ---------------------------------- | --------------------------------- | --------------------------------- | ----------------------------------- |
| M0         | M0 (0.6400)                        | M0 (0.6187)                      | M0 (0.6323)                        | M0 (0.6421)                       | M0 (0.6409)                       | M0 (0.6099)                         |
| elo        | elo:k=24 (0.6370)                  | elo:k=32 (0.6212)                | elo:k=16 (0.6307)                  | elo:k=32 (0.6280)                 | elo:k=32 (0.6449)                 | elo:k=8 (0.6066)                    |
| elomov     | elomov:k=48 (0.6347)               | elomov:k=48 (0.6165)             | elomov:k=48 (0.6277)               | elomov:k=48 (0.6306)              | elomov:k=48 (0.6407)              | elomov:k=48 (0.6050)                |
| g2         | g2:d=3 (0.6354)                    | g2:d=3 (0.6157)                  | g2:d=7 (0.6331)                    | g2:d=3 (0.6500)                   | g2:d=3 (0.6449)                   | g2:d=7 (0.6250)                     |
| ts         | ts:b=12,t=0.1 (0.6284)             | ts:b=12,t=0.1 (0.6128)           | ts:b=12,t=0.1 (0.6232)             | ts:b=16,t=0.1 (0.6232)            | ts:b=12,t=0.1 (0.6353)            | ts:b=24,t=0.1 (0.5971)              |
| wl         | wl:b=8,t=0.05 (0.6298)             | wl:b=8,t=0.05 (0.6160)           | wl:b=8,t=0.05 (0.6243)             | wl:b=8,t=0.05 (0.6248)            | wl:b=8,t=0.05 (0.6386)            | wl:b=16,t=0.02 (0.6012)             |
| ts+players | ts:b=8,t=0.02,s0=8.33,p=1 (0.6289) | ts:b=12,t=0.1,s0=18,p=1 (0.6126) | ts:b=8,t=0.02,s0=8.33,p=1 (0.6226) | ts:b=8,t=0.1,s0=8.33,p=1 (0.6319) | ts:b=8,t=0.1,s0=8.33,p=1 (0.6486) | ts:b=12,t=0.02,s0=8.33,p=1 (0.5888) |
| wl+players | wl:b=8,t=0.02,s0=18,p=1 (0.6307)   | wl:b=8,t=0.1,s0=18,p=1 (0.6130)  | wl:b=12,t=0.02,s0=18,p=1 (0.6224)  | wl:b=12,t=0.1,s0=18,p=1 (0.6314)  | wl:b=8,t=0.1,s0=18,p=1 (0.6493)   | wl:b=24,t=0.02,s0=18,p=1 (0.5881)   |
| kf         | kf:e=0.001,s0=0.7 (0.6276)         | kf:e=0.002,s0=1.2 (0.6094)       | kf:e=0.001,s0=0.7 (0.6215)         | kf:e=0.001,s0=0.7 (0.6212)        | kf:e=0.002,s0=1.2 (0.6339)        | kf:e=0.0005,s0=0.7 (0.6013)         |
| kf+players | kf:e=0.001,s0=1.2,p=1 (0.6285)     | kf:e=0.001,s0=1.2,p=1 (0.6128)   | kf:e=0.001,s0=1.2,p=1 (0.6216)     | kf:e=0.001,s0=1.2,p=1 (0.6296)    | kf:e=0.001,s0=1.2,p=1 (0.6473)    | kf:e=0.001,s0=1.2,p=1 (0.6005)      |
| bt         | bt:h=270 (0.6191)                  | bt:h=180,lg=1.5 (0.5950)         | bt:h=180 (0.6125)                  | bt:h=180 (0.6145)                 | bt:p=0 (0.6245)                   | bt:p=0 (0.6062)                     |

### 4.3 Results on the test window

Test log-loss of each family's chosen setting (2025-01 to 2026-11), with the paired difference
to the shipped model in brackets (below 0 = better than shipped). Full table with intervals,
accuracy and ECE: `select.ts test`.

| Game          | shipped | M0 (Glicko-2, series)             | Elo (maps)                              | Elo + margin                               | Glicko-2 (maps)                       | TrueSkill                                    | Weng–Lin                                      | Kalman                                            | best filter + players                                   | BT smoother (chosen)                           |
| ------------- | ------: | --------------------------------- | --------------------------------------- | ------------------------------------------ | ------------------------------------- | -------------------------------------------- | --------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------- |
| CS2           |  0.6168 | 0.6374 (+0.0206)<br><sub>M0</sub> | 0.6370 (+0.0202)<br><sub>elo:k=24</sub> | 0.6337 (+0.0170)<br><sub>elomov:k=48</sub> | 0.6327 (+0.0160)<br><sub>g2:d=3</sub> | 0.6259 (+0.0092)<br><sub>ts:b=12,t=0.1</sub> | 0.6275 (+0.0107)<br><sub>wl:b=8,t=0.05</sub>  | 0.6250 (+0.0082)<br><sub>kf:e=0.001,s0=0.7</sub>  | 0.6121 (−0.0047)<br><sub>kf:e=0.001,s0=1.2,p=1</sub>    | 0.6142 (−0.0026)<br><sub>bt:h=270</sub>        |
| League        |  0.5800 | 0.6184 (+0.0383)<br><sub>M0</sub> | 0.6216 (+0.0416)<br><sub>elo:k=32</sub> | 0.6192 (+0.0392)<br><sub>elomov:k=48</sub> | 0.6135 (+0.0335)<br><sub>g2:d=3</sub> | 0.6110 (+0.0309)<br><sub>ts:b=12,t=0.1</sub> | 0.6148 (+0.0348)<br><sub>wl:b=8,t=0.05</sub>  | 0.6060 (+0.0260)<br><sub>kf:e=0.002,s0=1.2</sub>  | 0.5969 (+0.0169)<br><sub>ts:b=12,t=0.1,s0=18,p=1</sub>  | 0.5778 (−0.0022)<br><sub>bt:h=180,lg=1.5</sub> |
| Dota 2        |  0.5951 | 0.6261 (+0.0309)<br><sub>M0</sub> | 0.6226 (+0.0275)<br><sub>elo:k=16</sub> | 0.6224 (+0.0272)<br><sub>elomov:k=48</sub> | 0.6273 (+0.0322)<br><sub>g2:d=7</sub> | 0.6139 (+0.0188)<br><sub>ts:b=12,t=0.1</sub> | 0.6153 (+0.0202)<br><sub>wl:b=8,t=0.05</sub>  | 0.6122 (+0.0171)<br><sub>kf:e=0.001,s0=0.7</sub>  | 0.5863 (−0.0088)<br><sub>kf:e=0.001,s0=1.2,p=1</sub>    | 0.5936 (−0.0015)<br><sub>bt:h=180</sub>        |
| Valorant      |  0.6250 | 0.6507 (+0.0257)<br><sub>M0</sub> | 0.6461 (+0.0212)<br><sub>elo:k=32</sub> | 0.6413 (+0.0163)<br><sub>elomov:k=48</sub> | 0.6679 (+0.0429)<br><sub>g2:d=3</sub> | 0.6366 (+0.0116)<br><sub>ts:b=16,t=0.1</sub> | 0.6394 (+0.0145)<br><sub>wl:b=8,t=0.05</sub>  | 0.6353 (+0.0104)<br><sub>kf:e=0.001,s0=0.7</sub>  | 0.6278 (+0.0028)<br><sub>kf:e=0.001,s0=1.2,p=1</sub>    | 0.6230 (−0.0019)<br><sub>bt:h=180</sub>        |
| Siege         |  0.6150 | 0.6327 (+0.0176)<br><sub>M0</sub> | 0.6390 (+0.0239)<br><sub>elo:k=32</sub> | 0.6357 (+0.0206)<br><sub>elomov:k=48</sub> | 0.6382 (+0.0231)<br><sub>g2:d=3</sub> | 0.6315 (+0.0165)<br><sub>ts:b=12,t=0.1</sub> | 0.6330 (+0.0180)<br><sub>wl:b=8,t=0.05</sub>  | 0.6311 (+0.0161)<br><sub>kf:e=0.002,s0=1.2</sub>  | 0.6121 (−0.0029)<br><sub>kf:e=0.001,s0=1.2,p=1</sub>    | 0.6175 (+0.0025)<br><sub>bt:p=0</sub>          |
| Rocket League |  0.5353 | 0.5904 (+0.0551)<br><sub>M0</sub> | 0.5738 (+0.0385)<br><sub>elo:k=8</sub>  | 0.5677 (+0.0324)<br><sub>elomov:k=48</sub> | 0.6013 (+0.0660)<br><sub>g2:d=7</sub> | 0.5610 (+0.0257)<br><sub>ts:b=24,t=0.1</sub> | 0.5632 (+0.0279)<br><sub>wl:b=16,t=0.02</sub> | 0.5563 (+0.0210)<br><sub>kf:e=0.0005,s0=0.7</sub> | 0.5381 (+0.0028)<br><sub>wl:b=24,t=0.02,s0=18,p=1</sub> | 0.5596 (+0.0243)<br><sub>bt:p=0</sub>          |

What it shows:

- **The smoother (shipped or its chosen variant) is the best model on the tuning window in
  five games**, by 0.007 to 0.014 over the best filter (§4.2). The exception is Rocket League,
  the smallest game, where the filters with players were best on tuning (0.588 against the
  smoother's 0.606) and tie the shipped model on test (+0.003, interval ±0.018).
- **On the test window the order is the same except for one family**: the filters _with
  players_ catch up. The Kalman filter with players beats the shipped model in CS2 (−0.005)
  and Dota 2 (−0.009), ties it in Valorant, Siege and Rocket League, and loses clearly only in
  League (+0.017). §4.6 uses that.
- **Without players, every filter is clearly worse** than the smoother (+0.008 to +0.035), and
  TrueSkill, Weng–Lin and the Kalman filter are within about 0.004 of each other: the family
  matters far less than smoothing and players.
- **Elo and Glicko-2 are the weakest**: Elo on maps is not clearly better than the old site
  (M0) in any game, Glicko-2 on maps is worse than M0 in four. FiveThirtyEight's margin
  multiplier on series is a little better than Elo on maps (by 0.000–0.006); both are far
  behind.
- **The shipped model beats the site before 2026-12 (M0) by 0.018 to 0.055** in every game.

### 4.4 The smoother's settings per game

The shipped model's own settings, each changed alone (`core.ts report`, Δ against shipped, 95%
interval):

| Game          | bt:h=90: tuning Δ · test Δ                               | bt:h=180: tuning Δ · test Δ                              | bt:h=270: tuning Δ · test Δ                              | bt:h=180,lg=1.5: tuning Δ · test Δ                       | bt:p=0: tuning Δ · test Δ                                | bt:lg=1.5: tuning Δ · test Δ                             |
| ------------- | -------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------- |
| CS2           | +0.0013 [+0.0011, +0.0016]<br>+0.0019 [+0.0015, +0.0023] | −0.0011 [−0.0014, −0.0007]<br>−0.0017 [−0.0022, −0.0013] | −0.0013 [−0.0019, −0.0007]<br>−0.0026 [−0.0034, −0.0017] | –                                                        | +0.0041 [+0.0026, +0.0057]<br>+0.0065 [+0.0044, +0.0086] | –                                                        |
| League        | +0.0050 [+0.0031, +0.0073]<br>+0.0094 [+0.0047, +0.0151] | +0.0024 [+0.0010, +0.0041]<br>+0.0042 [−0.0001, +0.0090] | +0.0022 [+0.0006, +0.0037]<br>+0.0031 [−0.0011, +0.0079] | −0.0003 [−0.0009, +0.0003]<br>−0.0022 [−0.0035, −0.0009] | +0.0105 [+0.0075, +0.0136]<br>+0.0194 [+0.0139, +0.0255] | –                                                        |
| Dota 2        | +0.0012 [+0.0005, +0.0019]<br>+0.0021 [+0.0012, +0.0029] | −0.0006 [−0.0015, +0.0003]<br>−0.0015 [−0.0024, −0.0005] | −0.0003 [−0.0018, +0.0013]<br>−0.0021 [−0.0037, −0.0002] | –                                                        | +0.0055 [+0.0015, +0.0098]<br>+0.0159 [+0.0106, +0.0210] | +0.0025 [+0.0009, +0.0041]<br>+0.0020 [−0.0006, +0.0047] |
| Valorant      | +0.0010 [+0.0003, +0.0017]<br>+0.0019 [+0.0010, +0.0028] | −0.0008 [−0.0016, +0.0002]<br>−0.0019 [−0.0030, −0.0009] | −0.0007 [−0.0022, +0.0009]<br>−0.0028 [−0.0045, −0.0009] | –                                                        | +0.0005 [−0.0017, +0.0030]<br>+0.0022 [−0.0013, +0.0056] | +0.0011 [−0.0010, +0.0032]<br>+0.0030 [+0.0007, +0.0050] |
| Siege         | +0.0022 [+0.0010, +0.0033]<br>+0.0018 [+0.0005, +0.0033] | −0.0010 [−0.0026, +0.0004]<br>−0.0024 [−0.0037, −0.0009] | −0.0004 [−0.0031, +0.0022]<br>−0.0023 [−0.0048, +0.0004] | –                                                        | −0.0022 [−0.0056, +0.0012]<br>+0.0025 [−0.0022, +0.0078] | +0.0019 [−0.0010, +0.0050]<br>+0.0043 [+0.0008, +0.0076] |
| Rocket League | +0.0004 [−0.0010, +0.0020]<br>+0.0064 [+0.0035, +0.0092] | +0.0007 [−0.0007, +0.0022]<br>−0.0064 [−0.0096, −0.0033] | +0.0021 [−0.0003, +0.0046]<br>−0.0100 [−0.0152, −0.0043] | –                                                        | −0.0020 [−0.0140, +0.0093]<br>+0.0243 [+0.0108, +0.0374] | +0.0002 [−0.0027, +0.0029]<br>−0.0016 [−0.0073, +0.0042] |

Each cell: Δ on 2022–2024, then Δ on 2025–2026 (League's half-life variants lack the league
part; its fair comparison is `bt:h=180,lg=1.5`).

- **Half-life 180 days is better than 120 in every game on the test window** (−0.0015 to
  −0.0064; League with its league part −0.0022), and better or level on tuning (CS2 −0.0011;
  the others within noise). 270 days is about the same as 180 on tuning and a little better
  on test; 90 days is worse everywhere. Results lose half their weight in half a year: about
  how long a roster's level lasts.
- **Players' parts help clearly** in CS2 (without them +0.0065), League (+0.019), Dota 2
  (+0.016) and Rocket League (+0.024), and are neutral in Valorant and Siege. In Siege and
  Rocket League the tuning window preferred no players by a margin inside noise (−0.002, §4.2);
  the test window then cost Rocket League +0.024 without them, so they stay on everywhere.
- **The league part helps only League** (it is what the shipped model already uses there); in
  Dota 2, Valorant and Siege it makes the test worse (+0.002 to +0.004).
- So per-game tuning of the smoother buys nothing beyond what is already shipped: **one shared
  setting (half-life 180, players on) with League's league part**.

### 4.5 LAN, tiers, best-of and calibration per group

Esports has no home side; the plausible venue effect is that LAN results are less noisy (no
network, no home setups) or that some teams are better offline. Both would show as a different
**spread** of the log-odds at LAN, so the test is a stretch per group: a Platt fit of the
shipped forecasts per group (LAN or online, tier S–A or B–D, Bo1 or longer) on 2022–2024,
scored on 2025–2026 against one stretch for all (`stretch.ts ship`):

Stretch of ship's log-odds by group, fitted on 2022–2024, Δ log-loss on 2025-01 to 2026-11 against one stretch for all (negative: the groups differ usefully).

| Game          | Grouping       | Stretch per group (tuning)       | Test n | Δ vs one stretch [95% CI]  |
| ------------- | -------------- | -------------------------------- | -----: | -------------------------- |
| CS2           | LAN / online   | online 0.99, LAN 1.00 (all 0.99) |  28378 | −0.0001 [−0.0003, +0.0001] |
| CS2           | tier S–A / B–D | B–D 0.93, S–A 0.85 (all 0.93)    |  28708 | +0.0001 [−0.0000, +0.0002] |
| CS2           | best of 1 / 3+ | Bo3+ 0.89, Bo1 1.00 (all 0.93)   |  28708 | −0.0001 [−0.0004, +0.0001] |
| League        | LAN / online   | online 0.84, LAN 1.09 (all 0.83) |   7526 | +0.0202 [+0.0159, +0.0247] |
| League        | tier S–A / B–D | B–D 1.03, S–A 0.96 (all 1.02)    |   8103 | −0.0000 [−0.0003, +0.0002] |
| League        | best of 1 / 3+ | Bo3+ 0.98, Bo1 1.04 (all 1.02)   |   8103 | +0.0002 [−0.0001, +0.0005] |
| Dota 2        | LAN / online   | online 0.98, LAN 1.44 (all 1.02) |   7489 | +0.0033 [+0.0006, +0.0062] |
| Dota 2        | tier S–A / B–D | B–D 0.81, S–A 1.11 (all 0.87)    |   7602 | +0.0005 [−0.0006, +0.0017] |
| Dota 2        | best of 1 / 3+ | Bo3+ 0.87, Bo1 0.99 (all 0.87)   |   7602 | −0.0001 [−0.0003, +0.0002] |
| Valorant      | LAN / online   | online 0.77, LAN 0.41 (all 0.68) |   5927 | +0.0037 [+0.0012, +0.0063] |
| Valorant      | tier S–A / B–D | B–D 0.96, S–A 0.73 (all 0.94)    |   6502 | +0.0001 [−0.0006, +0.0008] |
| Valorant      | best of 1 / 3+ | Bo3+ 0.92, Bo1 1.03 (all 0.94)   |   6502 | −0.0002 [−0.0005, +0.0002] |
| Siege         | LAN / online   | online 1.60, LAN 2.77 (all 1.69) |   2199 | +0.0134 [−0.0005, +0.0345] |
| Siege         | tier S–A / B–D | B–D 1.18, S–A 0.74 (all 0.99)    |   2245 | +0.0009 [−0.0030, +0.0048] |
| Siege         | best of 1 / 3+ | Bo1 1.04, Bo3+ 0.88 (all 0.99)   |   2245 | +0.0003 [−0.0015, +0.0021] |
| Rocket League | LAN / online   | LAN 1.25, online 0.48 (all 1.04) |   1218 | +0.0250 [+0.0056, +0.0443] |
| Rocket League | tier S–A / B–D | B–D 0.78, S–A 0.74 (all 0.75)    |   1236 | +0.0013 [+0.0002, +0.0024] |
| Rocket League | best of 1 / 3+ | Bo3+ 0.75 (all 0.75)             |   1236 | +0.0000 [+0.0000, +0.0000] |

One stretch per game (fitted on 2022–2024) against none, on 2025-01 to 2026-11 (negative: the stretch helps).

| Game          | Stretch a, b (tuning) | Test n | Log-loss without → with | Δ [95% CI]                 |
| ------------- | --------------------- | -----: | ----------------------- | -------------------------- |
| CS2           | 0.062, 0.928          |  28708 | 0.6168 → 0.6161         | −0.0007 [−0.0012, −0.0003] |
| League        | 0.046, 1.017          |   8103 | 0.5800 → 0.5799         | −0.0002 [−0.0006, +0.0004] |
| Dota 2        | 0.076, 0.871          |   7602 | 0.5951 → 0.5947         | −0.0004 [−0.0018, +0.0009] |
| Valorant      | 0.019, 0.942          |   6502 | 0.6250 → 0.6242         | −0.0008 [−0.0013, −0.0002] |
| Siege         | -0.017, 0.993         |   2245 | 0.6150 → 0.6152         | +0.0001 [−0.0003, +0.0005] |
| Rocket League | 0.155, 0.754          |   1236 | 0.5353 → 0.5395         | +0.0042 [−0.0031, +0.0116] |

- **No grouping helps.** LAN stretches fitted on 2022–2024 make 2025–2026 worse in four
  games (+0.003 to +0.025; the LAN flag is known for a fifth to a third of series, and the
  stretches swing wildly between groups). Tier and best-of groups change nothing (±0.001).
- **One stretch per game helps at most 0.0008** (CS2, Valorant) and costs in Rocket League,
  whose tuning slope (0.75) did not hold. The shipped model needs no calibration correction;
  its slope is a number to watch (§3.2).
- So there is no evidence for a LAN effect on the spread of results, in either direction, in
  Kiming's data. A team-specific LAN skill (some teams better offline) would need many LAN
  series per team; untested.

Tier weights (v1 §4.3: a tier-S map counting more) were not better in v1 and are not re-run
here; the tier middles (each team starts at its tier's typical strength) stay.

### 4.6 Smoother and filter together

§4.3 has a puzzle: chosen on tuning, the smoother wins in five games, yet on the test window the
Kalman filter with players beats the shipped model in CS2 (−0.005) and Dota 2 (−0.009) and ties
it in Valorant, Siege and Rocket League. Two models that err differently are worth combining
(forecast combination: averages of forecasts from different models beat their parts more often
than not, Clemen 1989; a weighted mean of log-odds is one standard pool). The test (`select.ts blend`): the forecast's
log-odds = w · smoother + (1 − w) · Kalman-with-players (`kf:e=0.001,s0=1.2,p=1`), w chosen on
2022–2024.

Chosen per game, w ranged 0.4 (Rocket League) to 0.9 (Siege), median 0.7. **One shared w = 0.7**
on the 180-day smoother (League with its league part), scored on 2025–2026:

| Game          | w on bt:h=180 (tuning) | Tuning Δ vs bt:h=180 [95% CI] | Test Δ vs bt:h=180 [95% CI] | Test log-loss | Test Δ vs shipped [95% CI] |   ECE | Test slope [95% CI]  |
| ------------- | ---------------------: | ----------------------------- | --------------------------- | ------------: | -------------------------- | ----: | -------------------- |
| CS2           |                    0.7 | −0.0017 [−0.0024, −0.0010]    | −0.0052 [−0.0060, −0.0044]  |        0.6098 | −0.0070 [−0.0079, −0.0061] | 0.008 | 0.941 [0.904, 0.976] |
| Dota 2        |                    0.7 | −0.0044 [−0.0059, −0.0027]    | −0.0088 [−0.0108, −0.0071]  |        0.5848 | −0.0104 [−0.0124, −0.0084] | 0.014 | 0.991 [0.926, 1.052] |
| Valorant      |                    0.7 | −0.0010 [−0.0026, +0.0006]    | −0.0042 [−0.0061, −0.0024]  |        0.6189 | −0.0061 [−0.0084, −0.0039] | 0.021 | 0.904 [0.831, 0.984] |
| Siege         |                    0.7 | +0.0013 [−0.0010, +0.0036]    | −0.0039 [−0.0061, −0.0016]  |        0.6088 | −0.0062 [−0.0086, −0.0038] | 0.025 | 1.030 [0.906, 1.165] |
| Rocket League |                    0.7 | −0.0100 [−0.0144, −0.0062]    | −0.0071 [−0.0121, −0.0027]  |        0.5218 | −0.0135 [−0.0200, −0.0077] | 0.029 | 0.999 [0.844, 1.185] |
| League        |                    0.7 | −0.0001 [−0.0012, +0.0010]    | −0.0023 [−0.0045, −0.0003]  |        0.5756 | −0.0045 [−0.0069, −0.0022] | 0.017 | 1.066 [1.010, 1.117] |

- **Better in all six games** on the test window: −0.002 to −0.009 against the 180-day
  smoother alone, **−0.0045 to −0.0135 against the shipped model**. On tuning it is better or
  level in five games (Siege +0.0013, inside noise). ECE stays at 0.008–0.029 and the calibration slopes at 0.90–1.07,
  closer to 1 than the shipped model's in Dota 2 and Rocket League.
- The gain is as large as the gap between the shipped model and the best single alternative,
  and it holds with one weight for every game, so it is not a per-game fit.
- Why: the filter moves players' strengths after every map and so follows roster form and role
  changes faster than the smoother's players' parts, which share the team's 180-day memory;
  the smoother is better at sorting out who is strong in a sparse, rarely-meeting pool. Each
  covers the other's blind spot. A single model with a faster players' memory might capture
  the same gain; that is worth testing in the build (§12, phase 1) but was not tested here.
- **It can keep one number per team.** Both models rate on the logistic scale of a map, so
  blended points, 0.7 × smoother + 0.3 × filter (each side's line-up as now), give a blended
  map chance as their difference. The test above blended the _series_ chances; blending the
  points and then turning the map chance into a series chance is nearly, not exactly, the
  same, and phase 1 (§12) should confirm it. The ± would stay the smoother's.
- Cost: the Kalman filter over all six games' history runs in seconds and keeps one μ and σ per
  player and team; production would run it in the same daily job.

### 4.7 Conclusion on the core

- **Keep the smoother as the base**; change the half-life to 180 days in every game; keep
  players' parts everywhere and League's league part.
- **Add the Kalman filter with players and blend 70/30** (§4.6): the single largest
  improvement found in this study, in every game.
- **Drop nothing else in**: LAN, tier, best-of stretches, per-game calibration, margin
  multipliers and inactivity terms do not improve the next two years (§4.5, §5).
- Re-run this protocol once a year (the harness is `scripts/research/ratings/v2`); per-game
  settings change only when a test window agrees with its tuning window.

- **[Round 2]** Superseded in two points by §4.11: the smoother gains region parts (§4.8),
  and the blend's partner becomes a player Elo, equal to the Kalman filter and simpler (§4.10).

### 4.8 Region and league strength (round 2)

**The question.** Regions meet rarely (international events a few times a year), so a model can
under- or over-rate a whole region: a team that wins everything at home looks strong until it
meets another region's best. The owner asked for region and league terms in all six games, with
inter-region play as the link.

**Literature.** A shared offset for a group of competitors is a hierarchical (random-effects)
term (Gelman et al. 2013, ch. 5; in paired comparisons, Cattelan, Varin & Firth 2013 and
Glickman 1999 treat team effects the same way). Official esports rankings do the same thing in
their own forms: Riot's Global Power Rankings give each region a strength learned from
international results (Riot 2024); Valve's Regional Standings weigh results by the network of
opponents (Valve 2025–2026). The identification problem is the one Berry, Reese & Larkey (1999)
describe for eras: two groups' relative level is known only through the competitors who meet
across them.

**Models tested** (`strength-x.ts`, the shipped smoother's research copy):

- `ra=<sd>`: an additive **region part** per region, pulled to 0 with spread sd (logits):
  θ_side = team + mean(players) + region(team's home region). A team's home region is the
  region tag most of its tagged series carry; a series is tagged from its league's name
  (`regions.ts`: EU, NA, SA, CIS, MENA, TR, OCE, CN, KR, JP, SEA; only when exactly one region
  matches). Tagged share of series: CS2 66%, League 90%, Dota 2 50%, Valorant 78%, Siege 75%,
  Rocket League 75%.
- `rgt=<sd>`: a **league prior by region and tier**: each team's prior middle is its region's
  tier middle (League's league part, generalised).
- League's own league part (`lg=1.5`, shipped) in the other games, for comparison.

Tuning Δ · test Δ against the 180-day smoother (`select.ts vars`, BASE=bt:h=180):

| Game                          | ra=0.25                                                 | ra=0.5                                                  | ra=1                                                    | rgt=1.5 (league prior by region and tier)               |
| ----------------------------- | ------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------- |
| CS2                           | −0.0013 [−0.0019, −0.0006] · −0.0022 [−0.0032, −0.0012] | −0.0012 [−0.0020, −0.0004] · −0.0020 [−0.0033, −0.0008] | –                                                       | –                                                       |
| League (with its league part) | −0.0000 [−0.0001, +0.0001] · −0.0002 [−0.0004, −0.0001] | +0.0001 [−0.0001, +0.0004] · −0.0005 [−0.0009, −0.0002] | –                                                       | –                                                       |
| Dota 2                        | −0.0011 [−0.0017, −0.0005] · −0.0011 [−0.0019, −0.0003] | −0.0013 [−0.0022, −0.0003] · −0.0013 [−0.0027, +0.0002] | −0.0012 [−0.0024, −0.0001] · −0.0011 [−0.0029, +0.0008] | +0.0003 [−0.0012, +0.0018] · +0.0004 [−0.0019, +0.0028] |
| Valorant                      | −0.0005 [−0.0009, −0.0001] · −0.0009 [−0.0014, −0.0005] | −0.0008 [−0.0017, +0.0002] · −0.0017 [−0.0027, −0.0008] | −0.0008 [−0.0022, +0.0007] · −0.0023 [−0.0039, −0.0008] | +0.0006 [−0.0013, +0.0027] · −0.0024 [−0.0046, −0.0002] |
| Siege                         | −0.0001 [−0.0006, +0.0002] · −0.0004 [−0.0009, +0.0001] | −0.0002 [−0.0011, +0.0007] · −0.0007 [−0.0019, +0.0003] | +0.0002 [−0.0013, +0.0017] · −0.0009 [−0.0027, +0.0007] | +0.0033 [+0.0001, +0.0070] · +0.0011 [−0.0014, +0.0035] |
| Rocket League                 | −0.0011 [−0.0017, −0.0004] · −0.0025 [−0.0036, −0.0015] | −0.0019 [−0.0034, −0.0004] · −0.0056 [−0.0081, −0.0032] | −0.0023 [−0.0049, +0.0005] · −0.0082 [−0.0120, −0.0043] | −0.0005 [−0.0026, +0.0017] · −0.0051 [−0.0100, +0.0001] |

League's own league part in the other games (round 1, §4.4) made Dota 2, Valorant and Siege
worse; in Rocket League it is neutral (−0.0004 · +0.0011).

Test Δ split by whether the two sides share a home region (`round2.ts regions`):

| Game          | Model          | Test Δ: all                | same region                | different regions              | a side's region unknown    | n same / cross / unknown |
| ------------- | -------------- | -------------------------- | -------------------------- | ------------------------------ | -------------------------- | ------------------------ |
| CS2           | ra=0.5         | −0.0020 [−0.0033, −0.0008] | −0.0007 [−0.0011, −0.0002] | **−0.0189 [−0.0268, −0.0115]** | −0.0021 [−0.0098, +0.0055] | 22781 / 1842 / 4085      |
| League        | lg=1.5, ra=0.5 | −0.0005 [−0.0009, −0.0002] | −0.0004 [−0.0007, −0.0000] | −0.0016 [−0.0039, +0.0007]     | −0.0009 [−0.0029, +0.0010] | 6399 / 532 / 1172        |
| Dota 2        | ra=0.5         | −0.0013 [−0.0027, +0.0002] | −0.0004 [−0.0013, +0.0005] | **−0.0042 [−0.0065, −0.0020]** | +0.0004 [−0.0042, +0.0051] | 3552 / 2170 / 1880       |
| Valorant      | ra=0.5         | −0.0017 [−0.0027, −0.0008] | −0.0003 [−0.0009, +0.0002] | −0.0072 [−0.0165, +0.0027]     | −0.0041 [−0.0063, −0.0022] | 4514 / 410 / 1578        |
| Siege         | ra=0.5         | −0.0007 [−0.0019, +0.0003] | +0.0003 [−0.0007, +0.0012] | −0.0009 [−0.0035, +0.0018]     | −0.0022 [−0.0048, +0.0006] | 1175 / 289 / 781         |
| Rocket League | ra=0.5         | −0.0056 [−0.0081, −0.0032] | −0.0030 [−0.0071, +0.0001] | −0.0039 [−0.0097, +0.0017]     | −0.0084 [−0.0145, −0.0036] | 492 / 170 / 574          |

- **Region parts help in five games and never hurt**: −0.0011 to −0.0082 on test, the sign
  agreeing on tuning. The gain sits where it should: in **cross-region** maps (CS2 −0.019 on
  its 1,842 international maps, Dota 2 −0.004), the matches a region's level decides. Siege is
  neutral; League gains almost nothing, because its league part (shipped) already is a region
  term (its major leagues are its regions).
- **The size of the spread**: tuning prefers 0.25–0.5 logits in CS2, Dota 2, Valorant and Siege
  and 1 in Rocket League (whose test then gains most, −0.008). One shared value keeps one scale
  (§3.3): **ra = 0.5**, within noise of each game's own choice on tuning.
- **A league prior by region and tier** (rgt) is no better than plain region parts and worse in
  Siege; not recommended.
- An untagged team (a series is tagged only when its league names exactly one region; 50–90% of
  series are) gets no region part, which is the safe default.

### 4.9 Event importance and stages (round 2)

**The question.** Should a major final count more than a regular-season game?

**Literature.** Two different things hide in "importance":

- _Weighting results by importance_ when learning ratings: the World Football Elo ratings
  multiply K by the match's importance (60 for World Cup finals down to 20 for friendlies;
  eloratings.net), and FIFA's ranking since 2018 uses an importance factor I from 5 to 60 in an
  Elo update (FIFA 2018). Tested for prediction, these weights do not help: Szczecinski & Roatis
  (2022) found that FIFA's importance weights make its ranking predict worse than the same
  algorithm with equal weights, and Lasek, Szlávik & Bhulai (2013) found Elo-type ratings the
  most predictive of the football rankings they compared. Hvattum & Arntzen (2010) set Elo's K
  for football by out-of-sample fit, not importance. FiveThirtyEight's Elo models use one K for
  every game of a season and weight by margin, not importance.
- _Whether important games play differently_: favourites may be more or less reliable in finals
  (pressure, preparation, the closer quality of finalists). That is a calibration question.

**Tests.** (1) Importance weights in the smoother: tier S maps ×1.5 and A ×1.25 (`ws`, `wa`; and
×2 / ×1.5 / ×1.25 with `wb`), finals ×1.5–2 and playoffs ×1.25–1.5 (`wf`, `wp`; a final is an
event's last decided series in events of 4+ series, a playoff is any series in the event's last
stage). (2) Calibration by stage: the calibration slope and the favourite's excess wins in
finals, playoffs and groups, 2022–2026 (`round2.ts stagecal`). (3) A stretch per stage, fitted
on tuning and scored on test (`round2.ts stagefit`).

Importance weights, test Δ against the 180-day smoother, by stage (`round2.ts stages`):

| Game          | Weights                     | Test Δ: all                | tier S–A                   | finals                     | playoffs                   | groups / regular           |
| ------------- | --------------------------- | -------------------------- | -------------------------- | -------------------------- | -------------------------- | -------------------------- |
| Dota 2        | finals ×1.5, playoffs ×1.25 | +0.0009 [+0.0002, +0.0016] | +0.0003 [−0.0007, +0.0014] | −0.0016 [−0.0056, +0.0029] | −0.0004 [−0.0020, +0.0012] | +0.0013 [+0.0005, +0.0021] |
| Dota 2        | tier S ×1.5, A ×1.25        | +0.0001 [−0.0006, +0.0008] | −0.0003 [−0.0023, +0.0018] | +0.0008 [−0.0030, +0.0051] | +0.0006 [−0.0006, +0.0019] | −0.0001 [−0.0009, +0.0007] |
| Valorant      | finals ×1.5, playoffs ×1.25 | +0.0005 [−0.0002, +0.0013] | +0.0020 [−0.0007, +0.0047] | −0.0025 [−0.0070, +0.0023] | +0.0000 [−0.0017, +0.0018] | +0.0008 [−0.0000, +0.0016] |
| Valorant      | tier S ×1.5, A ×1.25        | +0.0005 [+0.0001, +0.0009] | +0.0010 [−0.0015, +0.0036] | −0.0002 [−0.0022, +0.0023] | +0.0008 [−0.0001, +0.0019] | +0.0004 [−0.0000, +0.0009] |
| Siege         | finals ×1.5, playoffs ×1.25 | +0.0005 [−0.0004, +0.0014] | +0.0006 [−0.0008, +0.0021] | +0.0060 [+0.0018, +0.0108] | +0.0005 [−0.0032, +0.0042] | +0.0003 [−0.0006, +0.0011] |
| Siege         | finals ×2, playoffs ×1.5    | +0.0012 [−0.0004, +0.0028] | +0.0010 [−0.0018, +0.0039] | +0.0118 [+0.0034, +0.0207] | +0.0016 [−0.0052, +0.0083] | +0.0007 [−0.0008, +0.0023] |
| Siege         | tier S ×2, A ×1.5, B ×1.25  | +0.0034 [+0.0003, +0.0067] | +0.0057 [+0.0010, +0.0103] | −0.0036 [−0.0188, +0.0160] | +0.0052 [−0.0019, +0.0133] | +0.0033 [−0.0002, +0.0070] |
| Rocket League | finals ×1.5, playoffs ×1.25 | +0.0019 [+0.0002, +0.0041] | +0.0017 [−0.0005, +0.0040] | +0.0108 [−0.0056, +0.0331] | +0.0038 [−0.0010, +0.0097] | +0.0009 [−0.0004, +0.0025] |
| Rocket League | finals ×2, playoffs ×1.5    | +0.0037 [+0.0007, +0.0077] | +0.0034 [−0.0005, +0.0077] | +0.0197 [−0.0106, +0.0607] | +0.0077 [−0.0011, +0.0185] | +0.0017 [−0.0006, +0.0044] |
| Rocket League | tier S ×1.5                 | −0.0002 [−0.0025, +0.0026] | +0.0009 [−0.0026, +0.0045] | +0.0028 [−0.0103, +0.0169] | −0.0006 [−0.0050, +0.0036] | −0.0002 [−0.0033, +0.0037] |

(CS2 and League were not run with importance weights: their walks take hours each, and the four
other games and the literature agree.)

Calibration by stage, 2022-01 to 2026-11 (180-day smoother):

| Game          | n (final / playoff / group) | Slope b [95% CI]: final / playoff / group                  | Favourite's wins − chance (pts) [95% CI]: final / playoff / group |
| ------------- | --------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------- |
| CS2           | 2337 / 10639 / 56417        | 0.78 [0.66, 0.89] / 0.87 [0.82, 0.92] / 0.90 [0.88, 0.93]  | −3.0 [−5.0, −1.1] / −1.9 [−2.8, −1.0] / −0.9 [−1.3, −0.6]         |
| League        | 498 / 2584 / 22368          | 0.92 [0.67, 1.21] / 1.01 [0.90, 1.12] / 0.98 [0.95, 1.01]  | +1.6 [−2.4, +5.6] / −0.2 [−2.0, +1.5] / −0.3 [−0.9, +0.3]         |
| Dota 2        | 859 / 3189 / 15376          | 0.68 [0.51, 0.85] / 0.72 [0.62, 0.83] / 0.90 [0.86, 0.95]  | −4.4 [−7.6, −1.2] / −3.0 [−4.6, −1.3] / −1.2 [−1.9, −0.5]         |
| Valorant      | 602 / 2611 / 13527          | 0.92 [0.66, 1.25] / 0.85 [0.74, 0.95] / 0.89 [0.84, 0.93]  | +2.1 [−1.6, +5.8] / −2.4 [−4.3, −0.6] / −1.3 [−2.0, −0.5]         |
| Siege         | 192 / 712 / 4997            | 1.17 [0.70, 1.77] / 0.96 [0.74, 1.26] / 0.96 [0.88, 1.04]  | +2.1 [−4.4, +8.6] / −0.8 [−4.3, +2.7] / −0.5 [−1.8, +0.8]         |
| Rocket League | 118 / 648 / 3046            | 0.35 [−0.09, 0.91] / 0.93 [0.73, 1.15] / 0.83 [0.74, 0.93] | −11.5 [−20.6, −2.3] / +1.2 [−2.2, +4.6] / −1.4 [−3.0, +0.2]       |

A stretch per stage (Platt, fitted on 2022–2024), test Δ:

| Game          | Stretch per stage, tuning (b: final; playoff; group) | Test n (finals) | Δ vs no stretch [95% CI]   | Δ vs one stretch for all [95% CI] |
| ------------- | ---------------------------------------------------- | --------------: | -------------------------- | --------------------------------- |
| CS2           | 0.73; 0.91; 0.91                                     |     28708 (935) | −0.0011 [−0.0016, −0.0005] | +0.0000 [−0.0002, +0.0002]        |
| League        | 0.79; 1.05; 0.98                                     |      8103 (210) | −0.0002 [−0.0007, +0.0004] | −0.0000 [−0.0005, +0.0005]        |
| Dota 2        | 0.65; 0.65; 0.89                                     |      7602 (356) | −0.0006 [−0.0025, +0.0011] | +0.0001 [−0.0008, +0.0010]        |
| Valorant      | 0.92; 0.86; 0.90                                     |      6502 (231) | −0.0013 [−0.0022, −0.0003] | +0.0000 [−0.0001, +0.0001]        |
| Siege         | 1.21; 1.00; 0.95                                     |       2245 (69) | −0.0006 [−0.0024, +0.0013] | −0.0006 [−0.0021, +0.0009]        |
| Rocket League | 0.25; 0.83; 0.74                                     |       1236 (47) | +0.0075 [−0.0036, +0.0178] | +0.0023 [−0.0037, +0.0081]        |

- **Importance weights never help and often hurt** (+0.0005 to +0.0037 on test; finals ×2 in
  Siege cost +0.012 on the finals themselves). This matches the literature: a result's
  importance says nothing about strength, and weighting a few matches up inflates their noise.
  **No importance weights.**
- **Finals and playoffs are less predictable** in CS2 and Dota 2 (slopes 0.78 and 0.68 in finals;
  favourites 3–4 points short of their chances): two strong finalists are closer than their
  ratings say. League, Valorant and Siege show no clear stage effect; Rocket League's 118 finals
  are too few to say.
- **But a stage-specific correction does not pay**: a stretch per stage, fitted on 2022–2024, is
  no better on 2025–2026 than one stretch for every stage (±0.002), and one stretch gains at most
  0.001 (§4.5). So the stage is worth _saying_ ("finals are closer than ratings suggest", in the
  info sheet), not modelling.

### 4.10 Every serious core option, re-checked (round 2)

The owner asked that every serious option be evaluated. Round 1 compared Elo, margin-Elo,
Glicko-2, TrueSkill, Weng–Lin and the Kalman filter, each with and without players, against the
smoother (§4.2–4.3). Round 2 adds the state-space smoother, Elo with FIDE's K schedule and an
online player Elo, and re-checks the blend.

**1. State-space dynamic Bradley–Terry** (Glickman 1999; Knorr-Held 2000; the model behind
Whole-History Rating, Coulom 2008, and TrueSkill Through Time, Dangauthier et al. 2007): instead
of the shipped exponential decay of old results, each team's strength is a Gaussian random walk
in 30-day periods (`pd=30`, step sd `rw` logits per period), all periods fitted jointly (a
Laplace approximation, as WHR). Variants: random walk alone (`h=100000`, no decay), and random
walk plus the 180-day decay. TTT itself (Gaussian with expectation propagation) and a full MCMC
posterior were not run: they are the same model class with a different approximation, and
Laplace's is the standard one at this scale (Glickman 1999; Coulom 2008).

Team-only (players off, to isolate the team part's dynamics), tuning Δ · test Δ against the
180-day decay without players:

| Game          | random walk, step 0.1, no decay                         | random walk, step 0.2, no decay                         | random walk 0.2 + 365-day decay                         |
| ------------- | ------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------- |
| CS2           | −0.0007 [−0.0019, +0.0005] · −0.0017 [−0.0031, −0.0001] | −0.0028 [−0.0044, −0.0011] · −0.0029 [−0.0049, −0.0008] | −0.0036 [−0.0051, −0.0021] · −0.0032 [−0.0049, −0.0013] |
| League        | +0.0034 [+0.0014, +0.0052] · +0.0045 [+0.0011, +0.0080] | −0.0039 [−0.0064, −0.0013] · −0.0047 [−0.0088, −0.0005] | −0.0047 [−0.0070, −0.0023] · −0.0059 [−0.0094, −0.0022] |
| Dota 2        | −0.0000 [−0.0021, +0.0023] · −0.0016 [−0.0043, +0.0012] | −0.0046 [−0.0078, −0.0013] · −0.0064 [−0.0107, −0.0020] | −0.0055 [−0.0085, −0.0025] · −0.0077 [−0.0118, −0.0034] |
| Valorant      | +0.0059 [+0.0034, +0.0087] · +0.0069 [+0.0042, +0.0099] | +0.0017 [−0.0009, +0.0046] · +0.0053 [+0.0017, +0.0088] | +0.0001 [−0.0022, +0.0026] · +0.0044 [+0.0009, +0.0080] |
| Siege         | +0.0043 [−0.0001, +0.0088] · +0.0072 [+0.0019, +0.0133] | +0.0020 [−0.0022, +0.0065] · +0.0045 [−0.0015, +0.0107] | +0.0016 [−0.0024, +0.0059] · +0.0037 [−0.0017, +0.0091] |
| Rocket League | +0.0009 [−0.0044, +0.0065] · −0.0035 [−0.0118, +0.0047] | +0.0007 [−0.0066, +0.0085] · −0.0068 [−0.0168, +0.0042] | −0.0007 [−0.0078, +0.0069] · −0.0067 [−0.0160, +0.0035] |

With players (the shipped form), tuning Δ · test Δ against the 180-day smoother with players:

| Game                    | random walk 0.1 + 180-day decay                         | random walk 0.2 + 180-day decay                         | random walk 0.1, no decay                               | random walk 0.2 + 365-day decay                         |
| ----------------------- | ------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------- |
| Dota 2                  | −0.0015 [−0.0038, +0.0007] · +0.0001 [−0.0013, +0.0015] | −0.0005 [−0.0032, +0.0021] · +0.0013 [−0.0008, +0.0033] | +0.0000 [−0.0030, +0.0033] · +0.0015 [−0.0011, +0.0042] | −0.0010 [−0.0038, +0.0018] · +0.0001 [−0.0020, +0.0022] |
| Valorant                | +0.0032 [+0.0017, +0.0047] · +0.0054 [+0.0036, +0.0073] | +0.0043 [+0.0026, +0.0060] · +0.0078 [+0.0054, +0.0103] | +0.0062 [+0.0036, +0.0090] · +0.0056 [+0.0023, +0.0087] | +0.0045 [+0.0026, +0.0063] · +0.0072 [+0.0047, +0.0097] |
| Siege                   | +0.0033 [+0.0008, +0.0063] · +0.0052 [+0.0021, +0.0084] | +0.0041 [+0.0008, +0.0077] · +0.0068 [+0.0027, +0.0105] | +0.0049 [+0.0008, +0.0094] · +0.0064 [+0.0008, +0.0123] | +0.0035 [+0.0003, +0.0070] · +0.0056 [+0.0019, +0.0095] |
| Rocket League           | +0.0006 [−0.0019, +0.0031] · +0.0028 [−0.0009, +0.0069] | +0.0004 [−0.0036, +0.0039] · +0.0057 [+0.0002, +0.0116] | +0.0067 [+0.0016, +0.0119] · −0.0028 [−0.0100, +0.0053] | +0.0016 [−0.0029, +0.0059] · +0.0019 [−0.0038, +0.0085] |
| CS2                     | –                                                       | –                                                       | –                                                       | +0.0018 [+0.0009, +0.0026] · +0.0023 [+0.0012, +0.0034] |
| League (league part on) | –                                                       | –                                                       | –                                                       | +0.0029 [+0.0016, +0.0043] · +0.0039 [+0.0016, +0.0065] |

- **For a team alone, the random walk beats the decay in CS2, League and Dota 2** (−0.003 to
  −0.008, tuning and test agreeing) and loses in Valorant and Siege. A random walk lets a team's
  level move between periods without forgetting old results; the decay forgets them.
- **With players' parts, that gain disappears**: a random-walk team part on top of players is
  level with the shipped decay in Dota 2 and worse in the other five (CS2 +0.002 and League
  +0.004 on test, though their team-only walks gained most). The players' parts already carry
  what the walk captures (a team's level moves mostly when its players change, §5.7).
- So the shipped form (decay, players) stays. A state-space team part is the better choice only
  where no line-ups exist (before 2022 in the all-time fits of §7.5).

**2. Elo with FIDE-style K schedules** (`elo2.ts`; §8.5 for FIDE's rules): K = k0 for a team's
first n maps, then k1, chosen on tuning from k0 ∈ {24, 40, 64}, k1 ∈ {8, 16, 24}, n ∈ {30, 100},
with and without a newcomer start at its tier's average and the 400-point cap.

| Game          | Plain Elo, chosen (tuning) | FIDE-style schedule, chosen (tuning) | Test Δ schedule vs plain | Test Δ schedule vs smoother |
| ------------- | -------------------------- | ------------------------------------ | ------------------------ | --------------------------- |
| CS2           | k=24 (0.6370)              | k0 40, k1 16 (0.6323)                | −0.0058                  | +0.0161 [+0.0129, +0.0191]  |
| League        | k=32 (0.6212)              | k0 40, k1 24 (0.6199)                | −0.0027                  | +0.0411 [+0.0325, +0.0501]  |
| Dota 2        | k=16 (0.6307)              | k0 40, k1 16 (0.6274)                | −0.0040                  | +0.0250 [+0.0178, +0.0324]  |
| Valorant      | k=32 (0.6280)              | k0 40, k1 24 (0.6268)                | −0.0039                  | +0.0192 [+0.0138, +0.0252]  |
| Siege         | k=32 (0.6449)              | k0 64, k1 24 (0.6419)                | −0.0039                  | +0.0224 [+0.0130, +0.0322]  |
| Rocket League | k=8 (0.6066)               | k0 24, k1 8 (0.6023)                 | −0.0075                  | +0.0374 [+0.0170, +0.0548]  |

- A schedule beats a single K in every game (new teams move faster, as FIDE intends), but Elo
  stays 0.02–0.04 log-loss behind the smoother on test: the smoother's per-team uncertainty
  does what the schedule approximates, and it revises opponents' past strengths, which no
  filter can.
- A newcomer start at its tier's average established rating was worse in every game (+0.007
  to +0.029 on tuning): newcomers are weaker than a tier's established teams. The 400-point cap
  changed nothing (±0.0008). A longer newcomer span (n = 100) was worse than 30.

**3. An online player rating from results** (asked for by the parallel player study,
PLAYER-RATINGS.md §5.4 and §7.3, which found it the largest gain on OpenDota and Leaguepedia data).
`pelo.ts`: an Elo per player; a side is the mean of its line-up's ratings (a team-id Elo where no
line-up is known); after every map each player moves by K·(result − forecast). K chosen on
2022–2024 from {8, 16, 24, 32, 48}.

Alone, tuning log-loss (lower is better):

|                            | CS2         | League      | Dota 2      | Valorant    | Siege       | Rocket League |
| -------------------------- | ----------- | ----------- | ----------- | ----------- | ----------- | ------------- |
| player Elo (K chosen)      | 0.6324 (24) | 0.6158 (32) | 0.6224 (24) | 0.6239 (32) | 0.6486 (32) | 0.5910 (16)   |
| team Elo (K chosen)        | 0.6370      | 0.6212      | 0.6307      | 0.6280      | 0.6449      | 0.6066        |
| Kalman filter with players | 0.6278      | 0.6135      | 0.6216      | 0.6237      | 0.6473      | 0.6007        |
| smoother (180 days)        | 0.6186      | 0.5971      | 0.6125      | 0.6125      | 0.6257      | 0.6090        |

As the smoother's partner, the blend with player Elo against the blend with the Kalman filter
(each with its own shared w chosen on tuning; test window, `round2.ts versus`):

| Game          | Smoother + Kalman (w 0.7) | Smoother + player Elo, K per game (w 0.65) | Δ [95% CI]                 | Smoother + player Elo, K = 24 everywhere (w 0.7) | Δ [95% CI]                 |
| ------------- | ------------------------: | -----------------------------------------: | -------------------------- | -----------------------------------------------: | -------------------------- |
| CS2           |                    0.6097 |                                     0.6097 | −0.0000 [−0.0005, +0.0004] |                                           0.6101 | +0.0004 [−0.0000, +0.0007] |
| League        |                    0.5755 |                                     0.5759 | +0.0004 [−0.0003, +0.0011] |                                           0.5760 | +0.0005 [+0.0000, +0.0010] |
| Dota 2        |                    0.5848 |                                     0.5834 | −0.0013 [−0.0023, −0.0004] |                                           0.5843 | −0.0005 [−0.0012, +0.0003] |
| Valorant      |                    0.6184 |                                     0.6186 | +0.0002 [−0.0005, +0.0010] |                                           0.6183 | −0.0000 [−0.0006, +0.0006] |
| Siege         |                    0.6088 |                                     0.6086 | −0.0002 [−0.0010, +0.0006] |                                           0.6089 | +0.0001 [−0.0007, +0.0009] |
| Rocket League |                    0.5218 |                                     0.5196 | −0.0022 [−0.0052, +0.0008] |                                           0.5200 | −0.0018 [−0.0044, +0.0012] |

A pool of all three (smoother, Kalman, player Elo), weights shared and chosen on tuning, put
0.7 / 0 / 0.3 on them: the player Elo replaces the filter, and the filter adds nothing beside it.

- **The player study's finding holds on production's data**: rating players online from
  results beats rating teams (team Elo) in five of six games, and it carries strength across
  roster moves that the smoother's 180-day players' parts react to slowly.
- **As a partner for the smoother it is as good as the Kalman filter with players**, not
  better: with one K for every game the two blends are level within ±0.0005 in five games
  (Rocket League −0.0018, unsure). Both are online player ratings; the Kalman filter is the
  same idea with a variance per player.
- **Choice**: the simpler one. A player Elo with one K (24) is one number per player, no
  variance, and the form every chess reader knows (FIDE's update rule, §8.5); the Kalman
  filter adds a per-player uncertainty that nothing shown uses. Recommendation: **smoother 0.7 +
  player Elo 0.3** as the forecast, with the Kalman filter as an equivalent fallback (owner
  decision 2 in §13).

**4. Ensembles.** Round 1's blend (smoother 0.7, Kalman filter with players 0.3) re-checked on
the round 2 harness:

Smoother (180 days; League with its league part) and Kalman filter with players, a weighted mean
of log-odds, w chosen on 2022–2024 only (`round2.ts blend`):

| Game          | w per game (tuning) | Test: shared w = 0.7 vs smoother alone | Test: per-game w vs shared | Test: blending points vs blending chances | Largest \|Δp\|, points vs chances |
| ------------- | ------------------: | -------------------------------------- | -------------------------- | ----------------------------------------- | --------------------------------: |
| CS2           |                 0.7 | −0.0053 [−0.0061, −0.0045]             | +0.0000                    | +0.0006 [+0.0004, +0.0009]                |                           7.6 pts |
| League        |                0.85 | −0.0023 [−0.0046, −0.0003]             | +0.0004 [−0.0006, +0.0015] | +0.0009 [+0.0005, +0.0013]                |                           7.0 pts |
| Dota 2        |                0.65 | −0.0088 [−0.0108, −0.0071]             | −0.0009 [−0.0012, −0.0006] | +0.0010 [+0.0006, +0.0014]                |                           7.8 pts |
| Valorant      |                 0.7 | −0.0047 [−0.0066, −0.0029]             | +0.0000                    | +0.0006 [−0.0000, +0.0012]                |                           5.0 pts |
| Siege         |                0.95 | −0.0039 [−0.0061, −0.0016]             | +0.0030 [+0.0012, +0.0049] | +0.0007 [+0.0001, +0.0014]                |                           4.4 pts |
| Rocket League |                 0.4 | −0.0071 [−0.0121, −0.0028]             | +0.0016 [−0.0039, +0.0067] | +0.0045 [+0.0018, +0.0073]                |                           8.4 pts |

With region parts in the smoother (ra = 0.25) the shared w is again 0.7 and the blend gains
−0.0022 (League) to −0.0088 (Dota 2) over that smoother: the region gain (§4.8) and the blend gain
add up.

A three-model pool (smoother, filter, and the team-only random walk of point 1), weights shared
and chosen on tuning (0.4 / 0.3 / 0.3), against the smoother alone: CS2 −0.0057, League −0.0000,
Dota 2 −0.0082, Valorant −0.0042, Siege −0.0031, Rocket League −0.0052: no better than the
two-model blend except in CS2 (by 0.0004).

- **The 70/30 blend is confirmed**, now with w chosen on the tuning window only (round 1's 0.7
  was the median of per-game choices): the shared optimum is again 0.7, and it gains in all six
  games (−0.002 to −0.009).
- **One weight for all games**: per-game weights are better only in Dota 2 (−0.0009) and worse in
  Siege (+0.0030); one weight also keeps one scale.
- **Blending points is slightly worse than blending chances** (+0.0006 to +0.0010; Rocket League
  +0.0045, because best-of-five and -seven series amplify a map-level difference). A series
  chance from blended points is not the blend of the two series chances. Recommendation:
  **forecast with the blended chances; show the blended points** as the rating. The two differ by
  at most 4–8 percentage points, in long series between close teams.
- **No third model**: a pool of three adds nothing.

### 4.11 Conclusion on the core, round 2

The proposed forecast: the smoother (half-life 180 days, players' parts, League's league part)
**with region parts** (ra = 0.5), blended **70/30 with a player Elo** (K = 24) on the log-odds,
against the shipped model and the site before 2026-12 on the test window (`round2.ts final`):

| Game          | Test log-loss | Δ vs shipped [95% CI]      | Δ vs M0 [95% CI]           | Calibration slope [95% CI] | Round 1's proposal (no regions, Kalman partner), recomputed on the same rows: Δ vs shipped |
| ------------- | ------------: | -------------------------- | -------------------------- | -------------------------- | ------------------------------------------------------------------------------------------ |
| CS2           |        0.6080 | −0.0088 [−0.0103, −0.0074] | −0.0294 [−0.0325, −0.0263] | 0.91 [0.87, 0.95]          | −0.0070                                                                                    |
| League        |        0.5757 | −0.0044 [−0.0066, −0.0022] | −0.0427 [−0.0511, −0.0348] | 1.09 [1.03, 1.14]          | −0.0046                                                                                    |
| Dota 2        |        0.5829 | −0.0122 [−0.0145, −0.0100] | −0.0432 [−0.0508, −0.0353] | 0.96 [0.90, 1.02]          | −0.0104                                                                                    |
| Valorant      |        0.6170 | −0.0079 [−0.0103, −0.0056] | −0.0336 [−0.0397, −0.0276] | 0.94 [0.86, 1.02]          | −0.0066                                                                                    |
| Siege         |        0.6084 | −0.0067 [−0.0093, −0.0041] | −0.0243 [−0.0330, −0.0161] | 1.07 [0.94, 1.20]          | −0.0062                                                                                    |
| Rocket League |        0.5163 | −0.0190 [−0.0249, −0.0136] | −0.0741 [−0.0901, −0.0554] | 1.00 [0.85, 1.19]          | −0.0135                                                                                    |

- Better than the shipped model in all six games (−0.004 to −0.019) and than round 1's proposal
  in five (League level: −0.0044 against −0.0046). Calibration slopes 0.91–1.09.
- **Tested and not adopted**: importance and stage weights (§4.9), a stage stretch (§4.9),
  a state-space team part (§4.10.1), Elo with FIDE's K schedule (§4.10.2), a league prior by
  region (§4.8), a third model in the pool (§4.10.4), per-game blend weights (§4.10.4).
- **The region spread is 0.5**, chosen on tuning: it is a little better than 0.25 on 2022–2024
  in Dota 2, Valorant, Siege and Rocket League and level in CS2 and League (§4.8). At 0.25 the
  test gains above are 0.0002–0.0007 smaller (Rocket League 0.0021). The blend's w was checked
  with region parts at 0.25 (again 0.7, §4.10.4) and kept.

### 4.12 How sure a side is, and how unsure a chance is (2026-12-15)

**The theory.** The fit is a penalised likelihood, and its deviations are the Laplace
approximation: near its peak the posterior of the parts is normal, with the inverse of the
curvature H as its covariance (Tierney & Kadane 1986; Glickman 1999 and Coulom 2008 use it for
ratings). A side's strength is a sum of parts with shares c (its team's part, its home region's,
and each player's at 1/n, §4.8), so its variance is cᵀH⁻¹c, curvature between the parts
included. `Strengths.side` takes H among the side's own parts, inverted as one block, with every
other part held where the fit put it (a slight underestimate of the full cᵀH⁻¹c, measured below).
A map informs the side's sum once, however the fit splits it among the parts.

**The defect.** Before 2026-12-15 each part's own curvature was inverted alone and the variances
were added: H was taken as diagonal, each part's variance the one it has with all the others
known (1/H_ii), not its own ((H⁻¹)_ii). A team that keeps its players lends the same maps to its
own part and, a share each, to its players' parts; their parts are strongly tied (large curvature
between them), and dropping that tie counted the maps twice, so the deviation came out about √2
too high. Where players come and go the error is smaller, and for a line-up that is new it ran
the other way: the few maps its players have played barely tell their parts from the team's, which
the sum of 1/H_ii hid, so the deviation came out too low. On simulated two-year records (30 teams in three regions and two tiers, weekly
transfers, rebuilt rosters), against each side's gap to the field's average from the full H⁻¹:

| Deviation shown ÷ exact | Stable rosters | With transfers and rebuilds |
| ----------------------- | -------------- | --------------------------- |
| Parts added (before)    | 1.33–1.42      | median 1.14–1.18, max 1.40  |
| One block (now)         | 1.00–1.03      | median 0.96–0.99, max 1.04  |

**A chance needs one more term.** The fit holds every strength still over its two years (weighted
by age, as Dixon & Coles 1997 weight theirs), so its deviation says how sure it is of a strength
as the maps show it, not how far the strength may have moved since. State-space models carry
that as process noise: Glicko's c (Glickman 1999), TrueSkill's τ (Herbrich et al. 2006),
Knorr-Held 2000's random walk. A chance therefore adds a drift per side: spread² = block² + 2·τ²
(`DRIFT`, τ = 50 points), the block being both sides' parts at once, the second's shares taken
away (a part both carry, their region, cancels; their maps against each other count once). The
table's ± stays the block's alone: it says how sure Kiming is of a strength, not of a match.

**The backtest** (`spread.ts`, the walk of §2.2 with the app's own strengths and Elo; the
"before" chances reproduce the research's cached rows to 1e-15, Valorant aside, whose region tags
changed with the Türkiye fix of the same day). The site's blended chance, log-loss; τ chosen on
tuning over 0–100 and over a factor on the block (1.1–1.5) as the alternative form: the optimum
is flat from 40 to 60 (pooled tuning log-loss 0.60899 at 50 and 60; 0.60910 with no drift; 0.60937
before), and every factor does worse than τ.

| Game          | Tuning: before |  block | block + τ 50 | Test: before | block + τ 50 | Δ test [95% CI]            | Slope before → after |
| ------------- | -------------: | -----: | -----------: | -----------: | -----------: | -------------------------- | -------------------- |
| CS2           |         0.6156 | 0.6154 |       0.6152 |       0.6080 |       0.6074 | −0.0006 [−0.0008, −0.0004] | 0.91 → 0.94          |
| League        |         0.5953 | 0.5945 |       0.5948 |       0.5757 |       0.5756 | −0.0001 [−0.0003, +0.0001] | 1.09 → 1.10          |
| Dota 2        |         0.6060 | 0.6059 |       0.6057 |       0.5829 |       0.5824 | −0.0005 [−0.0009, −0.0001] | 0.96 → 1.00          |
| Valorant      |         0.6097 | 0.6096 |       0.6095 |       0.6170 |       0.6168 | −0.0002 [−0.0005, +0.0001] | 0.94 → 0.95          |
| Siege         |         0.6265 | 0.6259 |       0.6261 |       0.6084 |       0.6081 | −0.0003 [−0.0006, +0.0001] | 1.07 → 1.06          |
| Rocket League |         0.5957 | 0.5974 |       0.5946 |       0.5163 |       0.5168 | +0.0006 [−0.0007, +0.0018] | 1.00 → 1.02          |

Better or level in every game; Rocket League's interval holds 0. Without the drift the block
alone is a little better overall but makes Rocket League's chances too sure (tuning +0.0017 [+0.0006,
+0.0027]).

**The gates.** By spread, the chances stay honest up to 280 and the favourite wins less often than
said beyond it (test, all games, block: 57.2% said, 52.9% won), as v1 §5.1 found: `UNKNOWN` and
`FIRM` stay. The share of firm chances is about as before (CS2 83% → 82%, League 70% → 68%,
Valorant 63% → 65%, Siege 58% → 61%). The table's gate (deviation under 75, v1 §5.2) stays. The sides the block alone brings under
75 are known as well as the rest: between two sides under 75 on the test window, where one is under
it only by the block, the chances are as calibrated (slope 1.04 [0.92, 1.17] in CS2 on 1,410
series, 1.01 in League, 1.00 in Rocket League) as where both were under it before (0.83, 0.89, 0.80);
those sides had played a median 26 series before (CS2; League 112, Rocket League 11). Production,
rated afresh with the block on 2026-12-15 (Rocket League also with start.gg's sets, RATINGS.md
§15.6, which moved no deviation by more than 2 points), places CS2 204 → 224 teams, League
44 → 80, Valorant 41 → 61, Dota 2 52 → 54, Siege 8 → 8 and Rocket League 13 → 16. Teams with a new
line-up now stay out longer: Karmine Corp in Rocket League (116 series, ±82 → ±93) and
Spacestation (±74 → ±81) each fielded a player in their first event on 2026-12-09. An earlier
estimate here, which divided the old deviations by √2, promised more (Rocket League ~21) and was
wrong.

**Left as it is.** Chances worked out from two kept rows (`chanceOf`: compare, seasons) add the two
deviations and the drift, which counts a region both carry twice; with the internationals that
link the regions, that part is a few points.

**Versions.** The chances' model name (`teamModelOf`) carries the spread (`SPREAD`), so the
scorecard and the monthly calibration count the new chances apart from the old. The history's
version (`historyModelOf`) does not: the ratings' means are the fit's as before, and walking half
a year of history afresh for every game would cost tens of megabytes of the backend's monthly
allowance. The kept history's band narrows from 2026-12-15 on, and the older points leave the
store within 26 weeks (§9.5). Two small changes ride along without a new version:

- Leagues named with accents, such as Türkiye's and México's, now find their region.
- The player Elo counts a series without a known line-up for the team's last known line-up,
  where it used to move a separate team-id rating. Blended log-loss, new minus old (the strength
  side unchanged): tuning CS2 −0.0003 [−0.0004, −0.0002], League 0.0000, Dota 0.0000, Valorant
  −0.0001, Siege −0.0004, Rocket League +0.0013 [0.0000, +0.0028]; test CS2 0.0000, League
  0.0000, Dota −0.0003 [−0.0005, −0.0001], Valorant +0.0002, Siege −0.0003, Rocket League
  +0.0001. The test numbers above use the old Elo; the new one moves them by at most 0.0003.

## 5. Inactivity and roster changes

### 5.1 How official rankings handle it

- **FIDE**: a player with no rated game for 12 months is inactive and leaves the published top
  lists; the rating itself is kept unchanged and comes back with the next game (FIDE Rating
  Regulations; the 2020 pandemic rule lengthened this to 24 months for a while). No decay.
- **Valve's Regional Standings** (ValveSoftware/counter-strike_regional_standings, `model/`):
  results of the last 180 days only, each weighted linearly from 1 (the last 30 days) down to 0
  at 180 days; a team is the same team when **3 of its 5 players** are the same, and its current
  roster is the players with 5+ of its last 10 matches. Prize money stays with the organisation's
  event results, not the roster. No separate inactivity rule: age alone fades a team out.
- **HLTV**: points for achievement over the past year (decaying monthly), form over the last two
  months and the last 10 LAN events. The formula is not published.
- **Riot's Global Power Rankings** (2024): Elo per team blended 80/20 with its league's Elo,
  updated per game.
- **Glicko** grows a rating's deviation with time away (Glickman 1999); TrueSkill adds τ² per
  period. The rating's best guess does not move; only its certainty falls.

### 5.2 What Kiming's model already does

With time weights, a team that stops playing loses evidence day by day: after one half-life
(120 days) its maps count half, and its strength slides towards its tier's (or league's) middle
while its deviation grows. The table places a team only with deviation under 75 and a series
in the last 180 days (v1 §5.2). Players' parts carry a roster's strength to its new team.

### 5.3 Do returning or rebuilt teams get the wrong chances? (`inactive.ts cuts`)

Bias = the side's mean (won − chance), percentage points; below 0, the model rated it too high.
Tuning and test windows together:

| Game          | Cut                     |      n | M0 bias [CI] · log-loss     | kf:e=0.001,s0=1.2,p=1 bias [CI] · log-loss | bt:p=0 bias [CI] · log-loss | ship bias [CI] · log-loss  |
| ------------- | ----------------------- | -----: | --------------------------- | ------------------------------------------ | --------------------------- | -------------------------- |
| CS2           | back after 30–89 days   |   3221 | +0.4 [−1.1, +1.9] · 0.620   | −0.2 [−1.5, +1.3] · 0.603                  | −0.4 [−1.8, +1.1] · 0.602   | +0.2 [−1.2, +1.6] · 0.594  |
| CS2           | back after 90–179 days  |    718 | −1.7 [−4.9, +1.4] · 0.661   | −4.3 [−7.4, −1.3] · 0.620                  | −3.0 [−6.2, −0.1] · 0.619   | −2.8 [−5.6, −0.0] · 0.596  |
| CS2           | back after 180+ days    |    860 | −0.7 [−3.6, +2.1] · 0.654   | −3.7 [−6.4, −0.8] · 0.605                  | −4.5 [−7.2, −1.8] · 0.624   | −3.5 [−6.0, −0.7] · 0.604  |
| CS2           | 3+ new players          |   2160 | −0.6 [−2.5, +1.2] · 0.658   | −1.9 [−3.7, −0.2] · 0.608                  | −2.4 [−4.2, −0.6] · 0.630   | −1.4 [−3.2, +0.4] · 0.610  |
| CS2           | no break, ≤1 new player | 128009 | +0.4 [+0.3, +0.5] · 0.638   | +0.3 [+0.2, +0.3] · 0.623                  | +0.3 [+0.2, +0.4] · 0.624   | +0.2 [+0.2, +0.3] · 0.620  |
| League        | back after 30–89 days   |   1869 | +1.2 [−0.1, +2.6] · 0.643   | +2.7 [+1.4, +4.4] · 0.616                  | +1.0 [−0.1, +2.3] · 0.627   | +1.6 [+0.6, +3.0] · 0.608  |
| League        | back after 90–179 days  |    837 | −0.1 [−2.5, +2.3] · 0.652   | −0.7 [−3.1, +1.7] · 0.645                  | −0.5 [−3.0, +1.9] · 0.637   | −0.2 [−2.6, +2.3] · 0.636  |
| League        | back after 180+ days    |    341 | +3.0 [−1.8, +7.7] · 0.678   | −1.2 [−5.7, +3.1] · 0.646                  | +1.2 [−3.0, +5.6] · 0.669   | +2.6 [−2.0, +7.3] · 0.666  |
| League        | 3+ new players          |   1497 | −2.4 [−4.2, −0.6] · 0.662   | −2.2 [−3.9, −0.5] · 0.623                  | −2.9 [−4.6, −1.1] · 0.650   | −1.9 [−3.6, −0.1] · 0.635  |
| League        | no break, ≤1 new player |  46847 | +0.0 [−0.0, +0.1] · 0.615   | −0.0 [−0.1, +0.0] · 0.606                  | +0.0 [−0.0, +0.1] · 0.601   | +0.0 [−0.0, +0.1] · 0.587  |
| Dota 2        | back after 30–89 days   |   1071 | +3.9 [+1.5, +6.3] · 0.613   | +4.7 [+2.5, +7.2] · 0.590                  | +3.1 [+0.8, +5.3] · 0.594   | +3.6 [+1.4, +6.0] · 0.585  |
| Dota 2        | back after 90–179 days  |    209 | −3.1 [−8.1, +1.7] · 0.611   | −2.7 [−7.7, +1.7] · 0.595                  | −4.2 [−9.3, +0.6] · 0.616   | −2.7 [−7.6, +2.3] · 0.595  |
| Dota 2        | back after 180+ days    |    258 | +1.0 [−5.5, +6.6] · 0.603   | −3.7 [−10.2, +1.6] · 0.587                 | −2.7 [−9.5, +3.1] · 0.636   | −3.0 [−9.9, +2.7] · 0.607  |
| Dota 2        | 3+ new players          |   1099 | −0.1 [−2.8, +2.7] · 0.627   | +0.2 [−2.2, +2.8] · 0.581                  | −1.3 [−3.8, +1.4] · 0.611   | −0.3 [−2.7, +2.3] · 0.591  |
| Dota 2        | no break, ≤1 new player |  34857 | +0.1 [−0.0, +0.3] · 0.629   | +0.2 [+0.0, +0.3] · 0.608                  | +0.1 [+0.0, +0.3] · 0.614   | +0.1 [−0.1, +0.2] · 0.606  |
| Valorant      | back after 30–89 days   |   1905 | +3.1 [+1.5, +4.9] · 0.655   | +3.1 [+1.5, +4.9] · 0.626                  | +3.1 [+1.6, +4.9] · 0.630   | +3.2 [+1.7, +5.0] · 0.628  |
| Valorant      | back after 90–179 days  |    643 | +4.6 [+1.5, +7.9] · 0.673   | +4.8 [+1.7, +8.2] · 0.637                  | +4.9 [+2.1, +8.1] · 0.629   | +4.8 [+2.1, +7.9] · 0.625  |
| Valorant      | back after 180+ days    |    446 | +3.8 [+0.2, +7.9] · 0.725   | +0.6 [−3.4, +4.7] · 0.699                  | +1.7 [−2.3, +5.8] · 0.676   | +1.7 [−2.1, +5.9] · 0.677  |
| Valorant      | 3+ new players          |    922 | −1.6 [−4.3, +1.0] · 0.670   | −1.8 [−4.5, +0.7] · 0.631                  | −1.8 [−4.6, +0.9] · 0.648   | −1.6 [−4.3, +0.9] · 0.635  |
| Valorant      | no break, ≤1 new player |  28730 | +0.1 [−0.1, +0.2] · 0.642   | +0.1 [−0.1, +0.2] · 0.627                  | +0.1 [−0.1, +0.2] · 0.617   | +0.0 [−0.1, +0.1] · 0.616  |
| Siege         | back after 30–89 days   |    676 | +0.8 [−1.9, +3.8] · 0.636   | +0.8 [−1.8, +3.7] · 0.627                  | −0.2 [−2.9, +2.7] · 0.628   | +0.1 [−2.6, +3.0] · 0.623  |
| Siege         | back after 90–179 days  |    246 | +1.6 [−3.5, +8.0] · 0.700   | +0.3 [−4.4, +5.5] · 0.639                  | +1.5 [−3.3, +6.9] · 0.647   | +1.5 [−3.2, +6.9] · 0.646  |
| Siege         | back after 180+ days    |    106 | +8.2 [−0.3, +15.7] · 0.662  | +3.2 [−4.8, +11.1] · 0.645                 | +7.1 [−1.3, +15.6] · 0.670  | +6.2 [−1.9, +14.2] · 0.655 |
| Siege         | 3+ new players          |    163 | −3.5 [−10.7, +4.3] · 0.648  | −5.0 [−11.7, +2.1] · 0.603                 | −3.6 [−10.4, +3.8] · 0.622  | −3.8 [−10.7, +3.7] · 0.620 |
| Siege         | no break, ≤1 new player |  10344 | +0.3 [+0.1, +0.5] · 0.634   | +0.3 [+0.1, +0.5] · 0.633                  | +0.3 [+0.1, +0.5] · 0.619   | +0.2 [+0.1, +0.5] · 0.620  |
| Rocket League | back after 30–89 days   |    386 | +2.4 [−0.6, +5.7] · 0.552   | +1.5 [−1.4, +4.7] · 0.527                  | +1.8 [−1.0, +5.0] · 0.530   | +1.6 [−1.1, +4.5] · 0.520  |
| Rocket League | back after 90–179 days  |    113 | −0.9 [−8.0, +6.4] · 0.556   | +0.6 [−6.6, +8.3] · 0.554                  | −0.4 [−7.5, +7.1] · 0.524   | +1.1 [−5.7, +8.4] · 0.488  |
| Rocket League | back after 180+ days    |    117 | +1.5 [−6.7, +7.5] · 0.569   | +0.8 [−7.3, +7.5] · 0.523                  | +1.9 [−6.1, +7.8] · 0.588   | +1.1 [−6.7, +7.2] · 0.536  |
| Rocket League | 3+ new players          |     50 | +11.0 [−6.0, +28.2] · 0.687 | +6.7 [−8.2, +21.6] · 0.522                 | +8.4 [−6.9, +24.3] · 0.595  | +8.7 [−4.8, +22.7] · 0.471 |
| Rocket League | no break, ≤1 new player |   6645 | +0.4 [+0.3, +0.6] · 0.610   | +0.2 [+0.0, +0.4] · 0.589                  | +0.4 [+0.3, +0.6] · 0.598   | +0.4 [+0.2, +0.5] · 0.594  |

- **Breaks do not hurt the way a decay assumes, and the sign differs by game.** Teams back
  after one to three months do _better_ than the shipped forecast in Dota 2 (+3.6 points),
  Valorant (+3.2) and League (+1.6), and as forecast in CS2, Siege and Rocket League.
  Valorant's teams back after 90–179 days do better still (+4.8). Only CS2's teams back after
  90 days or more do worse than forecast (−2.8 and −3.5 points). The model already lets an
  absent team's strength slide towards its tier's middle; in most games that is enough or too
  much.
- **Rebuilt line-ups (3+ new players)** are forecast a little too high in League (−1.9 points,
  interval just below 0) and without a clear bias elsewhere (CS2 −1.4, Valorant −1.6, Dota 2
  −0.3; Siege and Rocket League have too few cases). The players' parts carry most of a
  rebuild; a separate roster jump is not warranted.
- **A tested remedy**: a shift of δ log-odds per year away (capped at two years), δ chosen on
  2022–2024 per game, scored on 2025–2026 on the series with a side back after 90+ days
  (`inactive.ts remedy`):

| Game          | δ chosen (log-odds per year away) | Test Δ log-loss on series with a side back after 90+ days [95% CI] [n] |
| ------------- | --------------------------------: | ---------------------------------------------------------------------- |
| CS2           |                               0.1 | −0.0057 [−0.0096, −0.0017] [n 581]                                     |
| League        |                              -0.2 | +0.0015 [−0.0046, +0.0075] [n 306]                                     |
| Dota 2        |                               0.1 | +0.0026 [−0.0069, +0.0125] [n 192]                                     |
| Valorant      |                              -0.1 | −0.0042 [−0.0085, −0.0001] [n 319]                                     |
| Siege         |                              -0.4 | −0.0319 [−0.0762, +0.0065] [n 82]                                      |
| Rocket League |                              -0.2 | −0.0002 [−0.0146, +0.0217] [n 77]                                      |

The chosen δ is a _penalty_ in CS2 and Dota 2 and a _bonus_ in the other four. It helps CS2
(−0.006 on its 581 such series) and Valorant (−0.004), and nothing elsewhere. Spread over
all of CS2's test series that is −0.0001: not worth a rule, and a rule whose sign differs by
game is a fitted accident until it holds for years.

### 5.4 Who sits in the table who should not? (`inactive.ts audit`)

At every month's end since 2020 with 180 days of results after it, the shipped table's top 10
(deviation < 75, played within 180 days):

| Game          | Month-ends | Top-10 places | …idle 90–180 days | …never played again | …most of last line-up playing elsewhere | #1 idle 90+ days |
| ------------- | ---------: | ------------: | ----------------: | ------------------: | --------------------------------------: | ---------------: |
| CS2           |         85 |           850 |          8 (0.9%) |           12 (1.4%) |                                3 (0.4%) |                0 |
| League        |         69 |           690 |         19 (2.8%) |           29 (4.2%) |                                8 (1.2%) |                0 |
| Dota 2        |         85 |           850 |         18 (2.1%) |           31 (3.6%) |                               23 (2.7%) |                0 |
| Valorant      |         29 |           290 |          1 (0.3%) |            8 (2.8%) |                                0 (0.0%) |                0 |
| Siege         |         19 |           190 |          3 (1.6%) |            0 (0.0%) |                                0 (0.0%) |                0 |
| Rocket League |         82 |           820 |         72 (8.8%) |           74 (9.0%) |                               63 (7.7%) |                1 |

Read by hand, the worst cases are not inactive champions but **identity breaks**: SK telecom T1
(last played 2019-11-03) stayed #2–#3 in League until March 2020 because PandaScore filed the
renamed T1 under a new id; DAMWON Gaming did the same in 2021 (to DWG KIA); DBL PONEY was CS2's
#1 on 2022-03-01, six weeks after its last series, a roster that had disbanded. Rocket League,
with the fewest series, has the most stale places (9%).

### 5.5 Recommendation

Separate **the forecast** from **the table**:

- **Forecast**: no change. No decay beyond the half-life, no jump at roster changes (v1 §11.3
  tested jumps; §5.3 shows breaks cost less than the model already assumes, except a little
  in CS2). The players' parts are what follow a roster.
- **Table** (who is placed), three rules, the first two from FIDE and Valve:
  1. **Active**: a series in the last 90 days to be placed (FIDE's spirit, Valve's fade); 90
     to 180 days away: listed greyed as "inactive since …"; after 180 days: not listed.
  2. **Roster core**: a team is placed only while at least 3 of the 5 players of its last
     line-up have not since played for another team (Valve's 3-of-5 rule, read from the
     line-ups Kiming has). A team whose core left is shown "roster left (to X)" until it plays
     with a new line-up.
  3. **Successor ids**: a rename (SKT → T1, DAMWON → DWG KIA) joins the two ids into one team,
     from Leaguepedia's `TeamRenames` (already read for careers) and, elsewhere, from a line-up
     that carries on unchanged under a new id on the day the old one stops.
- Neither rule touches the strength: a team that returns with its core comes back at the
  strength the model has, which §5.3 says is about right (too low in most games, a little too
  high in CS2 after 90+ days).

### 5.6 How long is "active", per game (round 2)

Round 1 proposed one rule: placed if a series in the last 90 days, greyed to 180. Seasons
differ by game (League's splits, Valorant's VCT off-season, Rocket League's summer), so the
rule should follow each game's calendar. The test (`activity.ts`): top team-years (15+ series at
tier S or A in a calendar year, 2019–2025), the longest gap in each such year (normally the
off-season), and for their idle spells the chance of playing again within 180 days given d
days idle.

| Game          | Top team-years | Longest gap in the year: median / 75th / 90th pct (days) | P(back within 180 d \| idle 30 / 60 / 90 / 120 / 180 d) | Gaps > 90 d among top teams that came back |
| ------------- | -------------: | -------------------------------------------------------- | ------------------------------------------------------- | -----------------------------------------: |
| CS2           |            242 | 42 / 51 / 62                                             | 94% / 79% / 61% / 45% / 21% (n 1154/322/166/115/80)     |                                       0.4% |
| League        |            390 | 69 / 90 / 115                                            | 93% / 90% / 84% / 78% / 37% (n 1634/1071/623/440/147)   |                                       1.9% |
| Dota 2        |            200 | 49 / 66 / 83                                             | 90% / 71% / 47% / 34% / 19% (n 1068/332/182/143/107)    |                                       0.5% |
| Valorant      |             78 | 70 / 96 / 112                                            | 97% / 93% / 86% / 75% / 48% (n 497/228/115/59/27)       |                                       2.2% |
| Siege         |            144 | 63 / 82 / 123                                            | 93% / 85% / 73% / 59% / 12% (n 735/345/182/119/51)      |                                       1.8% |
| Rocket League |            215 | 60 / 88 / 139                                            | 77% / 64% / 49% / 38% / 27% (n 682/399/269/210/166)     |                                       3.4% |

Two signals decide the cut: how long a top team's normal break is (the 90th percentile of its
longest gap in a year), and whether a top team idle for 90 days is still likely to return
(the 90-day column).

- **CS2 and Dota 2**: breaks are short (90th percentile 62 and 83 days) and after 90 idle days
  only 61% and 47% return within half a year. 90 days fits.
- **League and Valorant**: the off-season is long (90th percentile 115 and 112 days; a quarter
  of top teams' years have a break over 90 days) and after 90 idle days 84–86% still return. A
  90-day rule would grey the world's best League and Valorant teams every winter. **120 days.**
- **Siege** is between: breaks to 123 days at the 90th percentile, 73% return after 90 days.
  120 days, with the greying doing the rest.
- **Rocket League**: breaks can be long (90th percentile 139 days) but after 90 idle days only
  49% return: three-player rosters dissolve quickly. 90 days; the summer break greys some top
  teams for a few weeks, which is honest.
- After 180 days idle, 12–48% come back within the next half year; delisting at 180 days in
  every game (as round 1) is right: a team that returns is listed again at its next series.

**Rule (replaces §5.5's first rule):** placed if a series in the last **90 days** (CS2, Dota 2,
Rocket League) or **120 days** (League, Valorant, Siege); greyed "inactive since …" up to 180
days; then not listed. The forecast does not change (§5.3). The numbers per game are a setting,
re-checked yearly with `activity.ts`.

### 5.7 Roster changes per game, and the "same team" rule (round 2)

Round 1 proposed Valve's rule (a team stays placed while 3 of the 5 players of its last line-up
have not left for another team). The owner asked to refine it per game, since Rocket League has
three players a side. The test (`rosters.ts`): after every change of a team's line-up, the next
10 series are labelled by how many of the previous line-up's players stayed; for each group,
the forecast's bias (wins − forecast chance) with the smoother's players' parts and without
them (team part only), 2022-01 to 2026-11.

| Game          | Players kept of the last line-up | Series (next 10 after the change) | Bias with players' parts (pts) [95% CI] | Bias, team part only (pts) [95% CI] | Log-loss with / without players | Cost of leaving players out |
| ------------- | -------------------------------- | --------------------------------: | --------------------------------------- | ----------------------------------- | ------------------------------- | --------------------------: |
| CS2           | no change in the last 10 series  |                             93720 | −0.0 [−0.3, +0.3]                       | +0.2 [−0.1, +0.5]                   | 0.618 / 0.625                   |                      +0.007 |
| CS2           | 4 of 5                           |                             21416 | +1.0 [+0.4, +1.6]                       | +0.4 [−0.3, +1.0]                   | 0.616 / 0.621                   |                      +0.005 |
| CS2           | 3 of 5                           |                              8185 | +0.6 [−0.4, +1.6]                       | −0.2 [−1.2, +0.8]                   | 0.616 / 0.625                   |                      +0.009 |
| CS2           | 2 or fewer of 5                  |                              8444 | −0.2 [−1.2, +0.8]                       | −1.0 [−2.0, +0.0]                   | 0.621 / 0.638                   |                      +0.017 |
| League        | no change in the last 10 series  |                             29694 | −0.3 [−0.8, +0.2]                       | −0.4 [−0.9, +0.2]                   | 0.595 / 0.605                   |                      +0.011 |
| League        | 4 of 5                           |                              2834 | +0.9 [−0.7, +2.5]                       | +0.5 [−1.2, +2.1]                   | 0.581 / 0.591                   |                      +0.010 |
| League        | 3 of 5                           |                              2720 | +0.2 [−1.5, +1.9]                       | −0.0 [−1.8, +1.7]                   | 0.586 / 0.606                   |                      +0.020 |
| League        | 2 or fewer of 5                  |                              9779 | −0.5 [−1.4, +0.4]                       | −0.7 [−1.7, +0.2]                   | 0.593 / 0.621                   |                      +0.028 |
| Dota 2        | no change in the last 10 series  |                             21859 | −0.2 [−0.8, +0.4]                       | +0.2 [−0.5, +0.8]                   | 0.597 / 0.611                   |                      +0.014 |
| Dota 2        | 4 of 5                           |                              5485 | +0.3 [−0.9, +1.5]                       | −0.7 [−1.9, +0.5]                   | 0.598 / 0.613                   |                      +0.015 |
| Dota 2        | 3 of 5                           |                              2511 | +0.1 [−1.7, +1.8]                       | −0.4 [−2.1, +1.4]                   | 0.581 / 0.599                   |                      +0.017 |
| Dota 2        | 2 or fewer of 5                  |                              3435 | +0.8 [−0.7, +2.3]                       | +0.1 [−1.5, +1.6]                   | 0.595 / 0.635                   |                      +0.039 |
| Valorant      | no change in the last 10 series  |                             18231 | −1.1 [−1.8, −0.5]                       | −1.4 [−2.0, −0.7]                   | 0.615 / 0.619                   |                      +0.003 |
| Valorant      | 4 of 5                           |                              4259 | +2.6 [+1.2, +4.0]                       | +2.6 [+1.2, +4.0]                   | 0.612 / 0.615                   |                      +0.003 |
| Valorant      | 3 of 5                           |                              2835 | +1.8 [+0.0, +3.5]                       | +1.8 [+0.0, +3.5]                   | 0.633 / 0.637                   |                      +0.004 |
| Valorant      | 2 or fewer of 5                  |                              5111 | +0.2 [−1.1, +1.5]                       | +0.3 [−1.0, +1.6]                   | 0.621 / 0.631                   |                      +0.010 |
| Siege         | no change in the last 10 series  |                              6327 | −0.2 [−1.3, +1.0]                       | −0.2 [−1.3, +1.0]                   | 0.622 / 0.623                   |                      +0.001 |
| Siege         | 4 of 5                           |                              1227 | +1.0 [−1.5, +3.5]                       | +0.7 [−1.8, +3.2]                   | 0.583 / 0.582                   |                      −0.001 |
| Siege         | 3 of 5                           |                               804 | +0.9 [−2.2, +4.1]                       | +0.9 [−2.3, +4.1]                   | 0.606 / 0.607                   |                      +0.001 |
| Siege         | 2 or fewer of 5                  |                              1003 | −0.0 [−2.9, +2.8]                       | +0.0 [−2.9, +2.9]                   | 0.620 / 0.633                   |                      +0.013 |
| Rocket League | no change in the last 10 series  |                              4932 | −0.9 [−2.2, +0.3]                       | −1.0 [−2.3, +0.2]                   | 0.585 / 0.592                   |                      +0.007 |
| Rocket League | 2 of 3                           |                               920 | +3.0 [+0.2, +5.8]                       | +2.9 [+0.1, +5.7]                   | 0.564 / 0.566                   |                      +0.002 |
| Rocket League | 1 of 3                           |                               270 | +3.3 [−1.7, +8.3]                       | +3.8 [−1.3, +8.9]                   | 0.528 / 0.540                   |                      +0.013 |
| Rocket League | 0 of 3                           |                               323 | +2.7 [−2.0, +7.5]                       | +5.1 [+0.0, +10.2]                  | 0.560 / 0.630                   |                      +0.070 |

- **The forecast follows roster changes without help.** With players' parts the bias stays
  within about ±1 point for every group in CS2, League, Dota 2 and Siege, including rosters
  rebuilt from two players or fewer. Valorant (4 of 5: +2.6) and Rocket League (2 of 3: +3.0)
  show that a team that replaces one player does a little _better_ than forecast: the new player
  was chosen to improve it. No jump or decay at a change is needed (as round 1 found, §5.3).
- **Players' parts matter most when most of a roster changed**: leaving them out costs 0.017
  (CS2), 0.028 (League), 0.039 (Dota 2) and 0.070 log-loss (Rocket League, 0 of 3 kept) on
  those series, against 0.001–0.014 for unchanged rosters. That is the parts doing their job.
- So the roster rule is about **identity in the table, not about the forecast**: when a team's
  core has left, its rating describes players who no longer play for it.

**Rule (refines §5.5's second rule):** a team's core = a majority of its last line-up: **3 of 5**
(CS2, League, Dota 2, Valorant, Siege) and **2 of 3** (Rocket League). When the core has since
played for another team and the team itself has not played since, it leaves the table at once,
shown as "roster left (to X)". When it plays again with a new line-up, it is placed as usual:
the model already reads the new players. A team that keeps a minority of its line-up gets a
"rebuilt roster" mark for its next 10 series, the span measured here.

### 5.8 Build (phase 2, 2026-12-04)

Built in `packages/domain/src/predict/table.ts` (`tableOf`, `rosterMarksOf`, `successorsOf`),
stored on each rating row (`listed`, `idle`, `left`, `rebuilt`, `into`) and shown on the
Rankings and on team pages. Two choices the rules above left open:

- **Successor ids.** Line-ups exist only from 2021-09, and SKT → T1 (2019), DAMWON → DWG KIA
  (2021) and DWG KIA → Dplus KIA (3 of 5 kept) each changed line-up over the off-season, so
  League's joins come from Leaguepedia's `TeamRenames` (verbs "rename" and "rebrand" only, not
  "acquire"; exactly one id under the old name that stopped within 120 days before the rename,
  exactly one id under the new name that began after it; read monthly, `leaguepedia.renames`).
  Elsewhere a new id is joined where its first line-up keeps **4 of 5** of the old id's last
  (Rocket League: all 3), within 120 days, with no carried player at a third team in between and
  one candidate each way. 3 of 5 is too loose: it joins a core that moved to another
  organisation, which the roster rule already shows as "roster left (to X)". Joins on the data
  copy: CS2 347, League 88, Dota 2 84, Valorant 80, Rocket League 30, Siege 29 (CS2's include
  DBL PONEY → HEET). An old id keeps a row pointing to its successor ("Now X") for a year.
- **Chess (§8.7).** Lichess gives no activity per time control, so the monthly FIDE refresh
  reads each player's games from Kiming's record (the broadcasts, then Lumbra's Gigabase where the
  broadcasts leave a gap) and lists a player only with a game in that time control within the
  year back from the record's last month. A player whose record cannot be read stays listed.

The audit of §5.4 re-run (`scripts/research/ratings/v2/table.ts audit`; strengths at every
month's end since 2020 with half a year after it; "before": deviation < 75 and a series within
180 days, on the source's ids; "after": the rules of phase 2 on the joined ids):

| Game          | Rules  | Top-10 places | …idle 90+ days | …idle past the game's window | …never played again | …most of last line-up elsewhere | #1 idle past the window |
| ------------- | ------ | ------------: | -------------: | ---------------------------: | ------------------: | ------------------------------: | ----------------------: |
| CS2           | before |           850 |      12 (1.4%) |                    12 (1.4%) |           14 (1.6%) |                       14 (1.6%) |                       2 |
| CS2           | after  |           850 |              0 |                            0 |            3 (0.4%) |                               0 |                       0 |
| League        | before |           630 |      10 (1.6%) |                     3 (0.5%) |           16 (2.5%) |                       16 (2.5%) |                       0 |
| League        | after  |           630 |       2 (0.3%) |                            0 |                   0 |                               0 |                       0 |
| Dota 2        | before |           850 |      23 (2.7%) |                    23 (2.7%) |           33 (3.9%) |                       23 (2.7%) |                       0 |
| Dota 2        | after  |           850 |              0 |                            0 |           18 (2.1%) |                               0 |                       0 |
| Valorant      | before |           350 |       2 (0.6%) |                            0 |            3 (0.9%) |                               0 |                       0 |
| Valorant      | after  |           350 |       2 (0.6%) |                            0 |            4 (1.1%) |                               0 |                       0 |
| Siege         | before |           110 |              0 |                            0 |            1 (0.9%) |                        1 (0.9%) |                       0 |
| Siege         | after  |           110 |              0 |                            0 |                   0 |                               0 |                       0 |
| Rocket League | before |           790 |     88 (11.1%) |                   88 (11.1%) |          81 (10.3%) |                       71 (9.0%) |                       0 |
| Rocket League | after  |           730 |              0 |                            0 |           50 (6.8%) |                        5 (0.7%) |                       0 |

No numbered place is idle past its game's window any more, and no #1 (the "idle 90+" left in
League and Valorant are within their 120 days). What stays is what cannot be known at the time:
a team that played within its window and then disbanded ("never played again": ex-Winstrike,
Elephant, Undying, RNG in Dota 2, Rocket League's many three-player rosters). Rocket League's 5
"elsewhere" differ in which line-up counts as the last: the audit takes the last series' line-up
whatever its size, the rule the last full one. Rocket League has fewer month-ends with ten
placed teams (73 of 79), since its stale rosters no longer fill the table.

## 6. Ratings of individual players

### 6.1 Two different things called a "player rating"

1. **Win impact from line-ups**: how much better a side does with the player in it, read
   only from who won. Kiming's shipped model already has it (v1 §4.7: a side is its team's part
   plus the mean of its players' parts). The literature is regularised adjusted plus-minus in
   basketball and hockey: Sill (2010), and Gramacy, Jensen & Taddy (2013), whose regularised
   logistic regression on who was on the ice is exactly Kiming's form; TrueSkill's team of
   players (Herbrich et al. 2006) is the filter version. Its known weakness: players who always
   play together cannot be told apart (collinearity), and the prior then decides.
2. **Performance from per-player statistics**: kills, deaths, damage, gold, objectives per map,
   compared with what the role and the opponent lead one to expect. HLTV's Rating, Oracle's
   Elixir's and gol.gg's League statistics, and Riot's planned "in-game stats" (Riot 2024) are
   of this kind. TrueSkill 2 (Minka, Cleven & Zaykov 2018) combines both: results plus
   individual statistics (kills, deaths) as extra evidence on skill, which in Halo 5 raised
   prediction accuracy over results alone.

How a team's skill should be built from its players is itself tested in the literature:
Dehpanah et al. (2021) compared the sum, the maximum and the minimum of player skills for Elo,
Glicko and TrueSkill on large online-game datasets and found the maximum predicted best there.
That was matchmade play between strangers; for fixed professional rosters the mean (Kiming's
choice) has no such test yet.

### 6.2 What win impact can say on Kiming's data (`players.ts`)

The shipped fit of 2026-12-01 (730 days), per game:

| Game          | Players with maps | …played for 2+ teams | Deviation < 100: 1 team / 2+ teams | Median deviation: 1 team / 2+ teams | SD of parts (dev < 100) | Year-to-year r (both years dev < 100) [n] |
| ------------- | ----------------: | -------------------: | ---------------------------------- | ----------------------------------- | ----------------------: | ----------------------------------------- |
| CS2           |              6124 |                 3067 | 140 / 852                          | 316 / 161                           |                     101 | 0.31 [641]                                |
| League        |              3260 |                 1543 | 9 / 38                             | 313 / 195                           |                      80 | 0.27 [26]                                 |
| Dota 2        |              2397 |                 1124 | 8 / 232                            | 339 / 210                           |                     119 | 0.28 [191]                                |
| Valorant      |              3347 |                 1488 | 1 / 1                              | 315 / 209                           |                      12 | NaN [0]                                   |
| Siege         |               862 |                  392 | 0 / 0                              | 295 / 187                           |                       0 | NaN [0]                                   |
| Rocket League |               463 |                  237 | 4 / 33                             | 331 / 218                           |                      49 | 0.30 [35]                                 |

Read across the table:

- **Most parts are unsure.** A part is identified only by a player's moves (v1 §4.7). A player
  who played for one team has a median deviation of about 300 points, the prior's spread: the
  data says nearly nothing about them. Players who played for two or more teams fare better
  (median 160–220), and only in CS2 and Dota 2 do hundreds of them reach a deviation under 100.
- **They barely hold from year to year**: among players sure in both fits (2025-12 and
  2026-12), the correlation is about 0.3. Some of that is real change (form, role, team), much
  is noise.
- **They help forecasts** (v1 §6.1, and §4.4 here: without them CS2, League, Dota 2 and Rocket League forecast clearly worse, by 0.007 to 0.024 log-loss on the test window, while Valorant and Siege do not change), because they
  carry a roster's strength to its new team. That is their job.
- **Verdict**: do not show them as a ranking of players. Use them inside the team rating, and
  show on a player's page at most "impact on results" with its deviation, where it is under
  100 (v1 §9.4 already says so).

### 6.3 Free per-player data, game by game

From docs/DATA-SOURCES.md (licences and terms as recorded there) and this study:

| Game             | Free per-player source                                                                                             | Coverage                        | Terms (as recorded)                                                 | A performance rating is…                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| League           | Leaguepedia Cargo `ScoreboardPlayers` (champion, K/D/A, gold, CS, damage, role)                                    | every pro game, years back      | CC BY-SA 3.0, name the source                                       | **achievable now**: Kiming already reads it for recent games; years back by the careers job                   |
| League, Valorant | GRID Open Access (Riot's official data)                                                                            | official leagues, 2026-11 on    | shown in-product only, never handed on, non-commercial, credit line | achievable for current games; not for bulk derived tables shown off-site                                      |
| Dota 2           | OpenDota `/matches` (hero, K/D/A, net worth, last hits, damage)                                                    | every pro map Valve records     | MIT code; no data terms found; 3,000 calls a day                    | **achievable**: ~4,000 tier S–B maps a year fit in the daily allowance; history in a few weeks of spare calls |
| Rocket League    | ballchasing.com replays (goals, assists, saves, shots, boost)                                                      | where fans uploaded the replays | read through the API, don't copy the archive                        | partial: top tier only, gaps                                                                                  |
| CS2              | none free: HLTV forbids scraping; PandaScore's player stats are paid; FACEIT's API covers its own tier-2/3 leagues | –                               | –                                                                   | **not achievable** for tier 1 without a paid or licensed source                                               |
| Valorant         | GRID (above); vlr.gg has no API                                                                                    | –                               | –                                                                   | GRID only, once switched on                                                                                   |
| Siege            | none found                                                                                                         | –                               | –                                                                   | not achievable                                                                                                |

Oracle's Elixir (League CSVs) and gol.gg have no API and no terms Kiming found; Leaguepedia
holds the same games under a clear licence.

### 6.4 Recommendation

- **Now**: keep players' parts inside the team model (they are what makes a roster's strength
  follow it, §5). Do not rank players by them.
- **League first, then Dota 2**: a performance rating per player per map from Leaguepedia /
  OpenDota lines, standardised against role and opponent (a z-score of each statistic within
  role, opponents' strength from the team model), smoothed over time like the team strengths.
  Validate it the only honest way: does adding the five players' recent performance to the team
  model improve the forecast of the next series (TrueSkill 2's test)? If not, it is a
  description, shown as such.
- **CS2**: no player rating until a licensed source exists (HLTV, PandaScore Historical, or
  demos). Say so on the page.

### 6.5 Every per-player data source, free and paid (round 2)

Round 1 listed the free sources (§6.3). The owner asked for all of them, paid included, with
price, licence, coverage and history. From docs/DATA-SOURCES.md (terms as read there, dates
given) and this round's checks; prices are the published ones, "on request" where none is
published:

| Source                                                 | Games                                       | Per-player content                                                                   | History                                         | Price                                                                     | Licence / terms                                                                            | Status for Kiming                                                                     |
| ------------------------------------------------------ | ------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Leaguepedia (Cargo API)                                | League                                      | every pro game: role, champion, K/D/A, gold, CS, damage                              | years back, the major leagues                   | free                                                                      | CC BY-SA 3.0, name the source                                                              | in use (recent years); back years readable                                            |
| GRID, Riot Open Access                                 | League, Valorant                            | Riot's official series record; per-player state during and after a series            | from the programme's start (2026-11 for Kiming) | free                                                                      | shown in-product only, never handed on, non-commercial, credit line (GRID terms, Nov 2026) | League in use; Valorant built, switched off                                           |
| OpenDota API                                           | Dota 2                                      | every pro map: hero, K/D/A, net worth, last hits, damage, lane                       | Valve's records, years back                     | free: 60 a minute, 3,000 a day without a key; a paid key raises the limit | MIT code; no data terms found                                                              | in use (tiers S–B)                                                                    |
| Valve Steam Web API (`GetMatchDetails`)                | Dota 2                                      | the same match records OpenDota parses                                               | years back                                      | free with a Steam key                                                     | Steam Web API terms                                                                        | not needed while OpenDota answers                                                     |
| STRATZ API                                             | Dota 2                                      | parsed matches, positions, player statistics                                         | years back                                      | free with a token; no published limits found                              | STRATZ terms                                                                               | not used; an alternative to OpenDota                                                  |
| ballchasing.com API                                    | Rocket League                               | goals, assists, saves, shots, boost, demolitions per player                          | where fans uploaded replays                     | free (2 a second, 1,000 replays an hour)                                  | API use allowed; read through the API, don't copy the archive                              | in use (tiers S–B)                                                                    |
| FACEIT Data API                                        | CS2                                         | map scores and player statistics of FACEIT-run leagues (ESL Challenger League, ESEA) | FACEIT's leagues only                           | free key                                                                  | terms must be read in a browser before use                                                 | not used; tier 2–3 only                                                               |
| PandaScore Historical                                  | all six                                     | map names and scores, player lines per map                                           | PandaScore's coverage                           | from 400 € per game per month (Live: from 1,000 €)                        | clean terms, data deleted when the plan ends                                               | declined by the owner (2026-11-16)                                                    |
| BALLDONTLIE                                            | CS2                                         | maps, rounds, economy, player lines per map                                          | not stated                                      | 39.99 US$ a month                                                         | any use allowed; no third-party clearance; origin of data unstated                         | declined by the owner (2026-11-16)                                                    |
| GRID (commercial)                                      | CS2, Dota 2 (ESL's data since 2025), others | official per-player data                                                             | official                                        | "custom-priced", not published                                            | commercial licence                                                                         | the former free programme for CS2 and Dota 2 shows commercial plans only (2026-11-16) |
| Abios                                                  | all six                                     | player statistics                                                                    | not stated                                      | not published                                                             | commercial                                                                                 | not contacted                                                                         |
| Bayes Esports                                          | –                                           | –                                                                                    | –                                               | –                                                                         | –                                                                                          | insolvent in 2025; GRID took over its assets (September 2025)                         |
| R6 Esports Data Portal (Ubisoft with GRID, 2024-03-18) | Siege                                       | official match data                                                                  | from 2024                                       | for professional teams                                                    | team access only                                                                           | not open to Kiming                                                                    |
| Liquipedia (LiquipediaDB)                              | all                                         | rosters, some match statistics                                                       | years back                                      | Enterprise plan, price not published                                      | CC BY-SA 3.0; free API refused to Kiming                                                   | refused (2026-11)                                                                     |
| HLTV                                                   | CS2                                         | the reference CS statistics, demos                                                   | 2012 on                                         | no API                                                                    | reading by program forbidden                                                               | not usable                                                                            |
| vlr.gg, siege.gg                                       | Valorant, Siege                             | match pages with player lines                                                        | years back                                      | no API                                                                    | no permission                                                                              | not usable                                                                            |
| Octane.gg                                              | Rocket League                               | was the open statistics source                                                       | –                                               | –                                                                         | –                                                                                          | dead (domain for sale)                                                                |

What this means per game:

| Game          | Best affordable per-player source         | History it gives              | Gap                                                                              |
| ------------- | ----------------------------------------- | ----------------------------- | -------------------------------------------------------------------------------- |
| League        | Leaguepedia (free)                        | the major leagues, years back | minor leagues thinner                                                            |
| Dota 2        | OpenDota (free)                           | every pro map Valve records   | positions are guessed                                                            |
| Rocket League | ballchasing (free)                        | uploaded replays only         | lower tiers, older years                                                         |
| Valorant      | GRID Open Access (free, restricted use)   | from 2026-11 only             | back years: none free                                                            |
| CS2           | none free for tier 1; FACEIT for tier 2–3 | –                             | tier 1 needs PandaScore (400 €/month) or BALLDONTLIE (40 $/month), both declined |
| Siege         | none                                      | –                             | the official portal is for teams only                                            |

### 6.6 Is a proper player rating achievable, per game? (round 2)

The method question is answered at length by a sibling study, docs/research/PLAYER-RATINGS.md
on the branch `t3/player-ratings-research` (literature, criteria for a "proper" rating,
reliability and forecast tests on League and Dota 2 lines). The literature it rests on in
brief: plus-minus and its regularised forms divide team results among the players on the field
(Sill 2010; Gramacy, Jensen & Taddy 2013; Hvattum 2019's review; Kharrat, McHale & Peña 2020
for football); bottom-up ratings value what each player did (Maymin 2021 for League, with kill
and death values from win probability; Xenopoulos, Doraiswamy & Silva 2020 for CS:GO action
values from round win probability; Hodge et al. 2021 for Dota 2 win prediction from in-game
state); hybrids use one as evidence for the other (TrueSkill 2, Minka et al. 2018).

Combined with §6.2 and §6.5, per game:

| Game          | Achievable?         | With which data and method                                                                                                                 |
| ------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| League        | **yes**             | Leaguepedia lines; a role-standardised performance score with a win-impact prior, validated by forecasting the next series (sibling study) |
| Dota 2        | **yes**             | OpenDota lines; the same, with positions from OpenDota's lane data                                                                         |
| Rocket League | partly              | ballchasing lines for tier S–B where replays exist; three players a side make win impact better identified than in 5-player games (§5.7)   |
| Valorant      | not yet             | GRID's lines exist only from 2026-11; in a year or two, as League                                                                          |
| CS2           | **no**, unless paid | tier-1 lines exist only in paid or forbidden sources; win impact alone is too unsure to rank (§6.2)                                        |
| Siege         | **no**              | no per-player source                                                                                                                       |

The round 1 recommendation (§6.4) stands; round 2 adds the paid options and their prices, and
points the method to the sibling study.

## 7. "Power" views on top of the predictive core

The shipped strength already is the power rating in the sports sense (v1 §9.5: Massey,
Sagarin, FiveThirtyEight): a number whose differences give chances. The question is which
other views have a statistical basis.

### 7.1 Form, momentum and streaks: tested

Literature: the "hot hand" was famously found absent in basketball shooting (Gilovich,
Vallone & Tversky 1985), then partly restored once a selection bias in the original measure
was corrected (Miller & Sanjurjo 2018). The lesson for Kiming: a streak must be judged against
what the model already expected, never on its own. In rating terms, recent results predicting
beyond the rating means the rating lags (v1 §9.2).

Test (`power.ts`): each of three features added to a model's log-odds in a logistic regression,
2022-01 to 2026-11, β > 0 meaning it carries information the model lacks:

Against the old Glicko-2 (M0):

| Game          |     n | Form β [95% CI]         | Momentum β [95% CI]     | Streak β [95% CI]       |
| ------------- | ----: | ----------------------- | ----------------------- | ----------------------- |
| CS2           | 69393 | +0.031 [+0.020, +0.043] | +0.015 [−0.006, +0.032] | +0.001 [−0.005, +0.007] |
| League        | 25450 | +0.142 [+0.119, +0.163] | +0.097 [+0.077, +0.122] | +0.058 [+0.049, +0.068] |
| Dota 2        | 19424 | +0.074 [+0.050, +0.097] | +0.090 [+0.060, +0.118] | +0.027 [+0.017, +0.037] |
| Valorant      | 16740 | +0.092 [+0.071, +0.113] | +0.063 [+0.025, +0.096] | +0.041 [+0.030, +0.054] |
| Siege         |  5901 | +0.052 [+0.012, +0.090] | +0.095 [+0.055, +0.149] | +0.030 [+0.008, +0.051] |
| Rocket League |  3812 | +0.009 [−0.056, +0.070] | −0.047 [−0.192, +0.076] | −0.017 [−0.056, +0.015] |

Against the shipped model:

| Game          |     n | Form β [95% CI]         | Momentum β [95% CI]     | Streak β [95% CI]       |
| ------------- | ----: | ----------------------- | ----------------------- | ----------------------- |
| CS2           | 69393 | −0.039 [−0.051, −0.024] | +0.006 [−0.016, +0.024] | −0.018 [−0.024, −0.012] |
| League        | 25450 | −0.000 [−0.028, +0.022] | +0.008 [−0.013, +0.029] | +0.001 [−0.009, +0.012] |
| Dota 2        | 19424 | −0.031 [−0.059, −0.009] | +0.027 [−0.004, +0.057] | −0.009 [−0.020, +0.001] |
| Valorant      | 16740 | −0.030 [−0.056, +0.001] | +0.004 [−0.034, +0.042] | −0.007 [−0.020, +0.009] |
| Siege         |  5901 | −0.039 [−0.081, +0.002] | +0.059 [+0.016, +0.111] | +0.006 [−0.011, +0.028] |
| Rocket League |  3812 | −0.092 [−0.142, −0.038] | −0.084 [−0.221, +0.034] | −0.051 [−0.089, −0.021] |

- **Against the old Glicko-2 (M0)**, form and streaks predict in five of six games: M0 lags.
- **Against the shipped model**, form's β is zero or negative everywhere: the strength already
  reacts fully (if anything slightly too much). Streaks add nothing. Momentum within an event
  is positive only in Siege (and unsure). **Form is a description of what happened, never a
  reason to expect more** (v1's conclusion, now on six games and five years).

### 7.2 What "on fire" can honestly show

A sound "form" view is **results against expectation** over a window: wins minus the sum of
the chances given before each series, with the noise luck alone gives, √Σp(1−p) (v1 §9.3,
`season.ts`). "On fire" = more than two of those above expectation over the last 10 series or
30 days. It is descriptive and should say so: "won 9 of 10, expected 6.1 (± 1.4)". It is the
honest answer to "who is overperforming", and it does not move the rating twice.

### 7.3 Peak and best of all time

- **Peak** must be read from the smoothed history ("as known now", §9.1), not the filter's,
  which overshoots after a lucky run. Even smoothed, the maximum of a noisy path is biased
  upwards (it picks the luckiest month), and more so for teams with fewer maps. Two sound
  definitions: (a) the peak of the rating minus one deviation (a conservative peak, as
  TrueSkill's leaderboards use μ − 3σ, Herbrich et al. 2006); (b) the best average over a fixed
  span, as Chessmetrics does with its "best 1-year / 5-year peak" (Sonas 2005). Use (b) with one
  year for teams: it rewards a sustained level, which is what "best team ever" means.
- **Across eras inside one game**: the scale is anchored only by the teams that span both
  eras. With tier middles fitted per period (v1 §11.5), a 1900 in 2018 and a 1900 in 2026 mean
  "this far above that year's typical tier-C team", not the same absolute play. Games change
  (CS:GO to CS2, League's patches), so absolute comparison is undefined; the honest claim is
  "dominance over its own era" (gap to the era's #2, or to the era's top 10). That is also
  Chessmetrics's and Edo's position for chess (§8.4).
- **Across games**: no "best team ever, all games" table. §3 explains why.

### 7.4 Recommendation

Ship four views, all derived from the predictive strength: the strength itself (with ±);
**results against expectation** for a season and for the last 10 series (labelled as what
happened); **peak** as the best one-year average of the smoothed history, with the date; and,
per game, **dominance in its era** (gap to that year's #2 and #10). No momentum or streak
badges beyond "won 7 in a row" as a plain fact.

### 7.5 All-time and era dominance in every game (round 2)

**Literature.** Comparing eras from results alone needs (a) a smoother, so each year's ratings use
the results before _and_ after it, and (b) a measure that does not depend on the scale's drift.
Chessmetrics (Sonas 2005) and Edo (Edwards) smooth chess history and report peaks as averages
over 1, 5 or 10 years; TrueSkill Through Time (Dangauthier et al. 2007; Landfried & Mocskos 2025) and Whole-History Rating (Coulom 2008) do it with random-walk skills; Baker & McHale
(2014, 2017) rate tennis's greatest players with a dynamic paired-comparison model and an
empirical-Bayes variant; Berry, Reese & Larkey (1999) bridge eras in baseball, hockey and golf
through the players who span them. All of them warn that absolute levels across decades rest on
those overlaps; §3.5 shows Kiming's top-10 level drifts by 80–340 points. So the honest
all-time measure is **dominance over one's own era**.

**Method** (`eras.ts`). At every month's end, a two-sided fit (the shipped strengths with
players, half-life 180 days, results up to 730 days before and after the month, each weighted by
its distance). Each team is read with its line-up of that month (§9.4). Placed: deviation under
75 and a series in the previous 90 days. A team's **dominance** in a month = its mean chance to
win a map against the other nine of that month's top 10: a probability, so comparable across
months and games. Its **peak** = the best 12-month mean of its dominance (in the top 10 in at
least 9 of the 12 months; a month outside counts as 0.5), Chessmetrics's 1-year peak in
chances. Also the longest unbroken run at #1 and the largest lead over #2. A region-adjusted
variant (`ERA_RA=0.25`, §4.8's region parts) was run for every game.

The five most dominant 12-month spans per game (mean chance per map against the rest of the top
10):

|                          # | CS2                                                     | League                                                   | Dota 2                                                         | Valorant                                         | Siege                                  | Rocket League                                            |
| -------------------------: | ------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------- | -------------------------------------------------------- |
|                          1 | Astralis 2018-03 – 2019-02, 70.5%                       | Gen.G 2024, 70.8%                                        | Team Secret 2019-12 – 2020-11, 65.1%                           | Fnatic 2022-12 – 2023-11, 65.9%                  | W7M 2023-03 – 2024-02, 67.3%           | Karmine Corp 2024-10 – 2025-09, 70.3%                    |
|                          2 | Vitality 2025, 69.2%                                    | SK telecom T1 2015-05 – 2016-04, 69.6%                   | Team Falcons 2023-11 – 2024-10, 63.4%                          | LOUD 2022-02 – 2022-11, 61.4%                    | BDS 2024-03 – 2025-02, 65.9%           | Team Falcons 2024-03 – 2025-02, 60.5%                    |
|                          3 | Spirit 2024, 63.0%                                      | T1 2022, 63.6%                                           | LGD 2021-02 – 2022-01, 61.2%                                   | Gambit 2021-07 – 2022-03, 54.7%                  | FaZe 2023-11 – 2024-10, 61.7%          | NRG 2020-04 – 2021-03, 59.0%                             |
|                          4 | Gambit 2020-10 – 2021-09, 62.2%                         | Hanwha Life 2025, 61.9%                                  | PARIVISION 2024-10 – 2025-09, 60.0%                            | OpTic 2022-02 – 2022-11, 54.5%                   | Team Liquid 2021-03 – 2022-02, 59.1%   | Vitality 2023-03 – 2024-02, 57.2%                        |
|                          5 | Natus Vincere 2021-06 – 2022-05, 61.7%                  | ROX Tigers 2015-10 – 2016-09, 61.7%                      | Team Liquid 2017-05 – 2018-04, 59.4%                           | Shopify Rebellion Black 2024, 54.0%              | FURIA 2024-12 – 2025-11, 58.7%         | Gentle Mates 2025-11 – 2026-10, 56.8%                    |
| Longest run at #1 (months) | Astralis 48, Vitality 21, Gambit 9                      | SK telecom T1 26, Gen.G 23, DWG KIA 12                   | Team Liquid 19, Team Secret 16, LGD 14                         | Fnatic 15, LOUD 10, Gambit 6                     | W7M 24, BDS 14, FaZe 14                | NRG 20, Karmine Corp 14, Vitality 4                      |
|       Largest lead over #2 | 125 points, 67% per map (Astralis over Liquid, 2018-09) | 116 points, 66% (SK telecom T1 over KT Rolster, 2015-06) | 100 points, 64% (Team Falcons over Gaimin Gladiators, 2023-11) | 137 points, 69% (Fnatic over Paper Rex, 2023-01) | 75 points, 61% (W7M over BDS, 2023-08) | 97 points, 64% (Team Falcons over Gentle Mates, 2026-09) |

- **Face validity.** The lists name the teams the scenes call the great sides of their games
  (Astralis's 2018, SK telecom T1's 2015, Fnatic's 2023, Gen.G's 2024): a check of face
  validity, not proof.
- **A bug found on the way** (§9.4): the first run read every team with its _latest_ line-up and
  produced 2018 tables without Astralis, Liquid or Natus Vincere. Fixed by reading each month's
  line-up. Any "as known now" history in the product must do the same.
- **Regions.** With region parts, the lists barely change (in Siege BDS and W7M swap; League's
  largest lead becomes EDward Gaming's 152 points in 2014-12, from the thinly covered first
  season). Kiming's coverage before 2020 is mostly international and top-tier, so region
  isolation shows little in these tables. Use the region-adjusted fit if §4.8's region parts
  are adopted, else the plain one.
- **Not comparable across games**: a 70% era in CS2 and a 70% era in Rocket League are equally
  dominant over their fields, which says nothing about which team was "better" (§3).
- **Caveats.** Early years are thin (CS:GO before 2019 has 400–1,200 series a year; League's
  2014 season and Valorant's 2021 are partial), so the first year of each game should carry a
  "few results" mark. Dominance against the top 10 depends on how deep the coverage is: a
  thinly covered year has a top 10 of only the very best, which lowers everyone's dominance.

**Recommendation**: show per game an **"Eras" page**: the best 12-month spans by dominance, the
longest runs at #1, the largest leads, each with its dates, computed monthly from the two-sided
fit and versioned with the model. No cross-game "greatest ever", and no absolute peak ratings
compared across years (§3.5). Since 2026-12-22 the page shows only who was #1 in each year and the
longest runs at #1 (`docs/REQUIREMENTS.md` R6): dominance and leads were measures a fan had to be
taught.

**Build (phase 3, 2026-12).** The app's code reproduces these tables: `nowMonths` and `erasOf`
(`packages/domain/src/predict/history.ts`) on the shipped model with region parts (0.5), run by
`history ratings-build` over the same copy of the data, against the study's region-adjusted run
(`eras-<game>-ra.json`):

| Game          | Spans: same team and months | Largest gap | Runs at #1            | Largest lead           |
| ------------- | --------------------------: | ----------: | --------------------- | ---------------------- |
| CS2           |                    10 of 10 |      0.1 pt | the same              | 129 points (study 128) |
| League        |                     8 of 10 |      0.6 pt | the same              | see below              |
| Dota 2        |                     8 of 10 |      0.2 pt | LGD 15 (study 14)     | 93 points (study 95)   |
| Valorant      |                     3 of 10 |      2.0 pt | Fnatic 13 (study 14)  | 136 points (study 137) |
| Siege         |                    10 of 10 |      0.6 pt | Liquid 12 (study 10)  | 71 points (study 73)   |
| Rocket League |                     9 of 10 |      0.2 pt | Karmine 13 (study 14) | 98 points (study 97)   |

The spans that differ are neighbours swapped by tenths of a point or the same team's span a
month later; Valorant's ten are the same teams within two points, in another order. The one
cause found: the shipped deviation also counts the uncertainty of the region part, so in thin
months a team stays unplaced (deviation 75 or more) where the study placed it. League 2014-12:
EDward Gaming at ±81 in the app, ±73 in the study, so League's largest lead is SK telecom T1's
116 points (2015-06), as in the plain run. The app shows each team once per list and marks the
game's first year of results "Early data".

## 8. Chess

### 8.1 The question, and what the literature says

FIDE keeps three Elo lists (standard, rapid, blitz), each fed only by its own games, published
monthly. The owner doubts three separate lists and asks whether one overall power rating is
better.

- **Elo is beaten as a forecaster, but not by much.** In Kaggle's "Elo versus the Rest of the
  World" (Sonas 2010), Glicko-style and regularised models beat Elo on held-out chess games; the
  winner (Sismanis 2010, "Elo++") was a regularised Elo with time weights, close to what Kiming's
  Bradley–Terry does. Glickman & Jones (1999) and Glickman (1995) set out why: Elo has no
  uncertainty and a fixed K.
- **One rating across time controls exists and was tested.** The Universal Rating System
  (Sonas, Glickman, Miller & Rischard; Grand Chess Tour, 2017) rates every player from classical,
  rapid and blitz games together, rapid and blitz counting less, and publishes a classical-scale
  rating; its authors report it predicted classical, rapid and blitz results better than FIDE's
  lists year after year. It was used for Grand Chess Tour seeding and is not maintained in the
  open today.
- **Draws** need their own model (v1 §8: Davidson 1970), with the draw share rising with level
  and falling with speed.

### 8.2 The test (`chess-v2.ts`)

744,380 Lichess broadcast games between two FIDE-identified players (FIDE ids are in the
broadcasts from 2023 on). Each game's PGN carries both players' FIDE ratings as the organiser
entered them: the list of that time control in 82% of the checkable cases (a player's rapid or
blitz rating differs from the same month's classical one), else the classical one. Every model
gives each game a rating gap and a level; a Davidson model (White's edge, scale, draw share by
level and speed: six numbers) turns them into win / draw / loss and is fitted per model on 2024. Test: 2025-01 to 2026-11, the 430,713 games every model could rate, 3-way log-loss, 95%
intervals from a bootstrap over events.

Test window 2025-01 to 2026-11, 430713 games with both PGN ratings (all models rated both players).

| Model      | Settings (tuned on 2024)                                         | 3-way log-loss | Δ vs header [95% CI]       |                Classical Δ |                    Rapid Δ |                    Blitz Δ |
| ---------- | ---------------------------------------------------------------- | -------------: | -------------------------- | -------------------------: | -------------------------: | -------------------------: |
| header     | {} θ=34.72/342.11/-0.04/0.13/-0.48/-1.03                         |         0.9298 | –                          |          – (305,481 games) |                 – (70,312) |                 – (54,920) |
| standard   | {} θ=34.86/343.40/-0.04/0.13/-0.51/-1.05                         |         0.9299 | +0.0002 [−0.0004, +0.0007] | +0.0001 [+0.0000, +0.0001] | −0.0029 [−0.0053, −0.0004] | +0.0047 [+0.0018, +0.0077] |
| blend      | {"wr":0.5,"wb":0.5} θ=34.41/337.85/-0.04/0.13/-0.50/-1.05        |         0.9273 | −0.0025 [−0.0029, −0.0021] | −0.0002 [−0.0002, −0.0001] | −0.0091 [−0.0104, −0.0077] | −0.0068 [−0.0085, −0.0051] |
| live       | {"k":45} θ=32.80/316.50/-0.04/0.13/-0.48/-1.03                   |         0.9251 | −0.0047 [−0.0051, −0.0043] | −0.0041 [−0.0046, −0.0038] | −0.0053 [−0.0067, −0.0039] | −0.0070 [−0.0084, −0.0054] |
| blend+live | {"wr":0.5,"wb":0.5,"k":45} θ=32.61/313.74/-0.04/0.13/-0.50/-1.05 |         0.9233 | −0.0065 [−0.0071, −0.0059] | −0.0043 [−0.0047, −0.0039] | −0.0125 [−0.0147, −0.0103] | −0.0108 [−0.0131, −0.0084] |
| kiming     | {"k":40,"ko":16} θ=38.57/371.21/-0.01/0.12/-0.54/-1.10           |         0.9401 | +0.0103 [+0.0090, +0.0115] | +0.0161 [+0.0149, +0.0173] | −0.0011 [−0.0045, +0.0026] | −0.0073 [−0.0107, −0.0035] |

- **header**: FIDE's rating of the game's own list, as published (0.930; v1's month of games:
  0.930 too).
- **standard**: the classical list for every game. Worse for blitz, better for rapid.
- **blend**: for rapid and blitz, half the own list and half the classical one. Better for both
  (−0.009 rapid, −0.007 blitz): the three lists together know more than one alone. This is the
  URS's point, confirmed on Kiming's data.
- **live**: the own list plus every result since it was published, round by round (an Elo update
  with a K above FIDE's; FIDE's lists are monthly and lag, most of all for juniors). Better in
  every time control.
- **blend + live**: both, −0.0065 overall, −0.012 in rapid and −0.011 in blitz. The best model
  tested.
- **kiming**: a rating made only from the games Kiming holds (one number per player plus an
  offset per time control). Much worse in classical (+0.016), but _better than FIDE's blitz list_
  in blitz (−0.007): FIDE's blitz ratings are stale for many players, who play few rated blitz
  events.

The gains are small in log-loss terms because chess between rated players is already well
forecast and draws dominate; for comparison, v1's Davidson draw model gained 0.15 over a single
draw rate.

### 8.3 What a Kiming chess rating should be

- **Not a replacement of FIDE.** A rating from Kiming's games alone is clearly worse in classical
  chess, where FIDE's lists rest on far more games than any broadcast archive.
- **Kiming's chess "power" rating = FIDE's three lists combined, made live**: per player and time
  control, (own list + classical list) / 2 for rapid and blitz, plus every result since the list
  was published. It forecasts better than any FIDE list in every time control (§8.2), it moves
  after every round, and it gives a rating in a time control where the player has none (from the
  other lists). Show it as "Kiming live rating (classical / rapid / blitz)", beside FIDE's, never
  as FIDE's.
- **One overall number?** The data says the three time controls share most of a player's
  strength, but not all: the best blend kept half of the own list. One "overall" number per
  player (the URS's choice: the classical-scale rating from all games) is defensible for a
  ranking of the best players across formats, but a forecast for a blitz game should use the
  blitz-specific rating. Recommendation: forecasts per time control; an "overall" view =
  the mean of the three live ratings, labelled as such, if the owner wants one table.
- **Online events FIDE doesn't rate** (Titled Tuesday, Champions Chess Tour): only 4,890 games in
  the broadcast archive look online. They could feed the live rating with their own offset (an
  online-against-OTB term, fitted like the time-control offsets), but Kiming holds too few to
  test it. Not now.
- **Per-round updates**: yes; that is the "live" part, and it is what 2700chess.com shows for the
  top players.

### 8.4 All-time ratings across eras (Lumbra)

Literature:

- **Elo (1978)** rated historical players with his own system, five-year averages.
- **Chessmetrics** (Sonas 2005, [chessmetrics.com](http://www.chessmetrics.com)): a
  performance-rating method run over historical games month by month, with peak 1-, 5- and
  10-year averages.
- **Edo** (Edwards, [edochess.ca](http://www.edochess.ca)): Bradley–Terry per player and year,
  each player's consecutive years linked by hypothetical drawn games so that strength changes
  slowly: a smoother over the 19th century.
- **TrueSkill Through Time** (Dangauthier et al. 2007) rated 3.5 million historical games from
  ChessBase 1850–2006 with Gaussian random-walk skills and found that players' strength across
  eras can be compared only relative to their contemporaries; the Julia/Python/R implementation
  (Landfried & Mocskos 2025) scales to millions of games. **Whole-History Rating** (Coulom 2008)
  is the same idea with a Newton solver.
- **Engine-based ("intrinsic") ratings** compare the quality of moves, not results, and so are
  the only way to compare eras in absolute terms (Regan & Haworth 2011; Alliot 2017, ranking
  world champions by a Stockfish-based model). Results-based ratings are anchored only by the
  people who span two eras.

What Lumbra offers (`lumbra-eras.ts`; players by FIDE id or by the name as written, a proxy):

| Decade | Games with a result | Players | Games with both Elo | Players also in the next decade | Games in the largest connected group |
| ------ | ------------------: | ------: | ------------------: | ------------------------------: | -----------------------------------: |
| 1800s  |                  72 |      81 |                  0% |                              7% |                                  29% |
| 1810s  |                  49 |      37 |                  0% |                             11% |                                  76% |
| 1820s  |                  56 |      46 |                  0% |                             39% |                                  50% |
| 1830s  |                 670 |     205 |                  0% |                             28% |                                  80% |
| 1840s  |                1141 |     352 |                  0% |                             38% |                                  92% |
| 1850s  |                3843 |     957 |                  1% |                             22% |                                  66% |
| 1860s  |                3048 |    1143 |                  1% |                             17% |                                  92% |
| 1870s  |                2528 |    1081 |                  1% |                             21% |                                  87% |
| 1880s  |                5047 |    1423 |                  1% |                             27% |                                  95% |
| 1890s  |                7106 |    2249 |                  2% |                             24% |                                  92% |
| 1900s  |               14209 |    3942 |                  3% |                             21% |                                  94% |
| 1910s  |               10203 |    3546 |                  2% |                             27% |                                  95% |
| 1920s  |               20656 |    6031 |                  4% |                             28% |                                  97% |
| 1930s  |               31764 |    7981 |                  3% |                             26% |                                  97% |
| 1940s  |               31165 |    8223 |                  4% |                             35% |                                  96% |
| 1950s  |               78338 |   15598 |                  3% |                             36% |                                  98% |
| 1960s  |              138688 |   28118 |                  3% |                             37% |                                  98% |
| 1970s  |              234940 |   51660 |                 38% |                             41% |                                  98% |
| 1980s  |              513183 |  102401 |                 43% |                             46% |                                  99% |
| 1990s  |             1881715 |  227812 |                 48% |                             32% |                                  99% |
| 2000s  |             3257707 |  301200 |                 78% |                             29% |                                  99% |
| 2010s  |             4547980 |  303844 |                 91% |                             27% |                                 100% |
| 2020s  |             2614931 |  258651 |                 88% |                               – |                                  99% |

- From the 1880s on, nearly every game lies in one connected group of players, and a quarter
  to a third of each decade's players play in the next: enough links for a smoother to carry
  one scale through time. Before 1850 the games are too few.
- Elo ratings in the games start in the 1970s; earlier decades need a model that rates from
  results alone, which is what Edo and TTT do.
- Feasible at Kiming's scale: 10.7 million games is TTT's published scale; the Bradley–Terry code
  of `strength.ts` with players as "teams" and yearly random-walk links (Edo) would need a
  sparse solver over (player, year) pairs, a few hundred thousand unknowns. Hours on this
  machine, once; not a daily job.
- Lumbra is CC BY-NC (non-commercial); an all-time rating derived from it is under the same
  terms (docs/DATA-SOURCES.md).

**Recommendation**: an "all-time" chess view as an Edo/TTT-style smoother over Lumbra plus
the broadcasts, yearly, showing each great player's **peak relative to their era** (gap to
the year's #2 and #10, §7.3), never "Fischer 1972 vs Carlsen 2014 in absolute points". Build it
after the esports work: it is a one-off computation with its own identity work (Lumbra's names
before FIDE ids, `lumbra-identity.ts`).

### 8.5 FIDE's Elo as a teacher (round 2)

The owner asked what Kiming can learn from FIDE's rules and the literature on each. FIDE Rating
Regulations (2024, in force from 2024-03-01, with the amendments noted), and what each rule is
for, what the evidence says, and what Kiming does with it:

| FIDE rule                                                                                                                                                                                                                                                                                  | What it does                                                                  | Evidence                                                                                                                                                                                                                                                                                                                 | For Kiming                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **K-factor** 40 for a newcomer's first 30 games (and under-18s below 2300), 20 below 2400, 10 from 2400; K × games in a period ≤ 700                                                                                                                                                       | moves new and young players fast, established ones slowly                     | Elo (1978) set K by experience; Glicko (Glickman 1995, 1999) derives it: the step should shrink with the rating's uncertainty, which FIDE's schedule approximates by games played. For forecasting, K is a trade-off between noise and lag (Aldous 2017); tuned K beats a fixed one in football (Hvattum & Arntzen 2010) | Tested on esports maps (`elo2.ts`, below): a FIDE-style schedule beats plain Elo in every game, but stays far behind the smoother, which has a per-team uncertainty built in. **Kiming already does what the K schedule approximates.**                                                                                                                 |
| **400-point rule**: a gap above 400 counts as 400 (since 2025-10-01 only for players below 2650; in rapid and blitz games with a gap of 600+ are not rated when one player is above 2600, since 2024-12-01)                                                                                | protects the strong from losing points in mismatches; limits rating "farming" | Sonas (2024): favourites with a 412+ gap scored at or below 92% in most eras, so the traditional rule fits the data better than none                                                                                                                                                                                     | Tested as a cap on Elo: **no effect** on esports maps (gaps that large are rare and their results as expected). Not needed: a forecast should use the real gap.                                                                                                                                                                                         |
| **Initial rating**: from at least 5 games against rated players, **plus two hypothetical draws against 1800-rated opponents**; at most 2200; floor 1400 (from 2024-03-01)                                                                                                                  | stops newcomers entering too low and draining the pool                        | Sonas (2024): too-low initial ratings were the "deflation engine"; the two draws are a prior pulling a first estimate to the middle                                                                                                                                                                                      | Kiming's smoother starts a newcomer at its tier's middle with a spread: the Bayesian form of the same idea. A tested Elo analogue (newcomer at its tier's average established rating) was worse (+0.007 to +0.029 log-loss), because newcomers to a tier are weaker than its established teams; the fitted tier middles of the smoother get this right. |
| **One-off compression** (2024-03-01): + 0.4 × (2000 − R) below 2000                                                                                                                                                                                                                        | undoes accumulated deflation                                                  | Sonas (2024): at +200 points favourites scored 68%, not 76%; ratings were "too spread out"                                                                                                                                                                                                                               | Kiming refits on all results daily: nothing accumulates. The equivalent check is the calibration slope (§3.2, §11), monthly.                                                                                                                                                                                                                            |
| **Inactivity**: a player without a rated game for one year is listed inactive (not removed, rating unchanged)                                                                                                                                                                              | keeps lists of active players without decaying ratings                        | no decay is the literature's consensus for Elo-type ratings; uncertainty grows instead (Glicko)                                                                                                                                                                                                                          | Kiming already: no decay, uncertainty grows; "inactive" is a table rule (§5.6, §8.7).                                                                                                                                                                                                                                                                   |
| **Time-control categories**: standard (≥ 60 min each for 60 moves, rising to 120/90 min by level; 60' + 30" made standard from November 2026), rapid (> 10 and < 60 min), blitz (≤ 10 min); three separate lists; a rapid/blitz rating starts from the standard one when a player has none | keeps different games apart                                                   | Sonas (2024) shows the three lists behave alike but blitz and rapid are noisier (at +500, 85% standard, 83% rapid, 82% blitz); the URS combines them                                                                                                                                                                     | Kiming's live rating per time control borrows from the others (§8.2–8.3); §8.6 tests one overall number.                                                                                                                                                                                                                                                |
| **Monthly lists**                                                                                                                                                                                                                                                                          | a published, final rating once a month                                        | –                                                                                                                                                                                                                                                                                                                        | Kiming updates per round (§8.3) and keeps FIDE's list beside it.                                                                                                                                                                                                                                                                                        |

**What Kiming takes from FIDE:**

1. **The unit and the meaning of a gap** (400 points = 10:1), already shipped (§3.5).
2. **A prior for newcomers, not a free start**: Kiming's tier middles are it (FIDE's two draws).
3. **Watch the spread**: FIDE learned from Sonas's curves that its ratings had drifted too
   wide; Kiming's monthly calibration slope per game is the same health check, automated.
4. **No decay, an "inactive" label instead**: as FIDE, with per-game windows (§5.6) and
   12 months in chess (§8.7).
5. **Keep the published list beside the forecast**: FIDE's list is final and monthly; Kiming's
   live rating moves per round and is labelled as Kiming's.

What Kiming does _not_ take: the K schedule (a smoother with uncertainty does it better), the
400-point cap (no effect, and a forecast should use the real gap), floors (they bias ratings;
FIDE's own floor history is part of its deflation story), and a one-off compression (nothing to
compress in a model that refits).

### 8.6 One overall chess rating (round 2)

Round 1 left "one overall number" as an optional view (§8.3). This round tests it as a
forecaster. Literature: the Universal Rating System rates every player from classical, rapid and
blitz together, faster games counting less, on one classical-scale number (Sonas, Glickman,
Miller & Rischard 2017); FIDE keeps three lists; Sonas (2024) shows the three behave alike but
faster play is noisier (at a 500-point gap, 85% standard, 83% rapid, 82% blitz).

Test (`chess-r2.ts overall`): each player's three live ratings (round 1's "specific" model: own
list made live, rapid and blitz half classical); the overall rating = a weighted mean
a_s·S + a_r·R + a_b·B over the lists the player has, the weights chosen on 2024 (a_s = 1,
a_r ∈ {0, ½, 1}, a_b ∈ {0, ¼, ½, 1}); every model gets its own Davidson model per time control.
Test: 2025-01 to 2026-11, 464,843 games, 3-way log-loss.

| Rating                                                                          | 3-way log-loss | Δ vs specific | Classical Δ [95% CI]       | Rapid Δ [95% CI]           | Blitz Δ [95% CI]           |
| ------------------------------------------------------------------------------- | -------------: | ------------: | -------------------------- | -------------------------- | -------------------------- |
| FIDE list of the game's time control                                            |         0.9144 |       +0.0066 | +0.0042 [+0.0038, +0.0046] | +0.0133 [+0.0116, +0.0149] | +0.0114 [+0.0097, +0.0131] |
| **specific** per time control (round 1: own list live, rapid/blitz ½ classical) |     **0.9078** |             – | –                          | –                          | –                          |
| overall, weights chosen on 2024 (1 / ½ / ¼)                                     |         0.9104 |       +0.0026 | +0.0031 [+0.0027, +0.0035] | +0.0006 [+0.0001, +0.0010] | +0.0022 [+0.0013, +0.0031] |
| overall, equal weights (1 / 1 / 1)                                              |         0.9157 |       +0.0079 | +0.0112 [+0.0105, +0.0120] | +0.0007 [+0.0000, +0.0013] | −0.0013 [−0.0022, −0.0004] |

(The classical-only number rates only players with a classical rating, 416,908 games, and is
left out of the comparison.)

- **One number forecasts worse than a rating per time control, in every time control**
  (+0.0006 to +0.0031), though still better than FIDE's own lists in rapid and blitz. A
  player's classical, rapid and blitz strengths share most, not all, of their information;
  round 1's blend (half own list, half classical) already takes the shared part.
- **As a ranking**, the overall number (weights 1 / ½ / ¼, i.e. 57% classical, 29% rapid, 14%
  blitz) is the best single compromise on 2024 and mostly reads sensibly: Magnus Carlsen (FIDE 1503014) first at the end of 2024 and 2025, by about 50 points. At the end of 2023 Hikaru
  Nakamura led it, carried by an inflated live blitz rating (next point).
- A warning from the same table: Hikaru Nakamura's _live_ blitz rating stood at 3229 at the end
  of 2023, far above any FIDE blitz rating, because broadcasts include online events FIDE does not
  rate and the live K (45) compounds over hundreds of fast games. The build must feed the live
  rating only with FIDE-rated events (or give online events their own offset, §8.3) and tune K
  per time control.

**Recommendation:** forecasts and the main tables per time control (round 1's live rating). An
**overall** table as a view, labelled "Kiming overall: classical 4/7, rapid 2/7, blitz 1/7",
built from each player's active lists only (§8.7), updated per round with the live ratings. Not
a replacement for any list.

### 8.7 How long is "active" in chess, per time control (round 2)

The owner's example: Hikaru Nakamura plays few classical games now. FIDE marks a player
inactive after one year without a rated game in that list. The test (`chess-r2.ts activity`):
the 100 players with the highest classical rating in the broadcasts, and their game days per
time control.

| Time control | Top-100 classical players with a broadcast game in it: last 6 / 12 / 24 months | Gaps between game days (median / 90th pct / 95th pct, days) | P(plays again within 12 months \| idle 6 months) |
| ------------ | ------------------------------------------------------------------------------ | ----------------------------------------------------------- | ------------------------------------------------ |
| classical    | 83 / 90 / 93                                                                   | 1 / 21 / 51                                                 | 84% (63)                                         |
| rapid        | 71 / 87 / 92                                                                   | 1 / 126 / 186                                               | 88% (119)                                        |
| blitz        | 73 / 88 / 91                                                                   | 9 / 162 / 219                                               | 84% (129)                                        |

Hikaru Nakamura (FIDE 2016192), broadcast game days per year (classical / rapid / blitz): 2023
27 / 17 / 6; 2024 26 / 12 / 9; 2025 9 / 12 / 14; 2026 3 / 3 / 10. Last game days: classical
2026-03-21, rapid 2026-10-27, blitz 2026-08-15.

- Rapid and blitz events are rarer than classical rounds: a top player's 90th-percentile gap
  is 4–5 months in rapid and blitz, three weeks in classical. A 90-day rule would make most of
  the elite "inactive" in blitz half the year.
- After six idle months, 84–88% of top players play again within the next year, in every time
  control: six months says little about retirement.
- **Rule: 12 months per time control, as FIDE.** Placed in a time control's table if a game in
  it in the last 12 months (FIDE's or a broadcast); after that, "inactive in classical since
  March 2026" on the player's page, with the rating kept. Hikaru stays in the classical table
  until 2027-03 and in rapid and blitz as long as he plays them. The overall view (§8.6) uses a
  player's active lists only.

### 8.8 Build (phase 5)

**[Build]** The live rating is in `packages/domain/src/predict/chess-live.ts` (model, update,
activity, overall view), stored per player in Convex (`chessLive`, `chessLiveTop`), and shown
on the chess Rankings tab and the player page. Rules as studied: K = 45 (halved at a list rating
of 2400 or more), the delta resets when a new list base arrives, the Davidson model with White's edge 33, scale 314, draw
by level and speed. A forecast of a rapid or blitz game rests on ½ own list + ½ classical + own
delta; the screens show own list + own delta, which is what a live rapid or blitz rating means
to chess fans (the mix read as gains nobody had made). Fed only by FIDE-rated events (§8.6): board games between two FIDE ids, each
game of a longer match on its own but not its tie-breaks, and not online by the event's name (`online`, `chess.com`, `Titled Tuesday`, `Lichess Titled`).
Active: a game in the control within 365 days, or on FIDE's current top list (via Lichess) in
the last 45 days. Overall: 1 / ½ / ¼ over the active lists only.

The gate `scripts/research/ratings/v2/chess-build-check.ts` reproduces §8.2 from the domain
code (log `logs/chess-build-check-2026-12-04.txt`):

| Walk                                 | θ (tuned on 2024)                   | Log-loss | Δ vs header [95% CI]       | Classical Δ | Rapid Δ | Blitz Δ |
| ------------------------------------ | ----------------------------------- | -------: | -------------------------- | ----------: | ------: | ------: |
| studied (all games, research rule)   | 32.61/313.74/-0.04/0.13/-0.50/-1.05 |   0.9233 | −0.0065 [−0.0071, −0.0059] |     −0.0043 | −0.0125 | −0.0108 |
| built (domain code, online left out) | 32.61/314.04/-0.04/0.13/-0.50/-1.05 |   0.9232 | −0.0066 [−0.0073, −0.0059] |     −0.0043 | −0.0130 | −0.0113 |

- Same 430,713 test games, header 0.9298. The app's rounded constants score 0.9232 too.
- 2026-06 to 2026-11 alone (138,535 games): −0.0070; classical −0.0047, rapid −0.0120, blitz
  −0.0133. The gain holds on the latest months.
- The domain walk differs from the study's on 5,527 of 609,496 games (largest 69 points): a
  game with one rating only sets that player's base in the build. No change to 4 decimals.
- K stays 45 in every control; §8.6's "tune K per time control" is left for a later round.
- FIDE's monthly archive is not read: its terms forbid storing the lists without written
  permission, which is asked for and pending (DATA-SOURCES.md).

## 9. Rating history: how to keep it and show it

### 9.1 What the literature and the systems do

- **FIDE** publishes a list a month and keeps every list since 2001 (standard) and 2012 (rapid,
  blitz) for download; a player's page draws the monthly points. Nothing is recomputed: a list
  once published is final (FIDE Rating Regulations 2024).
- **Glicko, Elo, TrueSkill** are filters: each result moves the rating once; the history is the
  sequence of values. **TrueSkill Through Time, Whole-History Rating and Kiming's
  Bradley–Terry** are smoothers: a later result also changes what the model believes about the
  past (Dangauthier et al. 2007; Coulom 2008; Landfried & Mocskos 2025). For such a model there
  are two honest histories, and they answer different questions:
  - **as known then** ("what did Kiming say on 2025-03-03?"): the value fitted that day, from
    results before it. It never moves once drawn. v1 §9.1 chose this for the charts.
  - **as known now** ("how strong was this team in March 2025, knowing everything?"): the
    smoothed path. It moves as results arrive, and it is the right input for "peak" and
    "best of all time" (§7.3), since a filter's early values are biased towards the starting
    point and its late values lag (Glickman 1999 §2; Coulom 2008 §1).
- **Derived data.** A rating is a pure function of the results and the model's settings. The
  standard design is to keep the results as the record and every rating as derived data that
  can be rebuilt (Kleppmann 2017, ch. 11–12, "derived data" and event sourcing). A model change
  is then a rebuild, not a migration.

### 9.2 Sizes on Kiming's data (`history-size.ts`)

| Game          | Teams | Series | Team-weeks (rated span + 26 weeks) | Team match-days | Series × 2 sides |
| ------------- | ----: | -----: | ---------------------------------: | --------------: | ---------------: |
| CS2           | 5,087 | 95,396 |                            333,776 |         152,204 |          190,792 |
| League        | 1,874 | 47,571 |                            189,962 |          88,664 |           95,142 |
| Dota 2        | 2,457 | 39,367 |                            146,782 |          61,433 |           78,734 |
| Valorant      | 1,919 | 18,610 |                            122,721 |          35,004 |           37,220 |
| Siege         |   635 |  8,487 |                             46,402 |          15,211 |           16,974 |
| Rocket League |   587 |  7,247 |                             35,143 |           6,828 |           14,494 |
| **All**       |       |        |                        **874,786** |     **359,344** |      **433,356** |

At about 40 bytes a point (team, day, rating, deviation), every match-day point of every team
in every year is 14 MB; every weekly point 35 MB. A rebuild is cheap: the monthly tables of
every game since 2014 (`monthly.ts`, 700 fits) take 170 s on this machine, and a weekly history
four times that.

### 9.3 Recommendation

1. **Keep** results as the record (already so). **Derive** two histories, both rebuilt whenever
   the model's version changes:
   - **as known then**: a point per team per day it played (the value after that day's fit;
     with a filter this would be "after each match"), plus a weekly point while it is idle, so
     a chart shows decay and gaps. This is what charts and "what Kiming said" use. Daily is the
     finest grain that means anything: production fits once a day, and every series of a day is
     forecast from the same fit.
   - **as known now**: a monthly point per team from one smoothing fit over all years
     (§7.3). This is what peaks, eras and "best ever" use.
2. **Version every derived row** with the model's version (`model: "bt-2026-12"`), write a new
   version beside the old one, switch reads when it is complete, then delete the old. That
   makes a model change safe and reversible. Storage: in the store's table of recent weeks
   (26 weeks per team, `lib/ratings/walk.ts`), or as one JSON file per game and year on
   R2 (`ratings/<model>/<game>/<year>.json`, 0.2–3 MB each), which the history importer already
   writes for chess. R2 is the cheaper home for all years: Convex's free plan counts every row
   read, and a team page reading one file per year costs nothing there.
3. **Show**: a line per team, weekly by default, daily when zoomed to a season, with a ±1
   deviation band (v1 §9.1); the event and the result on hover at match days; a gap drawn as a
   dashed, widening band. A tick where the roster changed (§5.4). The y-axis in the shared
   points of §3, with the chance of beating a reference (the current #10) on hover, since points
   alone mean little to a reader.
4. **Chess**: FIDE's own history, monthly, from FIDE's list archive (one download a month,
   about 30 MB a year for three lists, already the pattern of `fide.ts`), drawn as FIDE's line;
   Kiming's own line (§8) beside it, never instead of it.

### 9.4 Rating history, re-checked (round 2)

Round 1's granularity holds: **as known then**, a point per team per match day (production fits
once a day, so nothing finer means anything) plus a weekly point while idle; **as known now**,
a monthly point from one smoothing fit over all years. Round 2 adds three findings from
building the "as known now" history for every game (§7.5):

1. **Read each past month with the line-up of that month.** The shipped model reads a team's
   strength with the line-up it fielded last. In a walk that adds results in order (production,
   and every round 1 script) that is right. In a fit over all years it is not: the first era
   run rated 2018's Astralis with its 2026 players, whose parts the 2018 window knows nothing
   about, and dropped every team still active today from the 2016–2019 tables. The research copy
   now takes each team's line-up as of the date (`lineupAsOf`, or the team's own part before
   line-ups are known); the build must do the same (§12, phase 3).
2. **Two-sided, ±730 days, is cheap enough to rebuild everything.** The monthly "as known now"
   fit (results before _and_ after each month, weighted by their distance) took 14 s (Rocket
   League) to about 5 minutes (CS2, 125 months) per game on this machine while it was busy
   with other work: all six games in well under the 15 minutes §12 sets for a rebuild.
3. **With the blend (§4.6, §4.10), store the blended point and both parts.** "As known then"
   keeps the blended point, the smoother's deviation, and the two parts (smoother and its online
   partner, the player Elo or the filter) so a chart can explain a jump. The partner is a pure
   function of the results in order and replays over all years in seconds, so its state need
   not be stored, only versioned with the model.

Storage stays as round 1 proposed (R2 files per game and year, versioned; Convex keeps the
recent weeks). Sizes do not change with the blend (one more number a point).

### 9.5 Build (phase 3, 2026-12)

- **Store.** The daily job (`ratingsNode.rate`, `walkDays` in
  `packages/domain/src/predict/history.ts`) writes a point per team at the end of each day it
  played and a Monday point while idle, with the blended rating, the deviation and both parts,
  into the team's one row (`ratingLines`), which bears the model's version and keeps 26 weeks,
  and keeps each team's last ten series with the chance it was given (`ratingRecent`). A new
  model version drops the old row and walks the half year again. No new cron: the daily job
  reads and writes as before, plus up to ten small rows for the teams that played.
- **Files.** `history ratings-build` (`scripts/history`) builds every year of both histories
  for every game, offline, from a copy of the results and line-ups, under `ratings/v1/<game>/`
  (the contract is `packages/domain/src/ratings-history.ts`): a manifest, an index of teams in
  shards of about 128 (name, first and last series, years, peak), and per year and shard the
  "then" points and the "now" months. Every file but the manifest is named by its content, so a
  monthly upload puts up only what changed.
- **Measured** (14 threads on 8 cores, shared with other jobs, data to 2026-12-03): all six
  games in **8.4 to 8.8 minutes** (15.1 before the fit's inner loops read flat arrays and the stretches
  were weighted by maps and players; the two builds' 1,618 files are byte for byte the same).
  30.7 MB of JSON, 9.6 MB gzipped: CS2 722 files and 3.8 MB gzipped, League 226 and 2.1,
  Dota 2 416 and 1.7, Valorant 114 and 1.2, Siege 66 and 0.5, Rocket League 74 and 0.3. A year's
  shard is 6 KB gzipped (median; at most 22 KB). A team's whole history is one manifest, one
  index shard and a shard per year: Astralis's 2016–2026 is 13 requests and 223 KB unzipped.
- **Shown.** The team page draws the files' years and the store's weeks after them as one line
  with its band, the peak year as a column (§7.3), and its last ten series and season against
  what the rating expected. The history page (§7.5) reads the same files.

## 10. Races and head-to-head speedruns

### 10.1 Trackmania

Kiming reads Nadeo's Cup of the Day and Cup of the Week: a qualifier with every driver's time
and Division 1's finishing order of 64. That is a ranking of many at once, not pairs.

- **Plackett–Luce** (Plackett 1975; Luce 1959): a finishing order as successive choices with
  chance proportional to strength. It is Bradley–Terry for orders, fitted by Hunter's (2004) MM
  algorithm or by the same Newton–CG as `strength.ts`; Bayesian versions by Guiver & Snelson
  (2009). Over time: Glickman & Hennessy's (2015) stochastic rank-ordered logit, Plackett–Luce
  with each competitor's strength a Gaussian random walk, built for exactly this (they rated
  Olympic women's alpine skiers).
- **Elo-MMR** (Ebtekar & Liu 2021): a fast filter for contests of thousands (Codeforces,
  TopCoder), robust to a single bad round, with a published comparison against TrueSkill and
  Glicko on such contests. A good fallback if a smoother is too slow, which it should not be at
  Kiming's scale (a cup a day, 64 to a few thousand drivers).
- **Times, not only orders.** The qualifier gives each driver's time on the same track. A
  driver's log-time gap to the track's median is a measured margin, like maps won in a series;
  a Thurstonian (Gaussian) model of those gaps uses all of it, as margin-of-victory models do
  for scores (Kovalchik 2020). A track effect per cup takes out how hard the track is.
- **Recommendation**: a Plackett–Luce smoother on Division 1 orders (top 64) plus the qualifier
  order, with a time-gap term once tested; backtested by the log-likelihood of each cup's actual
  top 8 before it is raced, as v1 §12 planned. Nadeo's cups go back to July 2020 (about 2,000
  cups), enough for the protocol of §2.

### 10.2 MCSR Ranked

MCSR Ranked (the owner's "some day") is one-against-one: two players race the same seed in
separate worlds; the first to finish wins, a forfeit loses. The game's own ladder uses an
Elo-style rating; no published formula was found for this study.

- The model is the team games' with one player a side: **Bradley–Terry with time weights**
  (`strength.ts` with `playerSd = 0`, no tiers), and a forfeit counted as a loss.
- **Margin**: both finish times are known when both finish. A win by four minutes says more than
  a win by four seconds; Kovalchik's (2020) margin-adjusted Elo and a Thurstonian time-gap model
  are two ways to use it. Test whether it helps, as v1 did for maps (§4.2).
- **Seed luck** is large in speedrunning (a good seed can halve a time). Since both players get
  the same seed, it cancels in the head-to-head; it does not cancel in times, so a time model
  needs a seed effect, as Trackmania's needs a track effect.
- **Volume** (not measured here): ranked players likely play far more matches each than any
  esport team, so a filter (Glicko-2 or Weng–Lin) may do nearly as well as a smoother; test
  both, as §4 did. The daily refit is cheap either way.
- Data: the API and its terms were not checked for this study (the site appears to offer a
  public API). Read both before building; the data plan is the owner's "some day".

## 11. Proposed design: Kiming Rating v2

One engine, one calibrated scale, tailored per game only where a test says so, and a few
views on top. Round 2's changes are marked **[Round 2]**.

### 11.1 The core (per head-to-head game)

- **Base model**: the shipped Bradley–Terry smoother of maps (`strength.ts`), kept. It is the
  best single model on the tuning window in five of six games (§4.3), the literature's choice
  for this kind of data (a smoother beats a filter when pools meet rarely: Dangauthier et al.
  2007; Coulom 2008; Cattelan et al. 2013), and it is already in production.
- **Settings** (`strengthOptionsFor`), chosen by §2's protocol and re-checked yearly: half-life
  **180 days** in every game (now 120); players' parts on in every game; the league part in
  League only (as now); team and player spreads, tier middles and the 730-day reach as now.
- **[Round 2] Region parts**: one additive part per home region, pulled to 0 with a spread of
  **0.5 logits** shared by every game (chosen on tuning, §4.8), on top of
  team and players. A team's home region is the region most of its tagged series carry; series
  are tagged from their league's name (`regions.ts`'s list, to be kept with the leagues). An
  untagged team gets none. Gain on the whole test window: −0.0005 (League) to −0.0056
  (Rocket League), mostly on cross-region maps (§4.8).
- **Blend [Round 2: new partner]**: an online **player Elo** (the player study's method; K = 24
  Elo points per map in every game, a side = mean of its line-up's ratings, a team id where no
  line-up is known; `pelo.ts`) run beside the smoother. The **forecast** of a series = the
  weighted mean, 0.7 smoother and 0.3 player Elo, of the two models' series chances on the
  log-odds scale. The **shown points** are blended the same way (0.7 × the smoother's points +
  0.3 × the player Elo's gap converted to the same scale); a series chance computed from blended
  points is 0.0006–0.0045 worse, so it is not used for forecasts (§4.10.4). Gain with region
  parts: −0.004 to −0.019 log-loss against shipped on the test window, all six games (§4.11).
  Round 1's Kalman filter with players is an equivalent fallback (±0.0005, §4.10.3).
- **Calibration check** per game, monthly on the last year's forecasts (the slope, §2.3), stored
  and shown in the info sheet. No stretch is applied: a stretch fitted per game gained at most
  0.0008 on the next two years (CS2, Valorant) and cost in Rocket League (§4.5). A stretch comes
  in only if a game's slope stays outside [0.85, 1.15] for two years running.
- **No** LAN term or stretch, tier weights, inactivity decay, roster jumps, patch jumps, form or
  momentum term (§4.5, §5, §7; v1 §11); **[Round 2]** no importance or stage weights, no stage
  stretch (§4.9), no state-space team part, no FIDE-style K schedule, no third model (§4.10).
  Each was tested and none helped out of sample.

### 11.2 The scale

- Points on the logistic scale already shipped (173.7 points = one logit of a map). Each game
  keeps its own 1500, the middle of its tiers. **[Round 2]** No elite anchor: the top 10's level
  drifts 80–340 points across years, so an anchor at the top would move every team's number
  when others' change (§3.5).
- Every cross-game statement is a chance or a gap, never a level (§3.2).
- **[Round 2]** No organisation rating (§3.4).

### 11.3 The table (who is placed)

Deviation under 75 (as now) **and**:

- **[Round 2] Active**: a series in the last **90 days** (CS2, Dota 2, Rocket League) or **120
  days** (League, Valorant, Siege), greyed until 180, then delisted until the next series
  (§5.6).
- **[Round 2] Roster core**: a majority of the last line-up, **3 of 5** (2 of 3 in Rocket
  League). When the core has since played for another team and the team has not played since,
  it leaves the table at once as "roster left (to X)"; a team that keeps only a minority gets a
  "rebuilt roster" mark for its next 10 series (§5.7).
- **Successor ids** joined (Leaguepedia renames for League; line-up carry-over elsewhere, §5.5).
- **[Round 2] Chess**: placed in a time control's table with a game in it in the last 12
  months; then "inactive in classical since …", rating kept (§8.7).

### 11.4 Views

- **Kiming rating** with its ± (as now).
- **Results against expectation** (season, last 10 series): what happened, labelled so (§7.2).
- **Peak**: best one-year average of the smoothed history, with its year (§7.3).
- **[Round 2] Eras page** per game: the best 12-month spans by dominance (mean chance per map
  against the rest of that month's top 10), the longest runs at #1 and the largest leads over
  #2, each with dates; monthly from the two-sided fit with each month's line-up, versioned with
  the model. No cross-game "greatest ever" (§7.5). Replaces round 1's "era dominance" line.
- **[Round 2] Organisation card** (optional): each game's place and elite chance side by side,
  no total (§3.4).
- **[Round 2] Info sheet**: "finals are closer than ratings suggest" in CS2 and Dota 2 (§4.9),
  the calibration slope, and the model version.
- **League ranking** of leagues (v1 §11.6, League only) as now.
- **Players**: no ranking from team results (§6); a performance rating for League (then Dota 2)
  from per-player lines once tested; sources and prices in §6.5, method in PLAYER-RATINGS.md.
- **Chess**: FIDE's three lists as FIDE's; beside them the **Kiming live rating** per time
  control (blend + live, §8.3), **[Round 2]** fed only FIDE-rated events (§8.6); **[Round 2]**
  an **overall view** labelled "Kiming overall: classical 4/7, rapid 2/7, blitz 1/7", from each
  player's active lists only, not a replacement for any list (§8.6); an all-time era view from
  Lumbra later (§8.4).
- **History**: as-known-then (daily at match days, weekly when idle) for charts; as-known-now
  (monthly, smoothed) for peaks and eras; all derived, versioned, rebuilt on a model change
  (§9.3). **[Round 2]** The as-known-now fit reads each past month with that month's line-up,
  and as-known-then keeps the blended point and both parts (§9.4).

### 11.5 Races

Trackmania: Plackett–Luce smoother over cups, once Nadeo's history is read (§10.1).
MCSR Ranked: the head-to-head model with one player a side (§10.2).

## 12. Build plan

Each phase ends with its backtest on §2's windows and the owner seeing the result in the
running app. Nothing below changes a free plan's footprint by more than noted. **[Round 2]**
changes are marked.

| Phase                                                 | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Where                                                            | Cost                                                                                                             | Gate to finish                                                                                                |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **0. Harness** (done here)                            | v2 scripts, tests, this document; round 2's `round2.ts`, `strength-x.ts`, `pelo.ts`, `elo2.ts`, `eras.ts` and the others of §2.4                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `scripts/research/ratings/v2`                                    | –                                                                                                                | –                                                                                                             |
| **1. Settings, regions, blend and calibration check** | half-life 180 days in `strengthOptionsFor` (§4.4); **[Round 2]** region parts in `strength.ts` with a region tag per league (§4.8); **[Round 2]** the player Elo in `packages/domain/src/predict` and its 70/30 blend of series chances on log-odds, points blended for display (§4.10–4.11; the points-or-chances question is settled); a monthly job that computes each game's calibration slope over the last year of its own forecasts (Kiming keeps them, `forecasts.ts`) and stores six numbers; turn `PREDICTED` on for Valorant, Dota 2 and Siege where §4.3 and `gate.ts` pass | `packages/domain/src/predict`, `convex/ratings*.ts`              | one number per player for the Elo (no variance), one small row per game, one region tag per league; no new reads | `round2.ts final` reproduced from the app's code; slope per game inside [0.85, 1.15]                          |
| **2. Table rules**                                    | **[Round 2]** active 90 days (CS2, Dota 2, Rocket League) or 120 days (League, Valorant, Siege), greyed to 180 (§5.6); **[Round 2]** majority core (3 of 5, 2 of 3) with "roster left (to X)" and "rebuilt roster" (§5.7); successor ids (Leaguepedia renames for League; line-up carry-over elsewhere); chess 12 months per time control (§8.7)                                                                                                                                                                                                                                        | `rating.ts` `placesOf`, `rosters.ts`, Rankings tab, chess tables | reads the line-ups the recompute already holds                                                                   | the audit of §5.4 shows no stale top-10 places in a re-run                                                    |
| **3. History v2**                                     | daily-at-match-day + weekly points, model version on every row, rebuild on version change; as-known-now monthly smoothing fit, **[Round 2]** with each month's line-up (§9.4) and the blended point with both parts; R2 files per game and year for all years                                                                                                                                                                                                                                                                                                                           | `lib/ratings/walk.ts`, history writer (R2 as for chess)          | ~875k weekly points all years ≈ 35 MB on R2; Convex keeps only the 26 recent weeks                               | a chart of any team back to its first series; rebuild of all games under 15 min; §7.5's era tables reproduced |
| **4. Views**                                          | results against expectation (last 10, season); peak (best one-year average); **[Round 2]** Eras page (§7.5); cross-game "how close is the top" card in chances; **[Round 2]** finals note in the info sheet (§4.9); organisation card if the owner wants it (§3.4)                                                                                                                                                                                                                                                                                                                      | `season.ts`, Rankings and team pages                             | none                                                                                                             | owner review in the app                                                                                       |
| **5. Chess live rating**                              | blend + live per time control, from the broadcasts Kiming reads, **[Round 2]** FIDE-rated events only; **[Round 2]** the overall view (§8.6); FIDE's monthly history from FIDE's list archive                                                                                                                                                                                                                                                                                                                                                                                           | `chess.ts`, `fide.ts`, player page                               | one FIDE download a month                                                                                        | §8.2's gain holds on the months after this study                                                              |
| **6. Player performance (League, then Dota 2)**       | per-map lines → role-standardised performance → smoothed; tested as an addition to the team forecast (method: PLAYER-RATINGS.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Leaguepedia / OpenDota jobs already running; new derived table   | Leaguepedia: back years ~1 query per 20 series at 3 s; OpenDota: spare daily calls                               | shown as a rating only if it improves forecasts (§6.4), else as statistics                                    |
| **7. Trackmania**                                     | Nadeo cup history (from 2020), Plackett–Luce smoother, backtest                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `nadeo.ts`, new domain model                                     | Nadeo's own limits                                                                                               | log-likelihood of top 8 beats a times-only baseline                                                           |
| **8. All-time chess**                                 | Edo/TTT-style yearly smoother over Lumbra + broadcasts, era view                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `scripts/history` (offline), R2                                  | one-off, hours                                                                                                   | face validity against Chessmetrics/Edo for the 19th–20th century                                              |
| **9. MCSR Ranked**                                    | when the owner adds the game: terms, data, head-to-head model                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | –                                                                | –                                                                                                                | –                                                                                                             |

Phases 1 and 2 are small and give most of the value; 3 is what the owner's "history"
question needs; 5 is the chess answer; 6–9 are optional.

### 12.1 Build (2026-12-04)

**[Build]** Phases 1 to 6 are built on branch `t3/ratings-v2-build`; 7 to 9 are not (the owner's
§13 answers). Each phase's note: phase 2 §5.8, phases 3 and 4 §9.5 and §7.5, phase 5 §8.8,
phase 6 PLAYER-RATINGS.md §8.1. Phase 1:

- `strength.ts`: half-life 180 days, region parts (spread 0.5; tags from `regions.ts`, a copy of
  §4.8's rules), `twoSided` for the history's as-known-now fits. `elo.ts`: the player Elo
  (K = 24). `shown.ts`: the blend, 0.7 / 0.3 on the log-odds of the two series chances, and the
  shown points blended the same way; every table row keeps both parts (`smoother`, `elo`).
- The daily job now keeps a copy of **every** year's results (`history:<game>`), not two: the
  strengths still read 730 days, the player Elo all of them. Replaying the Elo over 730 days
  costs +0.0001 to +0.0031 log-loss (last column below), so the longer copy is worth its
  reads (one full read a month, as before).
- Valorant, Dota 2 and Siege chances are switched on (`PREDICTED`): `gate-v2.ts` on the firm
  forecasts of the test window, log-loss 0.6282 vs M0 0.6562 (Valorant, 4,126), 0.5807 vs
  0.6184 (Dota 2, 6,108), 0.6128 vs 0.6346 (Siege, 1,290); calibration error 0.011–0.035.
- The monthly calibration check (`calibration.ts`, cron on the 2nd) stores each game's slope
  of the last year's kept chances of the running model; the info sheet shows it.

`scripts/research/ratings/v2/build-check.ts` re-runs §4.11's final walk from the app's code
(log `logs/build-check.log`). The app reproduces the study to rounding:

| Game          | max Δp smoother | max Δp Elo | Test log-loss | Δ vs shipped [95% CI]      | Δ vs M0 [95% CI]           | Elo over 730 days only vs all |
| ------------- | --------------: | ---------: | ------------: | -------------------------- | -------------------------- | ----------------------------- |
| League        |          3.5e-7 |          0 |        0.5757 | −0.0044 [−0.0066, −0.0022] | −0.0427 [−0.0511, −0.0348] | +0.0021 [+0.0013, +0.0029]    |
| Dota 2        |          1.4e-6 |          0 |        0.5829 | −0.0122 [−0.0145, −0.0100] | −0.0432 [−0.0508, −0.0353] | +0.0021 [+0.0014, +0.0027]    |
| Valorant      |          4.4e-7 |          0 |        0.6170 | −0.0079 [−0.0103, −0.0056] | −0.0336 [−0.0397, −0.0276] | +0.0024 [+0.0015, +0.0032]    |
| Siege         |          2.5e-7 |          0 |        0.6084 | −0.0067 [−0.0093, −0.0041] | −0.0243 [−0.0330, −0.0161] | +0.0031 [+0.0022, +0.0041]    |
| Rocket League |               0 |          0 |        0.5163 | −0.0190 [−0.0249, −0.0136] | −0.0741 [−0.0901, −0.0554] | +0.0001 [−0.0034, +0.0023]    |
| CS2           |               0 |          0 |        0.6080 | −0.0088 [−0.0103, −0.0074] | −0.0294 [−0.0325, −0.0263] | +0.0017 [+0.0014, +0.0020]    |

Siege and Rocket League were run again after phase 3's faster fit (typed arrays) was merged in:
the same to the last digit. On a local copy of production's data, a day's run of League takes
11 s; the first run after a model change re-walks half a year and continues in further runs.

## 13. Decisions for the owner

Decisions new in round 2 or changed by it are marked **[Round 2]**.

| #   | Decision                                        | Options                                                                                                                                                                                 | Recommendation                                                                                                                                                               |
| --- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | One system or per game                          | (a) one model, one shared setting, per-game parts only where a test shows a gain (League's league part); (b) every setting tuned per game; (c) a different model per game               | **(a)**: per-game tuning gains nothing out of sample beyond League's league part, and one setting keeps one scale (§3.3, §4.4)                                               |
| 2   | **[Round 2]** The forecast                      | (a) the smoother alone, half-life 180; (b) the smoother blended 70/30 with a Kalman filter with players (round 1); (c) the smoother blended 70/30 with a player Elo (K = 24)            | **(c)**: level with (b) (±0.0005 in five games, §4.10.3) and simpler (one number per player, FIDE's update rule); (b) is the fallback. Both beat (a) in all six games        |
| 3   | **[Round 2]** Region parts                      | (a) none; (b) one region part per home region, one shared spread (0.5 logits); (c) a league prior by region and tier                                                                    | **(b)**: better on test in five games (−0.0005 to −0.0056), never worse, the gain on cross-region maps; (c) is no better (§4.8)                                              |
| 4   | **[Round 2]** Blended points or blended chances | (a) forecast from blended series chances, show blended points; (b) everything from blended points                                                                                       | **(a)**: (b) is 0.0006–0.0045 worse as a forecast; the two differ by at most 4–8 percentage points in long series (§4.10.4)                                                  |
| 5   | **[Round 2]** Event importance                  | (a) no weights; a note that finals are closer in CS2 and Dota 2; (b) importance weights by tier or stage; (c) a stretch per stage                                                       | **(a)**: (b) is worse in every game tested, (c) no better than one stretch (§4.9)                                                                                            |
| 6   | How to show cross-game comparisons              | (a) one table of all teams by points; (b) chances and gaps per game ("#1 vs #2: 54% per map"); (c) percentiles                                                                          | **(b)** only; (a) and (c) are not meaningful across games (§3.2)                                                                                                             |
| 7   | Anchor of each game's scale                     | (a) 1500 = middle of the game's tiers (now); (b) 2000 = the game's top-10 average                                                                                                       | **(a)**; **[Round 2]** now tested: the top 10's level drifts 80–340 points across years, which (b) would hide and turn into moves of every team's number (§3.5)              |
| 8   | **[Round 2]** Inactivity in the table           | (a) as now (180 days); (b) 90 days everywhere, greyed to 180; (c) per game: 90 days (CS2, Dota 2, Rocket League), 120 days (League, Valorant, Siege), greyed to 180; (d) a rating decay | **(c)**: (b) would grey the best League and Valorant teams every off-season; not (d): most teams return _better_ than forecast (§5.3, §5.6)                                  |
| 9   | **[Round 2]** Roster rule                       | (a) none; (b) Valve's 3-of-5 core; (c) a majority core per game (3 of 5; 2 of 3 in Rocket League), "roster left (to X)" at once, "rebuilt roster" for 10 series                         | **(c)**: the forecast handles changes by itself; the rule keeps the table's names honest (§5.7)                                                                              |
| 10  | **[Round 2]** Organisation rating               | (a) none; (b) an organisation card: each game's place and elite chance side by side, no total; (c) an organisation rating or ranking                                                    | **(a)**, or **(b)** if the owner wants organisations visible; not (c): games are not comparable as points and an organisation's teams share nothing the data can rate (§3.4) |
| 11  | Player ratings                                  | (a) win-impact parts as a ranking; (b) parts kept internal, performance rating for League/Dota 2 later; (c) none                                                                        | **(b)** (§6.4); **[Round 2]** achievable for League and Dota 2, partly Rocket League (§6.6), method per PLAYER-RATINGS.md                                                    |
| 12  | "Form / on fire"                                | (a) as a predictive boost; (b) as results against expectation, descriptive                                                                                                              | **(b)** (§7)                                                                                                                                                                 |
| 13  | Chess                                           | (a) FIDE only; (b) FIDE plus a Kiming live rating per time control; (c) one overall Kiming number replacing the lists                                                                   | **(b)**; **[Round 2]** the live rating fed only FIDE-rated events (§8.6)                                                                                                     |
| 14  | **[Round 2]** Overall chess rating              | (a) none; (b) a view: classical 4/7, rapid 2/7, blitz 1/7, active lists only; (c) one overall rating for forecasts and tables                                                           | **(b)**: (c) forecasts worse in every time control (+0.0006 to +0.0031) (§8.6)                                                                                               |
| 15  | **[Round 2]** Chess activity                    | (a) 12 months per time control, as FIDE; (b) one window over all time controls                                                                                                          | **(a)** (§8.7)                                                                                                                                                               |
| 16  | **[Round 2]** Eras and all-time in esports      | (a) an Eras page per game: dominance over one's era, runs at #1, leads; (b) all-time peaks in points; (c) none                                                                          | **(a)**: points drift across years (§3.5); dominance is a chance and comparable over time within a game (§7.5)                                                               |
| 17  | All-time chess from Lumbra                      | (a) build later as a one-off; (b) not at all                                                                                                                                            | **(a)**, after phases 1–5; non-commercial terms apply (§8.4)                                                                                                                 |
| 18  | History storage                                 | (a) Convex rows only; (b) R2 files per game and year, Convex for the recent weeks                                                                                                       | **(b)** (§9.3); **[Round 2]** with each month's line-up in the as-known-now fit (§9.4)                                                                                       |
| 19  | Paid player data for CS2                        | (a) stay free (no CS2 player rating); (b) pay (PandaScore Historical, from 400 € a game a month; BALLDONTLIE from 40 $ a month)                                                         | **(a)**, as the owner decided before (no paid data unless cheap); **[Round 2]** all sources and prices in §6.5                                                               |

## 14. Limitations

- **One source.** Every esports result is PandaScore's; its tiers, its ids (renames break
  continuity, §5.4) and its coverage of early years (CS:GO before 2019, Dota 2 before 2016 are
  thin) bound everything here.
- **The test window overlaps v1's** (§2.2): the shipped settings were chosen inside it.
- **LAN is known for a fifth to a third of series**, so the LAN test (§4.5) speaks for those.
- **No map names or rounds**: margins finer than maps, map-specific strength and patches per map
  remain untestable (v1 §13).
- **Line-ups are per event**, and lists of ten (main and academy) blur players' parts.
- **Chess**: PGN ratings are what organisers typed; the list behind a rapid/blitz rating is
  inferred (82% differ from classical). FIDE ids start in 2023, so the chess test spans two
  years. The "live" K sat at the edge of the first grids and was widened until it did not.
- **Lumbra's identities** here are by FIDE id or name string, a proxy for the build's own.
- **Filters were tuned on coarse grids**; their best settings may be a little better than shown.
  For the filters without players the gap to the smoother (§4.3) is larger than any grid step's
  effect; the filters with players are close to it and were the better forecaster in Dota 2's
  test window, which a finer grid could change either way.
- **Chess**: the "kiming" model's offset K sat at the grid's lower edge (16); it is the
  worst model by far, so a wider grid would not change the conclusion.

- **[Round 2] Importance weights were not run for CS2 and League** (hours per walk); the four
  other games and the literature agree (§4.9).
- **[Round 2] Region tags come from league names** and cover 50–90% of series; an untagged team
  gets no region part. The spreads 1 and the league prior by region (rgt) were run in four games only (§4.8).
- **[Round 2] Player Elo against the Kalman filter is a tie** (±0.0005 in five games); the choice
  between them is by simplicity, not accuracy.
- **[Round 2] The player Elo reads Kiming's event line-ups**, so the caveat above (lists of
  substitutes and academy players) applies to it as to the players' parts. The player study's
  statistics-based ratings (per-map lines) were not tested on production's data here; only the
  results-only online rating was.
- **[Round 2] Eras before 2019** rest on thin coverage (400–1,200 CS:GO series a year), and
  dominance against a top 10 depends on how deep a year's coverage is (§7.5).

## 15. References

Peer-reviewed unless marked (book), (report), (preprint) or (web).

- Agresti, A. (2013). _Categorical Data Analysis_, 3rd ed. Wiley. (book)
- Aldous, D. (2017). Elo ratings and the sports model: a neglected topic in applied probability?
  _Statistical Science_ 32(4):616–629. https://doi.org/10.1214/17-STS628
- Alliot, J.-M. (2017). Who is the master? _ICGA Journal_ 39(1):3–43. https://doi.org/10.3233/ICG-160012
- Aoki, R. Y. S., Assunção, R. M., & Vaz de Melo, P. O. S. (2017). Luck is hard to beat: the
  difficulty of sports prediction. _KDD '17_, 1367–1376. https://doi.org/10.1145/3097983.3098045
- Baker, R. D., & McHale, I. G. (2014). A dynamic paired comparisons model: who is the greatest
  tennis player? _European Journal of Operational Research_ 236(2):677–684.
  https://doi.org/10.1016/j.ejor.2013.12.028
- Baker, R. D., & McHale, I. G. (2017). An empirical Bayes model for time-varying paired
  comparisons ratings: who is the greatest women's tennis player? _European Journal of
  Operational Research_ 258(1):328–333. https://doi.org/10.1016/j.ejor.2016.08.043
- Ben-Naim, E., Vazquez, F., & Redner, S. (2006). Parity and predictability of competitions.
  _Journal of Quantitative Analysis in Sports_ 2(4). https://doi.org/10.2202/1559-0410.1034
- Berry, S. M., Reese, C. S., & Larkey, P. D. (1999). Bridging different eras in sports. _JASA_
  94(447):661–676. https://doi.org/10.1080/01621459.1999.10474163
- Bradley, R. A., & Terry, M. E. (1952). Rank analysis of incomplete block designs I.
  _Biometrika_ 39:324–345. https://doi.org/10.2307/2334029
- Cattelan, M., Varin, C., & Firth, D. (2013). Dynamic Bradley–Terry modelling of sports
  tournaments. _JRSS C_ 62(1):135–150. https://doi.org/10.1111/j.1467-9876.2012.01046.x
- Clemen, R. T. (1989). Combining forecasts: a review and annotated bibliography. _International
  Journal of Forecasting_ 5(4):559–583. https://doi.org/10.1016/0169-2070(89)90012-5
- Coulom, R. (2008). Whole-history rating: a Bayesian rating system for players of time-varying
  strength. _Computers and Games 2008_, LNCS 5131:113–124. https://doi.org/10.1007/978-3-540-87608-3_11
- Cox, D. R. (1958). Two further applications of a model for binary regression. _Biometrika_
  45:562–565. https://doi.org/10.2307/2333203
- Dangauthier, P., Herbrich, R., Minka, T., & Graepel, T. (2007). TrueSkill Through Time:
  revisiting the history of chess. _NeurIPS 20_.
  https://papers.nips.cc/paper/2007/hash/9f53d83ec0691550f7d2507d57f4f5a2-Abstract.html
- Davidson, R. R. (1970). On extending the Bradley–Terry model to accommodate ties. _JASA_
  65:317–328. https://doi.org/10.1080/01621459.1970.10481082
- Dehpanah, A., Ghori, M. F., Gemmell, J., & Mobasher, B. (2021). Evaluating team skill
  aggregation in online competitive games. _IEEE Conference on Games 2021_.
  https://doi.org/10.1109/CoG52621.2021.9618994
- Diebold, F. X., & Mariano, R. S. (1995). Comparing predictive accuracy. _Journal of Business &
  Economic Statistics_ 13(3):253–263. https://doi.org/10.1080/07350015.1995.10524599
- Dixon, M. J., & Coles, S. G. (1997). Modelling association football scores and inefficiencies
  in the football betting market. _JRSS C_ 46:265–280. https://doi.org/10.1111/1467-9876.00065
- Ebtekar, A., & Liu, P. (2021). Elo-MMR: a rating system for massive multiplayer competitions.
  _The Web Conference (WWW '21)_, 1772–1784. https://doi.org/10.1145/3442381.3450091
- Edwards, R. Edo historical chess ratings. http://www.edochess.ca (web)
- Elo, A. E. (1978). _The Rating of Chessplayers, Past and Present_. Arco. (book)
- FIDE (2024). FIDE Rating Regulations, applied from 1 March 2024.
  https://handbook.fide.com/chapter/B022024 (web)
- FIDE news (13 November 2026). Faster 60- and 45-minute time controls now eligible for ratings
  and norms. https://www.fide.com/faster-60-and-45-minute-time-controls-now-eligible-for-ratings-and-norms-federations-to-review-changes/ (web)
- FIDE news (2 January 2024). New FIDE rating and title regulations come into effect.
  https://www.fide.com/new-fide-rating-and-title-regulations-come-into-effect/ (web)
- FIFA (2018). Revision of the FIFA/Coca-Cola World Ranking (the SUM method with importance
  factors, from August 2018). (web)
- FiveThirtyEight. How our NFL predictions work.
  https://fivethirtyeight.com/methodology/how-our-nfl-predictions-work/ (web)
- Gelman, A., Carlin, J. B., Stern, H. S., Dunson, D. B., Vehtari, A., & Rubin, D. B. (2013).
  _Bayesian Data Analysis_, 3rd ed. CRC. (book)
- Gilovich, T., Vallone, R., & Tversky, A. (1985). The hot hand in basketball: on the
  misperception of random sequences. _Cognitive Psychology_ 17(3):295–314.
  https://doi.org/10.1016/0010-0285(85)90010-6
- Glickman, M. E. (1995). A comprehensive guide to chess ratings. _American Chess Journal_
  3:59–102. http://www.glicko.net/research/acjpaper.pdf
- Glickman, M. E. (1999). Parameter estimation in large dynamic paired comparison experiments.
  _JRSS C_ 48(3):377–394. https://doi.org/10.1111/1467-9876.00159
- Glickman, M. E. (2001). Dynamic paired comparison models with stochastic variances. _Journal of
  Applied Statistics_ 28(6):673–689. https://doi.org/10.1080/02664760120059219
- Glickman, M. E., & Hennessy, J. (2015). A stochastic rank ordered logit model for rating
  multi-competitor games and sports. _Journal of Quantitative Analysis in Sports_ 11(3):131–144.
  https://doi.org/10.1515/jqas-2015-0012
- Glickman, M. E., & Jones, A. C. (1999). Rating the chess rating system. _Chance_ 12(2):21–28.
  http://www.glicko.net/research.html (no DOI found)
- Gneiting, T., & Raftery, A. E. (2007). Strictly proper scoring rules, prediction, and
  estimation. _JASA_ 102:359–378. https://doi.org/10.1198/016214506000001437
- Gramacy, R. B., Jensen, S. T., & Taddy, M. (2013). Estimating player contribution in hockey
  with regularized logistic regression. _Journal of Quantitative Analysis in Sports_ 9(1):97–111.
  https://doi.org/10.1515/jqas-2012-0001
- Guiver, J., & Snelson, E. (2009). Bayesian inference for Plackett–Luce ranking models.
  _ICML 2009_, 377–384. https://doi.org/10.1145/1553374.1553423
- Herbrich, R., Minka, T., & Graepel, T. (2006). TrueSkill: a Bayesian skill rating system.
  _NeurIPS 19_. https://papers.nips.cc/paper/2006/hash/f44ee263952e65b3610b8ba51229d1f9-Abstract.html
- Hodge, V. J., Devlin, S., Sephton, N., Block, F., Cowling, P. I., & Drachen, A. (2021). Win
  prediction in multiplayer esports: live professional match prediction. _IEEE Transactions on
  Games_ 13(4):368–379. https://doi.org/10.1109/TG.2019.2948469
- Hunter, D. R. (2004). MM algorithms for generalized Bradley–Terry models. _Annals of
  Statistics_ 32:384–406. https://doi.org/10.1214/aos/1079120141
- Hvattum, L. M., & Arntzen, H. (2010). Using ELO ratings for match result prediction in
  association football. _International Journal of Forecasting_ 26(3):460–470.
  https://doi.org/10.1016/j.ijforecast.2009.10.002
- Hvattum, L. M. (2019). A comprehensive review of plus-minus ratings for evaluating individual
  players in team sports. _International Journal of Computer Science in Sport_ 18(1):1–23.
  https://doi.org/10.2478/ijcss-2019-0001
- Kharrat, T., McHale, I. G., & López Peña, J. (2020). Plus–minus player ratings for soccer.
  _European Journal of Operational Research_ 283(2):726–736. https://doi.org/10.1016/j.ejor.2019.11.026
- Kiming (2026). Player ratings research. docs/research/PLAYER-RATINGS.md on the branch
  `t3/player-ratings-research`. (internal)
- Kleppmann, M. (2017). _Designing Data-Intensive Applications_. O'Reilly. Ch. 11–12. (book)
- Knorr-Held, L. (2000). Dynamic rating of sports teams. _The Statistician_ 49(2):261–276.
  https://doi.org/10.1111/1467-9884.00235
- Kovalchik, S. (2020). Extension of the Elo rating system to margin of victory. _International
  Journal of Forecasting_ 36(4):1329–1341. https://doi.org/10.1016/j.ijforecast.2020.01.006
- Künsch, H. R. (1989). The jackknife and the bootstrap for general stationary observations.
  _Annals of Statistics_ 17:1217–1241. https://doi.org/10.1214/aos/1176347265
- Landfried, G., & Mocskos, E. (2025). TrueSkill Through Time: reliable initial skill estimates
  and historical comparability with Julia, Python, and R. _Journal of Statistical Software_
  112(6). https://doi.org/10.18637/jss.v112.i06
- Lasek, J., Szlávik, Z., & Bhulai, S. (2013). The predictive power of ranking systems in
  association football. _International Journal of Applied Pattern Recognition_ 1(1):27–46.
  https://doi.org/10.1504/IJAPR.2013.052339
- Lopez, M. J., Matthews, G. J., & Baumer, B. S. (2018). How often does the best team win? A
  unified approach to understanding randomness in North American sport. _Annals of Applied
  Statistics_ 12(4):2483–2516. https://doi.org/10.1214/18-AOAS1165
- Luce, R. D. (1959). _Individual Choice Behavior_. Wiley. (book)
- Maymin, P. Z. (2021). Smart kills and worthless deaths: eSports analytics for League of
  Legends. _Journal of Quantitative Analysis in Sports_ 17(1):11–27. https://doi.org/10.1515/jqas-2019-0096
- Miller, J. B., & Sanjurjo, A. (2018). Surprised by the hot hand fallacy? A truth in the law of
  small numbers. _Econometrica_ 86(6):2019–2047. https://doi.org/10.3982/ECTA14943
- Minka, T., Cleven, R., & Zaykov, Y. (2018). TrueSkill 2: an improved Bayesian skill rating
  system. Microsoft Research, MSR-TR-2018-8. (report)
  https://www.microsoft.com/en-us/research/publication/trueskill-2-improved-bayesian-skill-rating-system/
- Niculescu-Mizil, A., & Caruana, R. (2005). Predicting good probabilities with supervised
  learning. _ICML 2005_, 625–632. https://doi.org/10.1145/1102351.1102430
- Plackett, R. L. (1975). The analysis of permutations. _JRSS C_ 24:193–202.
  https://doi.org/10.2307/2346567
- Platt, J. (1999). Probabilistic outputs for support vector machines and comparisons to
  regularized likelihood methods. _Advances in Large Margin Classifiers_, MIT Press. (book chapter)
- Regan, K. W., & Haworth, G. M. (2011). Intrinsic chess ratings. _AAAI-11_, 834–839.
  https://doi.org/10.1609/aaai.v25i1.7951
- Riot Games (2024). Dev diary: unveiling the Global Power Rankings.
  https://lolesports.com/news/dev-diary-unveiling-the-global-power-rankings (web)
- Sill, J. (2010). Improved NBA adjusted +/− using regularization and out-of-sample testing.
  _MIT Sloan Sports Analytics Conference_. (conference paper)
- Sismanis, Y. (2010). How I won the "Chess Ratings – Elo vs the Rest of the World" competition.
  arXiv:1012.4571. (preprint)
- Sonas, J. (2010). Chess ratings – Elo versus the Rest of the World (Kaggle competition).
  https://www.kaggle.com/c/chess (web)
- Sonas, J. (2005). Chessmetrics. http://www.chessmetrics.com (web)
- Sonas, J. (2024). Final report to FIDE's Qualification Commission, as of 11 January 2024.
  https://qc.fide.com/wp-content/uploads/2024/03/Sonas-Final-Report-as-of-11-JAN-2024.pdf (report)
- Sonas, J., Glickman, M. E., Miller, J. I., & Rischard, M. (2017). Universal Rating System.
  https://universalrating.com; Grand Chess Tour announcement:
  https://grandchesstour.org/news/grand-chess-tour-introduces-innovative-universal-rating-system/ (web)
- Szczecinski, L., & Roatis, I.-I. (2022). FIFA ranking: evaluation and path forward. _Journal of
  Sports Analytics_ 8(4):231–250. https://doi.org/10.3233/JSA-200619
- Szczecinski, L., & Tihon, R. (2023). Simplified Kalman filter for online rating: one-fits-all
  approach. _Journal of Quantitative Analysis in Sports_ 19(4):295–315.
  https://doi.org/10.1515/jqas-2021-0061
- Tierney, L., & Kadane, J. B. (1986). Accurate approximations for posterior moments and
  marginal densities. _JASA_ 81(393):82–86. https://doi.org/10.1080/01621459.1986.10478240
- Valve (2025–2026). Counter-Strike Regional Standings, model and data.
  https://github.com/ValveSoftware/counter-strike_regional_standings (web)
- Weng, R. C., & Lin, C.-J. (2011). A Bayesian approximation method for online ranking. _JMLR_
  12:267–300. https://jmlr.org/papers/v12/weng11a.html
- World Football Elo Ratings. https://www.eloratings.net (web)
- Xenopoulos, P., Doraiswamy, H., & Silva, C. (2020). Valuing player actions in Counter-Strike:
  Global Offensive. _IEEE International Conference on Big Data 2020_, 1283–1292.
  https://doi.org/10.1109/BigData50022.2020.9378154
- Zermelo, E. (1929). Die Berechnung der Turnier-Ergebnisse als ein Maximumproblem der
  Wahrscheinlichkeitsrechnung. _Mathematische Zeitschrift_ 29:436–460.
  https://doi.org/10.1007/BF01180541
