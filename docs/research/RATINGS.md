# Kiming's ratings and chances: a study

Status: research done, model implemented in `packages/domain/src/predict/`, not yet wired into
the store or the pages (§10 lists the exact changes). Written 2026-11-30.

Everything below can be reproduced from Kiming's own data with the scripts in
`scripts/research/ratings/` (§3.5). Every number in the tables comes from those scripts; none
was typed in by hand.

## 0. In short

**Why the owner saw a chance to win on only one match.** The match page shows "Chance to win"
only before a match between two teams, and only when _both_ teams' Glicko-2 deviations are
under 110 and both played within 180 days (`match.tsx` `Chance`, `rating.ts` `confident`).
Over the test window that gate let through 67% of CS2 series, 66% of League and 32% of Rocket
League (§5). Most matches the owner looked at had a team the old ratings were not sure of.
Those were also the matches where the old chances were least accurate: Rocket League's
calibration error inside the gate was 0.133.

**Why T1 Academy was first in League.** The old ratings are Glicko-2 on whole series. Glicko
knows nothing of leagues: every team starts at 1500, and a team's rating only says how it did
against the teams it met. League's teams fall into pools that rarely meet (§4.9). LCK
Challengers, T1 Academy's league, is a pool of 14 teams that played 6% of its series outside
itself in the last year. T1 Academy won most of its games inside that pool, so it rose to 1939,
above Gen.G (1864), whose league is far stronger. Nothing in the model could tell the two
pools apart. The same happened to Frites (LFL division 2), Solary and Galions (LFL), Partizan
Sangal and others. See §6.3 for the full table and the fix.

**What changes.** Kiming's own rating becomes a _Bradley–Terry model of every map_, fitted
afresh every day to two years of results. Older maps count for less (half-life 120 days). Each
team's strength is pulled towards where the teams of its usual tier stand, and each side's
strength includes the players who played (§4–§7).

On a test window the model had never been tuned on (2026-03-01 to 2026-11-29), it beats the
current ratings in every game:

| Game          | Series | Log-loss now (M0) | Log-loss new | Difference [95% CI]        | Accuracy now → new |
| ------------- | -----: | ----------------: | -----------: | -------------------------- | -----------------: |
| CS2           | 11,703 |            0.6410 |       0.6149 | −0.0261 [−0.0300, −0.0218] |      63.2% → 65.6% |
| League        |  3,083 |            0.6168 |       0.5781 | −0.0387 [−0.0515, −0.0269] |      66.1% → 69.5% |
| Rocket League |    282 |            0.6019 |       0.5527 | −0.0492 [−0.0646, −0.0326] |      66.7% → 73.8% |

The new chances are calibrated even for teams Kiming knows little about. A chance can be shown
for 99% of CS2 and League series and 89% of Rocket League series, instead of 67%, 66% and 32%
today. It comes with a plain "rough" mark where the teams are not well known, and "too little
known" for the rest, where the backtest found the chances unreliable (§5). The League table's top ten becomes Gen.G, Bilibili Gaming,
Hanwha Life, T1, Dplus KIA, G2, Invictus, BNK FEARX, Karmine Corp and Top Esports. T1 Academy
moves to 27th.

**Chess.** Kiming should not re-rate chess players from the month of games it holds; FIDE's
ratings are better. What FIDE's ratings lack is the draw. A Davidson draw model fitted to
Kiming's games gives win, draw and loss chances, with draws more likely between stronger players
and less likely in faster games. It cuts the 3-way log-loss from 1.083 (FIDE's expected score
with one draw rate for all) to 0.930 on held-out games (§8).

**Trackmania** has 10 cups in the data, too few to fit or test anything (§11).

**Form**, meaning recent results against expectation, predicts nothing once the new strength is
known (§9.2). It can be shown as a description of a season, never as a reason a team will win.

**Naming.** The League and Rocket League tables are called "World ranking" in the app. They are
Kiming's estimate, not an official ranking. Call them **"Kiming rating"**, with the official
rankings (Valve's, FIDE's, RLCS points, league standings) as their own tabs beside it (§10.4).

## 1. What was asked

The owner, 2026-11-29: why a prediction appeared once and only for one match; research, rigour,
"the way we calculate rating, the way we rate stuff, predict, calculate, all the information we
have"; power ratings, season performance, player ratings; T1 Academy first in the world as a
concrete failure; Kiming's own rating for every game beside the official ones; statistics and
charts the study supports. Constraints: no paid data, never invent data, no new libraries (all
maths here is written out in TypeScript).

## 2. Methods in the literature, and what each assumes

### 2.1 Elo

Elo (1978) gives each competitor one number. After a game both move by K × (result − expected),
with the expectation a logistic function of the difference. It assumes strength changes slowly
and that K is right for everyone. It keeps no measure of how sure a rating is, so a newcomer and
a veteran with the same number are treated alike. FiveThirtyEight's sports Elo
([methodology](https://fivethirtyeight.com/methodology/how-our-nfl-predictions-work/)) adds a
margin-of-victory multiplier, ln(margin + 1) × 2.2 / (0.001 × Elo gap + 2.2), which damps the
autocorrelation that a plain margin term causes. It also regresses ratings towards the mean
between seasons.

### 2.2 Glicko and Glicko-2

Glickman (1999, ["Parameter estimation in large dynamic paired comparison
experiments"](http://www.glicko.net/research/glicko.pdf)) gives each rating a deviation (how sure)
that shrinks with games and grows with time away. Glicko-2
([Glickman 2012](http://www.glicko.net/glicko/glicko2.pdf)) adds a volatility. Games are grouped
into rating periods and all of a period's games are rated against the ratings as they stood at
its start. Glicko-2 assumes a rating period holds "at least 10–15 games" per player and that
results are only win, draw or loss. It is a _filter_: it carries a rating forward and never
revisits a past result. This is what Kiming runs today (`rating.ts`), with one series as one game
and a calendar week as a period.

### 2.3 Bradley–Terry

Zermelo (1929) and Bradley & Terry (1952): each side has a strength θ, and it beats the other
with chance 1/(1 + e^−(θa − θb)). Fitting all strengths at once to all results by maximum
likelihood, with a normal prior (ridge) so that every team has a finite strength, is a logistic
regression (Agresti 2013, ch. 11). Two additions make it a rating over time:

- **Time weights.** Each result is weighted by how long ago it was played. Dixon & Coles (1997,
  ["Modelling association football scores and inefficiencies in the football betting
  market"](https://doi.org/10.1111/1467-9876.00065)) weight by e^(−ξ·age) for the same reason.
- **A hierarchy.** Each team's strength is drawn from the distribution of its league or tier,
  whose middle is fitted with it: empirical Bayes (Gelman et al. 2013, _Bayesian Data Analysis_,
  ch. 5; Glickman 1999 §5 rates groups the same way).

A fit of this kind is a _smoother_: a later result corrects the reading of earlier ones. That is
what TrueSkill Through Time (Dangauthier, Herbrich, Minka & Graepel 2007,
[NeurIPS](https://papers.nips.cc/paper/2007/hash/9f53d83ec0691550f7d2507d57f4f5a2-Abstract.html))
adds to TrueSkill, and why it beats it.

### 2.4 TrueSkill

Herbrich, Minka & Graepel (2006,
[NeurIPS](https://papers.nips.cc/paper/2006/hash/f44ee263952e65b3610b8ba51229d1f9-Abstract.html)):
Bayesian ratings for players in teams, a team's performance being the sum of its players'. It
assumes team strength is additive in players and is a filter like Glicko. Kiming's player parts
(§4.7) take the same view of a team, inside a Bradley–Terry smoother.

### 2.5 Draws: Davidson

Davidson (1970, "On extending the Bradley–Terry model to accommodate ties", _JASA_ 65:317–328)
gives a draw its own share. With π the strengths, P(win) = πa/(πa + πb + ν√(πaπb)) and
P(draw) = ν√(πaπb)/(…). It assumes the draw share depends only on ν, which §8 lets vary with the
players' level and the time control.

### 2.6 Fields: Plackett–Luce

Plackett (1975) and Luce (1959): a finishing order is drawn by picking the winner with chance
proportional to strength, then the next from those left, and so on. Hunter's MM algorithm (2004,
["MM algorithms for generalized Bradley–Terry models"](https://doi.org/10.1214/aos/1079120141))
fits it. This is the model for Trackmania's cups (§11).

### 2.7 Scoring forecasts

Proper scoring rules, log-loss and the Brier score, reward honest probabilities (Gneiting &
Raftery 2007, ["Strictly proper scoring rules, prediction, and
estimation"](https://doi.org/10.1198/016214506000001437)). Calibration is read from reliability
diagrams (Murphy & Winkler 1977). Platt scaling (Platt 1999) recalibrates a forecast by
stretching its log-odds. Results within a week share events, so uncertainty is estimated by a
block bootstrap over weeks (Künsch 1989, ["The jackknife and the bootstrap for general stationary
observations"](https://doi.org/10.1214/aos/1176347265)).

### 2.8 Strength of schedule

Massey (1997, "Statistical models applied to the rating of sports teams") and Sagarin's ratings
measure strength of schedule as the average strength of the opponents faced, and a season
against expectation as wins less the sum of the chances.

## 3. Data and protocol

The protocol was fixed before any model was run. Where it later changed, §6.4 says so.

### 3.1 Data

- **Results** (Kiming's `results` table): every finished series of CS2, League and Rocket League
  that PandaScore's free plan lists, all tiers, from 2024-11-28 to 2026-11-29. Each row has the
  two teams, the winner, the series score in maps and the event's tier (S–D). It has no event id,
  no stage, no map names, no LAN/online and no region.
- **Line-ups** (Kiming's `lineups` table): who PandaScore lists for each team at each event, as a
  span of days, 16,096 rows. Both sides' line-ups are known for 85% of CS2 series, 78% of League
  and 76% of Rocket League.
- **Chess**: the snapshot served at `/data/world.json` on 2026-11-29: 4,225 finished games with
  both players' FIDE ratings and who had White, from 42 events (2026-10-27 to 2026-11-30).

Both tables were read once each from the production deployment with `npx convex data`, a page of
4,000 rows at a time: about 18 MB, less than one day of the existing daily recompute. The
snapshot was fetched once. All work after that was offline.

| Game          | Series | Teams | Warm-up (to 2025-06-01) | Tuning window | Test window | Best of 1 / 3 / 5 / 7 / 2 (drawn) |
| ------------- | -----: | ----: | ----------------------: | ------------: | ----------: | --------------------------------- |
| CS2           | 29,372 | 1,779 |                   7,303 |        10,366 |      11,703 | 6,294 / 22,868 / 210 / – / –      |
| League        |  8,235 |   541 |                   2,588 |         2,550 |       3,097 | 2,742 / 4,093 / 1,374 / – / 26    |
| Rocket League |  1,405 |   261 |                     712 |           411 |         282 | – / 160 / 735 / 446 / 64          |

### 3.2 Walk-forward

The models go day by day. Each day's series are forecast from every result of the days before.
That is what the site can show, since the ratings are worked out once a day. Every model sees
the same results in the same order. The windows:

- **Warm-up**, before 2025-06-01: results teach the models; nothing is scored.
- **Tuning**, 2025-06-01 to 2026-02-28: every variant is scored here, and settings are chosen
  here only.
- **Test**, 2026-03-01 to 2026-11-29: looked at for the chosen models (§6.4 says when).

A series is scored when it has a winner. Drawn best-of-twos (90 in all) are fed to the models
but not scored.

### 3.3 Measures

- **Log-loss**, −ln of the chance given to what happened. Primary; a coin toss scores 0.693.
- **Brier score**, squared error.
- **Accuracy**: share won by the favourite.
- **ECE**: expected calibration error, the average gap between said and seen over ten bins.
- **Reliability tables**: for each band of the favourite's chance, how often the favourite won.
- **Coverage**: the share of series a chance would be shown for.

Differences between two models are paired on the same series. Their 95% intervals come from a
block bootstrap over calendar weeks (2,000 resamples, seeded, `metrics.ts`). One model's own
interval is computed the same way.

### 3.4 Face validity

The top of each game's table is compared with outside references:

- **CS2**: Valve's ranking of 2026-11-02 (rank correlation over its top 30).
- **League**: the results of Worlds 2026.
- **Rocket League**: the RLCS 2026 World Championship. These two are read from tier-S series in
  the last 120 days.

Any disagreement is explained (§6.3).

### 3.5 Reproducing

```sh
# once: copies of the two tables and the snapshot, in .local/ux/ratings (never committed)
#   results.jsonl and lineups.jsonl: `npx convex data results|lineups --format jsonl` against
#   production, paged (the CLI stops at 8,191 rows a call); world.json: GET /data/world.json
node scripts/research/ratings/check.ts                 # M0 stand-in equals rating.ts exactly
node scripts/research/ratings/run.ts tune              # §4: every variant on the tuning window
node scripts/research/ratings/run.ts tune "S:h=120,sd=1,tier=1,p=2"   # one strengths variant
node scripts/research/ratings/run.ts rows "M0 production" "S:h=120,sd=1,tier=1,p=2"
node scripts/research/ratings/run.ts report "M0 production" … "S:h=120,sd=1,tier=1,p=2"
node scripts/research/ratings/run.ts inspect "M0 production" lol      # one model, cut every way
node scripts/research/ratings/faces.ts [game]          # §6.3 tables, pools, Valve correlation
node scripts/research/ratings/chess.ts                 # §8
```

Strengths variants are named by their settings:

- `h`: half-life in days.
- `sd`: spread of a team's own part.
- `tier=1`: tier middles on.
- `p`: spread of a player's part.
- `w`: tier weights, e.g. `w=c.75d.5`.

A full strengths run with players takes about 40 s per game on this machine.

**M0 is the site's model, exactly.** `check.ts` rebuilds the site's ratings with `rating.ts`'s own
`rate` on three days and compares them with the study's day-by-day stand-in. The worst gap in
rating or deviation is 0 on all 541 League teams. An earlier version of the stand-in counted a
team's idle weeks twice; this check found it.

## 4. Experiments (tuning window)

Log-loss on the tuning window, CS2 / League / Rocket League (n = 10,366 / 2,544 / 380). Lower is
better; at these sample sizes a difference of about 0.002 / 0.008 / 0.02 is noise (§6
intervals).

| Model                                                                        | CS2    | League | RL     |
| ---------------------------------------------------------------------------- | ------ | ------ | ------ |
| **M0**: Glicko-2 on series, weekly, chance from `winChance` (the site today) | 0.6460 | 0.6693 | 0.5684 |
| Glicko-2 on series, chance averaged over both deviations                     | 0.6452 | 0.6667 | 0.5698 |
| Glicko-2 on maps, weekly, best-of conversion                                 | 0.6396 | 0.6782 | 0.5718 |
| … periods of 1 day                                                           | 0.6367 | 0.6569 | 0.5506 |
| … periods of 3 days                                                          | 0.6358 | 0.6699 | 0.5636 |
| … periods of 14 days                                                         | 0.6456 | 0.6830 | 0.5760 |
| … periods of 28 days                                                         | 0.6497 | 0.6849 | 0.5772 |
| … τ from 0.2 to 1.2 (any)                                                    | 0.6396 | 0.6782 | 0.5717 |
| … newcomer deviation 150 (not 350)                                           | 0.6420 | 0.6527 | 0.5493 |
| … newcomer deviation 250                                                     | 0.6403 | 0.6653 | 0.5602 |
| … newcomer starts at its tier's level, deviation 350                         | 0.6405 | 0.6935 | 0.5787 |
| … newcomer starts at its tier's level, deviation 200                         | 0.6400 | 0.6639 | 0.5589 |
| … tier weights 1 / 1 / 1 / 0.75 / 0.5 (S A B C D)                            | 0.6397 | 0.6728 | 0.5654 |
| … tier weights 1 / 1 / 0.75 / 0.5 / 0.25                                     | 0.6446 | 0.6682 | 0.5619 |
| … tier start + roster carry-over (§4.7)                                      | 0.6318 | 0.6719 | 0.5367 |
| Elo on series, K = 32                                                        | 0.6519 | 0.6478 | 0.5733 |
| Elo on series, FiveThirtyEight margin of victory, K = 48                     | 0.6469 | 0.6480 | 0.5505 |
| Elo on maps, K = 16, best-of conversion                                      | 0.6480 | 0.6487 | 0.5398 |
| **Strengths** (Bradley–Terry on maps), half-life 120 d, team spread 2        | 0.6243 | 0.6267 | 0.5353 |
| … with tier middles                                                          | 0.6229 | 0.6164 | 0.5405 |
| … with tier middles and players, team 2 / player 1                           | 0.6185 | 0.6094 | 0.5353 |
| … with tier middles and players, team 1.5 / player 2                         | 0.6205 | 0.6078 | 0.5254 |
| **… with tier middles and players, team 1 / player 2 (chosen)**              | 0.6203 | 0.6096 | 0.5173 |
| … with tier middles and players, team 0.75 / player 2.5                      | 0.6229 | 0.6125 | 0.5103 |
| … with tier middles and players, team 1 / player 3                           | 0.6257 | 0.6131 | 0.5137 |

### 4.1 Where the old ratings go wrong

`run.ts inspect "M0 production" lol` showed what the table above only hints at. On League, M0
was barely better than a coin, and **overconfident at every level**: said 77% → won 66%, said
92% → won 80%. It was worst for the teams it was surest of (log-loss 0.677 inside its own gate
against 0.660 outside).

The worst misses pointed at two causes:

- **One team id, several squads.** PandaScore files LCK Challengers and KeSPA Cup matches under
  the main team's id. Gen.G's line-up for 2025-12-06 to 2025-12-14 shows three academy players.
  Its 2026-07-20 to 2026-08-18 line-up lists ten players. So "Hanwha Life 95% vs DN SOOPers"
  was an academy side losing, and every such result moved the main team's rating.
- **Pools that rarely meet.** See §4.9.

Month by month, M0's League log-loss rises to 0.75–0.78 in every off-season (October to
December), when these mixed events are played.

### 4.2 Maps or series (margin of victory)

Rating each map as a game uses the margin (2–0 against 2–1) the way a margin-of-victory term
does, but with a model behind it. The chance of a series then follows from the chance of a map
and the series' length: a team that wins 60% of maps wins 64.8% of best of threes and 68.3% of
best of fives (`series.ts`). The series' length is known before it is played (`Match.bestOf`);
in the results it is read from the score.

On Glicko-2 alone, maps helped CS2 and hurt League. On Bradley–Terry, maps are part of the best
model everywhere. The test-window reliability tables (§6.2) show the best-of conversion holds:
the new chances are not overconfident in best of threes or fives.

The chance of a map is averaged over how unsure both strengths are _before_ it is carried
through the series' length. This is a proper predictive average, not the g(φ) shortcut that
`winChance` uses (`forecast.ts`, Simpson's rule over ±6 deviations).

### 4.3 Tier weights

Counting lower tiers' results for less (as a smaller K would) did not help any model. The tier
middles of §4.6 do the job better: they let a lower-tier result count fully, but against a
lower baseline.

### 4.4 Period length and τ

For Glicko-2, shorter periods help: 1–3 days beat a week, and two or four weeks are worse. τ
makes no difference anywhere from 0.2 to 1.2. With 1–5 series a week per team, the volatility
step has too little to work on. For the strengths, the half-life plays the same role (table
below, team spread × half-life, with tier middles and no players):

| Half-life | sd 1                     | sd 1.5                   | sd 2                     | sd 3                     |
| --------- | ------------------------ | ------------------------ | ------------------------ | ------------------------ |
| 45 d      | 0.6286 / 0.6186 / 0.5655 | 0.6260 / 0.6132 / 0.5604 | 0.6258 / 0.6115 / 0.5594 | 0.6293 / 0.6113 / 0.5603 |
| 60 d      | 0.6257 / 0.6148 / 0.5603 | 0.6237 / 0.6108 / 0.5545 | 0.6236 / 0.6099 / 0.5529 | 0.6275 / 0.6143 / 0.5536 |
| 90 d      | 0.6242 / 0.6145 / 0.5485 | 0.6226 / 0.6127 / 0.5443 | 0.6227 / 0.6126 / 0.5437 | 0.6266 / 0.6192 / 0.5459 |
| 120 d     | 0.6240 / 0.6167 / 0.5436 | 0.6228 / 0.6160 / 0.5404 | 0.6229 / 0.6165 / 0.5405 | 0.6272 / 0.6241 / 0.5438 |
| 180 d     | 0.6244 / 0.6213 / 0.5385 | 0.6235 / 0.6216 / 0.5372 | 0.6238 / 0.6225 / 0.5385 | 0.6281 / 0.6317 / 0.5432 |
| 270 d     | 0.6252 / 0.6260 / 0.5377 | 0.6245 / 0.6270 / 0.5375 | 0.6249 / 0.6281 / 0.5394 | 0.6292 / 0.6303 / 0.5449 |

The surface is flat around 90–120 days. League prefers shorter memory: rosters and metas change
between splits. Rocket League prefers longer, having fewer series. One setting for all three
games costs at most 0.002–0.006 against each game's own best, within noise. The study keeps one,
120 days, because it did best on average once players were added.

### 4.5 Bradley–Terry with forgetting

The batch fit beats every filter (Glicko-2, Elo) in every game, by 0.015–0.02 in CS2 and
0.03–0.05 in League. It reads the whole record at once, so a meeting between two regions' teams
in October also corrects how their regions' results of September read against each other.
Filters cannot do that.

The fit is a convex problem (logistic likelihood plus normal priors). `strength.ts` solves it by
Newton's method, with each step solved by conjugate gradients preconditioned by the diagonal
(Nocedal & Wright 2006, ch. 7), and an Armijo line search. A first version used a damped Jacobi
iteration. Its daily warm-started fits differed from a fresh fit by up to 5 points, because
Jacobi mixes slowly across weakly linked pools: exactly League's structure. The Newton version
lands on the same answer either way (a test checks this), and the tuning numbers did not change
(0.6229 / 0.6165 / 0.5405 against 0.6229 / 0.6164 / 0.5405).

### 4.6 Newcomers: tier middles

Glicko starts every newcomer at 1500 with deviation 350. In a game where most new teams are
tier-D sides, that is too high and too unsure. A newcomer deviation of 150 helped Glicko in
League and Rocket League. Starting newcomers at a running average of their tier helped only
with a small deviation, and hurt League with 350.

In the strengths model, each team's own part is pulled towards a **middle for its usual tier**:
the tier where most of its weighted maps were played. The five middles are fitted together with
the teams (an empirical-Bayes hierarchy, each middle itself pulled towards 0 as if by one more
team). This helped League most (0.6267 → 0.6164) and CS2 a little.

It is what fixes T1 Academy (§6.3). LCK CL is a tier-C league, so its teams are read against the
tier-C middle (1424 today), not against 1500 or Gen.G's tier-A middle (1711).

### 4.7 Rosters: players' parts

A side's strength is its team's own part plus the average of its players' parts, for the
players who played that day (PandaScore's event line-up, announced before the event). Players
carry their part when they move. This handles three things:

- a roster that moves to a new organisation, and so to a new PandaScore team id;
- an academy squad playing under the main team's id;
- a team that replaced most of its players.

A player's part is identified only by their moves. Five players who always played together
cannot be told apart from their team. How a strength splits between team and players is then
set by the two spreads. With team 2 / player 1, a line-up's average carried under 5% of a
team's strength in a made-up test (`predict.test.ts`). With team 1 / player 2 (chosen), it carries most of it. The player-heavy split
was as good on CS2 and League and clearly better on Rocket League, where whole rosters change
organisation most often.

A Glicko-2 version of the same idea, re-seating a team at its players' previous teams'
ratings when its line-up changes, helped CS2 and Rocket League but not League.

Player parts are **ratings of win impact**, read from who won, not from what a player did. They
are a different thing from `form.ts` (the other agent's player rating from game lines), and
the two should be shown as such (§9.3).

### 4.8 Recalibration

Platt scaling fitted on the tuning window stretched the log-odds by 0.89 (CS2), 0.99 (League)
and 1.18 (Rocket League). Applied to the test window it changed log-loss by −0.0006, 0.0000 and
+0.0026. The chosen model needs no recalibration, and none is applied.

### 4.9 Pools: how connected each game is

`faces.ts` splits each game's teams into pools by label propagation (Raghavan, Albert &
Kumara 2007) on the graph of who played whom in the last year:

- **CS2** is one giant pool: 769 teams, 2% of play outside it.
- **Rocket League** has one main pool (53 teams) and small regional ones.
- **League** splits into **28 pools of five or more teams**, most playing 5–15% of their series
  outside themselves. Examples: LCK CL 6%; the LPL/LDL pool 7%; LFL 24%.

That is why a filter that starts everyone at 1500 cannot compare League's pools, and why the tier
middles and the batch fit matter most there. League's top tier (S and A) did _not_ improve on
the test window (§6.2). Its teams are well connected through internationals, and both models do
equally well there.

## 5. When and how to show a chance

### 5.1 The gate

Test window. "Shown" is the share of series that would get a chance. The new model's gate is the
spread, √(deviation_a² + deviation_b²), in rating points.

| Game          | Gate                      | Shown | Log-loss of those shown | ECE of those shown |
| ------------- | ------------------------- | ----: | ----------------------: | -----------------: |
| CS2           | M0: both deviations < 110 | 66.7% |                  0.6354 |              0.015 |
| CS2           | new: spread < 160 (firm)  | 80.6% |                  0.6223 |              0.019 |
| CS2           | new: spread < 280 (shown) | 98.9% |                  0.6140 |              0.012 |
| League        | M0: both deviations < 110 | 66.1% |                  0.6209 |              0.030 |
| League        | new: spread < 160 (firm)  | 70.1% |                  0.5798 |              0.023 |
| League        | new: spread < 280 (shown) | 99.0% |                  0.5770 |              0.017 |
| Rocket League | M0: both deviations < 110 | 32.3% |                  0.6406 |              0.133 |
| Rocket League | new: spread < 160 (firm)  | 64.5% |                  0.5872 |              0.104 |
| Rocket League | new: spread < 280 (shown) | 89.0% |                  0.5445 |              0.078 |

Calibration of the new model by spread, all games together:

| Spread (points) |     n | Favourite's chance said | Favourite won | Log-loss |
| --------------- | ----: | ----------------------: | ------------: | -------: |
| 0–80            | 4,372 |                   65.3% |         63.3% |   0.6408 |
| 80–120          | 4,775 |                   68.3% |         66.8% |   0.6088 |
| 120–160         | 2,632 |                   69.6% |         69.2% |   0.5788 |
| 160–200         | 1,591 |                   68.7% |         70.3% |   0.5714 |
| 200–280         | 1,514 |                   66.4% |         68.8% |   0.5731 |
| 280 and more    |   184 |                   56.5% |         49.5% |   0.6854 |

The chances stay honest up to a spread of 280. An unsure forecast is already pulled towards
50%, which is what the deviations are for. Beyond 280 the favourite won less often than said.
Hence three states (`forecast.ts`):

- **firm** (spread < 160): the chance, as it is.
- **rough** (160 ≤ spread < 280, or a side away more than 180 days): the chance, marked
  "rough", with the reason ("Kiming has seen few matches of Team X").
- **unknown** (spread ≥ 280): no number; "too little known yet".

An interval around a chance of a single match says nothing a viewer can use. The chance already
includes the uncertainty. So the mark is a word, not a range. On a strength (a team's rating),
the deviation is shown as a range (§9.1).

### 5.2 The table's gate

A table needs a stricter gate than a chance. A team with five series and a run of upsets can
sit near the top with a large deviation: NIP.eStar was second in Rocket League with 5 series in
an early cut. `placesOf` places a team only when its deviation is under 75 and it played within
180 days. Today that places 44 League teams, and every top team of CS2 and Rocket League.

### 5.3 "How this is worked out" (for an info sheet)

> **Kiming rating.** Every map of every match Kiming knows of in the last two years counts:
> CS2, League of Legends and Rocket League, every tier. Each team gets a strength that best
> explains who won those maps; a map from last month counts more than one from last year (half
> as much after four months). Teams are measured against the level of the events they usually
> play, so a team that dominates a second division does not outrank the first division's best
> on that alone. Players carry their part of a strength with them when they change teams.
>
> **Chance to win.** From the two strengths: the chance to win one map, and from it the chance to
> win a best of one, three or five. When Kiming knows a team only from a few matches, the chance
> is drawn towards 50% and marked _rough_; when it knows too little, it says so instead of
> guessing.
>
> **How good is it?** Tested on every series from March to November 2026, before each was played:
> the favourite won 66% of CS2 series, 70% of League and 74% of Rocket League, and when Kiming
> said 70%, the favourite won about 70% of the time.
>
> This is Kiming's own estimate, not an official ranking.

## 6. Results on the test window

### 6.1 All models

Log-loss with its 95% interval; the difference against M0 is paired, with its interval.

| Game   | Model                                   | n      | Log-loss [95% CI]       | Δ vs M0 [95% CI]           | Brier  | Accuracy | ECE   |
| ------ | --------------------------------------- | ------ | ----------------------- | -------------------------- | ------ | -------- | ----- |
| CS2    | M0 (site today)                         | 11,703 | 0.6410 [0.6322, 0.6496] | –                          | 0.2249 | 63.2%    | 0.014 |
| CS2    | Glicko-2 on maps                        | 11,703 | 0.6362 [0.6264, 0.6461] | −0.0049 [−0.0072, −0.0024] | 0.2222 | 64.0%    | 0.022 |
| CS2    | Glicko-2, tier start, roster carry-over | 11,703 | 0.6279 [0.6192, 0.6366] | −0.0131 [−0.0176, −0.0087] | 0.2192 | 64.5%    | 0.007 |
| CS2    | Elo on maps, K 16                       | 11,703 | 0.6381 [0.6288, 0.6473] | −0.0029 [−0.0069, 0.0013]  | 0.2238 | 63.2%    | 0.004 |
| CS2    | Strengths                               | 11,703 | 0.6228 [0.6128, 0.6335] | −0.0182 [−0.0222, −0.0138] | 0.2166 | 65.1%    | 0.019 |
| CS2    | + tier middles                          | 11,703 | 0.6222 [0.6121, 0.6328] | −0.0188 [−0.0229, −0.0144] | 0.2163 | 65.1%    | 0.023 |
| CS2    | + players, team 2 / player 1            | 11,703 | 0.6174 [0.6075, 0.6280] | −0.0236 [−0.0274, −0.0191] | 0.2144 | 65.7%    | 0.018 |
| CS2    | **+ players, team 1 / player 2**        | 11,703 | 0.6149 [0.6053, 0.6249] | −0.0261 [−0.0300, −0.0218] | 0.2136 | 65.6%    | 0.013 |
| League | M0 (site today)                         | 3,083  | 0.6168 [0.5965, 0.6383] | –                          | 0.2134 | 66.1%    | 0.029 |
| League | Glicko-2 on maps                        | 3,083  | 0.6135 [0.5894, 0.6381] | −0.0033 [−0.0102, 0.0040]  | 0.2108 | 67.3%    | 0.041 |
| League | Glicko-2, tier start, roster carry-over | 3,083  | 0.6199 [0.5960, 0.6500] | 0.0031 [−0.0101, 0.0173]   | 0.2152 | 64.5%    | 0.035 |
| League | Elo on maps, K 16                       | 3,083  | 0.6107 [0.5938, 0.6281] | −0.0061 [−0.0164, 0.0041]  | 0.2110 | 66.6%    | 0.022 |
| League | Strengths                               | 3,083  | 0.5902 [0.5719, 0.6105] | −0.0266 [−0.0389, −0.0158] | 0.2021 | 69.3%    | 0.026 |
| League | + tier middles                          | 3,083  | 0.5848 [0.5670, 0.6034] | −0.0320 [−0.0468, −0.0192] | 0.1997 | 69.2%    | 0.031 |
| League | + players, team 2 / player 1            | 3,083  | 0.5777 [0.5608, 0.5947] | −0.0390 [−0.0533, −0.0264] | 0.1971 | 69.7%    | 0.027 |
| League | **+ players, team 1 / player 2**        | 3,083  | 0.5781 [0.5621, 0.5943] | −0.0387 [−0.0515, −0.0269] | 0.1977 | 69.5%    | 0.016 |
| RL     | M0 (site today)                         | 282    | 0.6019 [0.5536, 0.6472] | –                          | 0.2072 | 66.7%    | 0.065 |
| RL     | Glicko-2 on maps                        | 282    | 0.5981 [0.5438, 0.6544] | −0.0038 [−0.0177, 0.0110]  | 0.2053 | 67.9%    | 0.065 |
| RL     | Glicko-2, tier start, roster carry-over | 282    | 0.5499 [0.5021, 0.6001] | −0.0520 [−0.0708, −0.0323] | 0.1876 | 71.5%    | 0.059 |
| RL     | Elo on maps, K 16                       | 282    | 0.6048 [0.5439, 0.6704] | 0.0030 [−0.0418, 0.0482]   | 0.2042 | 69.3%    | 0.068 |
| RL     | Strengths                               | 282    | 0.5893 [0.5324, 0.6507] | −0.0125 [−0.0335, 0.0126]  | 0.2021 | 68.6%    | 0.081 |
| RL     | + tier middles                          | 282    | 0.5739 [0.5201, 0.6349] | −0.0280 [−0.0537, 0.0017]  | 0.1956 | 69.3%    | 0.075 |
| RL     | + players, team 2 / player 1            | 282    | 0.5653 [0.5185, 0.6139] | −0.0365 [−0.0545, −0.0194] | 0.1928 | 71.6%    | 0.060 |
| RL     | **+ players, team 1 / player 2**        | 282    | 0.5527 [0.5097, 0.5950] | −0.0492 [−0.0646, −0.0326] | 0.1881 | 73.8%    | 0.070 |

Ablation, reading down each game:

- **Strengths over Glicko/Elo:** the largest gain.
- **Tier middles:** small in CS2, clear in League and Rocket League.
- **Players:** a further 0.005–0.02.

### 6.2 Where it helps, and calibration

By tier and length (chosen model against M0, test window, Δ log-loss [95% CI]):

| Game          | Cut                    |                 n | Δ vs M0                               |
| ------------- | ---------------------- | ----------------: | ------------------------------------- |
| CS2           | tiers S and A          |               787 | −0.0140 [−0.0278, 0.0019]             |
| CS2           | tiers B to D           |            10,916 | −0.0270 [−0.0310, −0.0229]            |
| CS2           | a side with < 5 series |             2,175 | −0.0666 [−0.0802, −0.0519]            |
| League        | tiers S and A          |               778 | +0.0027 [−0.0156, 0.0216]             |
| League        | tiers B to D           |             2,305 | −0.0527 [−0.0668, −0.0400]            |
| League        | best of 1 / 3 / 5      | 697 / 1,797 / 589 | −0.036 / −0.038 / −0.043, all below 0 |
| Rocket League | tiers S and A          |               197 | −0.0446 [−0.0702, −0.0250]            |

The gain is largest where the old model was weakest: new teams and lower tiers. **For League's
top tier the two models are equal.** No claim is made that the new model predicts LCK or LPL
matches better. What it fixes is the comparison across leagues.

Reliability on the test window (favourite's chance said → won):

| Bin     | CS2 M0      | CS2 new     | League M0   | League new  |
| ------- | ----------- | ----------- | ----------- | ----------- |
| 50–60%  | 54.8 → 54.5 | 54.9 → 54.1 | 54.9 → 53.5 | 54.7 → 55.6 |
| 60–70%  | 64.7 → 64.6 | 64.8 → 63.8 | 65.0 → 62.8 | 64.8 → 66.1 |
| 70–80%  | 74.4 → 71.9 | 74.6 → 72.9 | 74.8 → 70.9 | 74.6 → 74.8 |
| 80–90%  | 84.0 → 78.5 | 84.3 → 82.1 | 84.8 → 80.4 | 84.6 → 85.5 |
| 90–100% | 92.5 → 88.7 | 93.4 → 91.2 | 92.9 → 86.9 | 93.7 → 93.2 |

The new model is also bolder where it is right. It gives 444 CS2 series a chance of 90% or more
(M0: 168), and it is better calibrated there. Rocket League's bins hold 28–93 series each and are
too small to read one by one; its ECE is 0.070 (M0 0.065).

### 6.3 Face validity

**League**, today (2026-11-29):

| #   | Site today (M0)     | Rating    | New                 | Strength  |
| --- | ------------------- | --------- | ------------------- | --------- |
| 1   | T1 Academy (LCK CL) | 1939 ± 65 | Gen.G               | 2047 ± 63 |
| 2   | Frites Esports Club | 1914 ± 85 | Bilibili Gaming     | 2018 ± 54 |
| 3   | Bilibili Gaming     | 1910 ± 61 | Hanwha Life Esports | 1986 ± 59 |
| 4   | Solary              | 1878 ± 63 | T1                  | 1976 ± 56 |
| 5   | Galions             | 1874 ± 61 | Dplus KIA           | 1909 ± 62 |
| 6   | Partizan Sangal     | 1869 ± 89 | G2 Esports          | 1887 ± 68 |
| 7   | Gen.G               | 1864 ± 63 | Invictus Gaming     | 1881 ± 64 |
| 8   | Misa Esports        | 1855 ± 84 | BNK FEARX           | 1862 ± 61 |
| 9   | Cupid Esports       | 1848 ± 99 | Karmine Corp        | 1860 ± 61 |
| 10  | NightBirds          | 1847 ± 73 | Top Esports         | 1859 ± 62 |

**Reference: tier-S series won in the last 120 days.** Bilibili 6–2, Karmine Corp 6–3, Gen.G
5–1, Invictus 4–2, T1 4–2, Dplus KIA 3–1, Top Esports 3–2. Every team with a winning tier-S
record is in the new top ten.

T1 Academy is now 27th (1751 ± 66). Frites, Partizan Sangal, Cupid and NightBirds are not placed
(deviation over 75: too little play against the rest). Solary and Galions, the LFL's best, are
15th and 16th. That is plausible for the strongest of Europe's second-tier leagues, but it rests
on few LFL-against-LEC meetings. More history would firm it up or bring it down (§13).

**CS2.** The new top ten is Vitality, MOUZ, Spirit, FURIA, FUT, Falcons, Natus Vincere, Aurora,
TheMongolz and BetBoom.

- **Against Valve's ranking (2026-11-02):** rank correlation over Valve's top 30 is 0.44 (M0:
  0.38). Five of Valve's top ten are in both models' top tens.
- **Valve's ranking is a different measure:** prize money, opponents' standing and LAN wins over
  six months, with recency weighting. Correlation in the 0.4–0.5 range is what two honest
  measures of different things give.
- **The disagreements:** Legacy, Nemiga and 1win rank higher with Valve. Natus Vincere and
  TheMongolz rank higher here, on maps won against strong opponents.
- **Reference: tier-S series won in the last 120 days.** FURIA 10–4, MOUZ 10–4, Spirit 9–2,
  Natus Vincere 9–4, FUT 8–3, TheMongolz 8–4: all six are in the new top nine.

**Rocket League.** The new order is Falcons, Vitality, Gentle Mates, Karmine Corp, Spacestation,
Shopify Rebellion, FUT, NRG and NIP. Reference, tier-S in the last 120 days: Falcons 14–1,
Spacestation 9–4, Karmine Corp 7–4, Virtus.pro 5–2. Virtus.pro is not placed. It has 28
series in two years, and its deviation (70 at its last series) passed 75 in the 70 days since.
Kiming's Rocket League results end on 2026-09-20, the last that PandaScore lists. M0 also had
Falcons and Karmine Corp first, but placed far fewer teams.

### 6.4 Deviations from the protocol

Two, both in the open:

1. **The test window was looked at twice.** The first look was for the model with team 2 /
   player 1. After it, a solver error was found (§4.5) and the player spreads were re-examined on
   the _tuning_ window. Team 1 / player 2 was chosen there, because it was as good on CS2 and
   League, better on Rocket League, and structurally right (§4.7). Both are reported above. The
   choice did not depend on the second look, and either would be an improvement of the same size
   over M0.
2. **The half-life grid was run with the first (Jacobi) solver.** The one setting re-run with the
   Newton solver gave the same numbers to four decimals (§4.5).

## 7. What is implemented

`packages/domain/src/predict/` (exported as `@bearing/domain/predict`):

| File          | What                                                                                                                                       | Sections             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| `strength.ts` | `Strengths` (add results, `fit(now)`, `strength`, `playerStrengths`, `forecast`), `strengthsOf`, `placesOf`, `historyOf`, `STRENGTH_MODEL` | §4.5–4.7, §5.2, §9.1 |
| `forecast.ts` | `forecastOf(a, b, bestOf)` → win / draw / loss, `map`, `spread`, `firm`, `shown`; `overStrength`; `FIRM`, `UNKNOWN`, `RECENT`              | §4.2, §5             |
| `series.ts`   | `seriesOutcome`, `seriesChance`, `bestOfScore`                                                                                             | §4.2                 |
| `chess.ts`    | `chessOutcome(white, black, speed)`, `CHESS_MODEL`, `speedOf`                                                                              | §8                   |
| `season.ts`   | `seasonOf(series, history)`: played, won, expected, surplus, noise, notable, schedule, peak                                                | §9                   |
| `index.ts`    | re-exports, and `rateByStrength(game, results, now)` → rows in `rating.ts`'s `Rated` shape (volatility 0, rank for settled teams)          | §10                  |

`STRENGTH_MODEL`:

| Setting      | Value    | What it means                                                       |
| ------------ | -------- | ------------------------------------------------------------------- |
| `halfLife`   | 120 days | a map counts half after 120 days, a quarter after 240               |
| `teamSd`     | 1        | a team's own part stays within about ±174 points of its tier middle |
| `playerSd`   | 2        | a player's part, averaged over a line-up of five                    |
| `tierPrior`  | on       | middles fitted per tier                                             |
| `tierWeight` | none     | §4.3                                                                |
| `firm`       | 160      | §5.1                                                                |
| `recent`     | 180 days | §5.1                                                                |

Tests: `packages/domain/tests/predict.test.ts` (21 tests).

- best-of maths by hand;
- symmetry of chances;
- recovery of made-up strengths;
- no peeking past the fit's moment;
- warm and cold fits agree;
- tier middles for newcomers;
- line-ups carrying strength;
- the table's gate;
- history points as known then;
- the store's row shape;
- chess and season sums.

Research code (not shipped): `scripts/research/ratings/` holds the data loader, measures,
walk-forward runner, the Glicko-2 research ladder (`ladder.ts`, `glicko.ts`, with weighted games
and seating), Elo, the Glicko roster variant, `faces.ts`, `chess.ts` and `check.ts`.

`rating.ts` is unchanged.

**Cost in production** (this machine, Node 26):

| Game          | Cold fit of two years, with players | A year of weekly history from scratch |
| ------------- | ----------------------------------: | ------------------------------------: |
| CS2           |                               1.1 s |                                  42 s |
| League        |                               0.5 s |                                  12 s |
| Rocket League |                              0.07 s |                                 0.5 s |

Memory is under 140 MB. The daily recompute stays one action per game. History is best kept
incrementally: one new point a week per team (§10.2).

## 8. Chess

### 8.1 Kiming's rating for chess

The data is one month: 4,225 games, about 2.6 per player. Re-rating players from that would be
far worse than FIDE's ratings, which rest on years of games. **Kiming's chess rating should
start as the FIDE rating and be updated by the games Kiming sees.** That is the same
Bradley–Terry–Davidson fit, with each player's prior centred on their FIDE rating instead of a
tier middle. With the Lichess broadcast archive (1.3 million games since 2020, CC BY-SA 4.0,
see HISTORY-PLAN.md) this becomes testable and worthwhile. With one month it is not, and it is
not implemented.

### 8.2 The chance of a game

Fitted on the first half of the games by date (2,112), scored on the second (2,113). The interval
is a block bootstrap over events.

| Model                                                          | 3-way log-loss | 3-way Brier | Most likely result right | Δ vs C0 [95% CI]           |
| -------------------------------------------------------------- | -------------: | ----------: | -----------------------: | -------------------------- |
| Uniform (⅓ each)                                               |         1.0986 |      0.6667 |                    35.5% | +0.0160 [−0.0806, 0.1034]  |
| C0: FIDE expected score with one draw rate (32.9%)             |         1.0826 |      0.5791 |                    47.9% | –                          |
| C1: Davidson, one ν                                            |         0.9646 |      0.5785 |                    54.3% | −0.1181 [−0.2045, −0.0422] |
| C2: Davidson, White's edge, ν by level and speed, fitted scale |         0.9297 |      0.5556 |                    56.6% | −0.1529 [−0.2418, −0.0754] |
| C2 rounded, as in `chess.ts`                                   |         0.9424 |      0.5612 |                    56.1% | −0.1402 [−0.2285, −0.0627] |

Fitted values:

- **White's edge:** 40 rating points (the literature's 35 or so).
- **Draw rate by level:** ln ν rises 0.15 per 100 points of mean rating.
- **Speed:** rapid −0.26 and blitz −0.52 on ln ν against classical.
- **Scale:** 320 points per factor of ten (FIDE's is 400).

The scale says that Kiming's games, heavy with juniors (World Cadets, World Juniors), are more
one-sided than the rating gaps say. Juniors' ratings lag their strength.

Draws seen against said (all games): rating 0–2000: 17.5% / 17.2%; 2000–2200: 24.8% / 23.2%;
2200–2400: 34.4% / 29.5%; 2400–2600: 42.5% / 36.6%; 2600+: 46.7% / 46.3%. The model draws a
little too little in the middle bands.

Speed comes from the event's name. The frame's `timeControl` is empty for every chess event in
the snapshot, so the backend should fill it (Lichess broadcasts carry it).

Ratings are the players' current FIDE ratings, not those at the time of the game. Within one
month the gap is small, but it is a leak to remove once ratings over time are kept.

## 9. Power ratings, seasons, players and charts

### 9.1 A strength over time

`historyOf` gives each team's strength (and each player's part) at regular steps, **as it was
known at that moment**: a point once drawn never moves. A fit of the whole record would
rewrite the past every day, which is confusing on a chart. Strengths are comparable over time
within a game, since the scale is anchored by the tier middles and the priors. Across games they
are not: a 1900 in CS2 and in League mean nothing to each other.

Charts the study supports:

- **Strength over time with a band of ±1 deviation** (team page, Rankings tab). The band narrows
  with play and widens with time away.
- **A table with ranges**: each placed team's strength with its ±1 deviation as a bar. Where
  ranges overlap heavily, the order means little, and the page should say so.
- **Calibration chart** (info sheet): §6.2's reliability table as a plot. It is the honest
  answer to "how good are these chances".

### 9.2 Form

The study tested whether a team's surprise over its last five series (won less forecast) adds to
the forecast. In a logistic fit of the result on the forecast's log-odds and the gap in form
(block bootstrap over weeks):

| Game          | On M0                     | On the new model        |
| ------------- | ------------------------- | ----------------------- |
| CS2           | +0.002 [−0.020, 0.026]    | −0.072 [−0.099, −0.048] |
| League        | **+0.134 [0.088, 0.184]** | −0.006 [−0.061, 0.047]  |
| Rocket League | **+0.166 [0.018, 0.305]** | +0.010 [−0.132, 0.144]  |

Under M0, recent form _did_ add information in League and Rocket League: the old ratings lagged.
Under the new model it adds nothing; in CS2 it is slightly negative, a sign that the strengths
already react fully. **"Form" may be shown as what happened, never as a reason to expect more
of it.**

### 9.3 A season (`season.ts`)

For a split or season:

- **Record against expectation:** wins less the sum of the forecasts, with the noise that luck
  alone gives (√Σp(1 − p)). A surplus beyond two of these is marked `notable`.
- **Strength of schedule:** the average strength of the opponents, as they stood before each
  series.
- **Peak, start and end strength:** from the history.

A season page can show "won 14, expected 11.2 (±2.0): better than its strength said" and
"faced the third-hardest schedule in the league".

The forecasts for the season's series should be the ones made before each series. They can be
reconstructed from the weekly history, or kept as each chance is shown.

### 9.4 Players

- **Players' parts** (§4.7) are a _win-impact_ rating: how much better a side does with the
  player in it. They are identified only by moves between teams, so they are reliable for players
  who have moved and nearly meaningless for players of one team. `playerStrengths()` returns them
  with a deviation and the weight of maps behind them.
- **Shown on a player's page:** only with a deviation under about 100 points, and labelled as
  what it is ("impact on results"). Not next to `form.ts`'s line-based rating as if they were one
  measure.

### 9.5 Power ratings (what "power" should mean)

A power rating, in the sports sense (Massey, Sagarin, FiveThirtyEight), is exactly the strength
here: a number whose differences give chances. The Rankings tab's "Kiming rating" is the power
rating. No separate "power" formula is needed.

## 10. Changes needed to use it

### 10.1 Backend (`apps/web/convex/ratings.ts`), not edited here

1. **`page`**: return `score` and `tier` as well (both are in the table already).
2. **`recompute`**: per game, collect the results (as now), attach line-ups, and replace
   `new Ladder()` … `finish(…)` with
   `rateByStrength(game, results.map(r => ({ at, teams, score, winner, tier, names, lineups })), now)`.
   The rows keep the `rated` validator's shape (volatility 0).
   - **Line-ups:** for each team, its `lineups` rows of `src: "events"`. Each result gets the
     shortest span containing its day.
   - **Reading cost:** `lineups` is about 7 MB and 16,000 rows. It is read a page at a time, once
     a day, beside `results` (11 MB), which is already read whole.
   - **Without line-ups** the model still works, with only team parts. The team-only model with
     tier middles (team spread 2) scored −0.019 / −0.032 / −0.028 against M0 on test, against
     −0.026 / −0.039 / −0.049 with players.
3. **Tier middles:** keep the five numbers per game, for newcomers' chances, in a small row
   (e.g. `ratings` rows with `team: "tier:a"`, or a `ratingMeta` table).
4. **History:** a weekly job appends one point per team per week, `{team, at, rating, deviation}`,
   to a history table, or to the `ratings/<game>/<yyyy-mm>.json` shards HISTORY-PLAN.md plans. It
   uses a fit as of that Monday. The backfill of past weeks is one run of `historyOf` (§7 costs).
5. **Player parts:** optionally kept like team rows (`player`, `rating`, `deviation`, `weight`)
   for players with weight > 0.
6. **Chess:** nothing to store. `chessOutcome` works from the ratings already in the frame.
   Fill `Tournament.timeControl.speed` from Lichess.

### 10.2 `apps/web/src/lib/ratings.ts`

No change of shape. `useRatings` and `useTopRatings` keep returning `Rated` rows. Add:

- `useStrengthHistory(team)` reading the history of §10.1.4, giving `{ at, rating, deviation }[]`
  for the chart.
- `rankOf(game, team)` from the row's `rank`, as now.

### 10.3 `apps/web/src/bearing/match.tsx`, `Chance` (not edited here)

```tsx
import { forecastOf } from "@bearing/domain/predict";
// …
if (view.sides.length !== 2 || !a || !b || !ra || !rb) return null;
const f = forecastOf(
  ra,
  rb,
  match.bestOf,
  {},
  {
    a: board.now - ra.lastPlayed,
    b: board.now - rb.lastPlayed,
  },
);
if (!f.shown)
  return (
    <Block cap="Chance to win">
      <p>Too little known yet</p>
    </Block>
  );
const first = Math.round(f.win * 100);
const drawn = Math.round(f.draw * 100); // a best of two: show the draw as a middle segment
// cap: f.firm ? "Chance to win" : "Chance to win · rough"; under it, for rough, which team
// Kiming has seen little of (the one with the larger deviation).
```

Remove the `confident(ra) && confident(rb)` gate. Show the chance for every scheduled two-team
match with a rating row; a team with no row yet gets "too little known". With the tier middles
stored (§10.1.3), it could get a rough chance instead.

The same goes for `apps/web/src/lib/seasons.ts` `chancesOf`:

- `winChance(sure(a), sure(b))` → `forecastOf(ra, rb, bestOf).win`;
- the gate `confident` → `forecastOf(…).shown`.

### 10.4 Naming and the Rankings tab

- The Kiming tab is **"Kiming rating"**, with the subtitle "Kiming's own estimate from every map
  played, updated daily".
- Beside it, as their own tabs: Valve's ranking (CS2), FIDE (chess), RLCS points (Rocket League)
  and league standings (League), each named by its owner.
- Never "World ranking" for Kiming's own.
- Each team row shows the strength, its ±1 deviation as a bar, and a sparkline of the last 26
  weekly points.

## 11. Trackmania

The snapshot holds 10 finished cups (2026-11-21 to 2026-11-29) and no history. A Plackett–Luce
model (§2.6) is the right one: each cup's finishing order, the winner drawn with chance
proportional to e^θ, then the next among those left. It can be fitted with Hunter's MM, or with
the same Newton–CG as `strength.ts` with time weights and per-player parts.

Testing it needs at least a few hundred cups. Nadeo's cups reach back to July 2020
(HISTORY-PLAN.md, phase 2), and with that backfill it can be built and backtested the same way:
forecast each cup's order before it is raced, scored by the log-likelihood of the actual top
eight. Until then, Kiming should show no Trackmania rating.

## 12. Limitations and threats to validity

- **Two years, one source.** Every result is PandaScore's. Matches it does not list, or lists
  late, are missing (the backfill reads pages of 100 back two years). Tier is PandaScore's label,
  and its usual tier is a proxy for a league. A league's own strength (LCK CL against NACL, both
  tier C) is not modelled. With event ids in `results`, the middles could be per league instead
  of per tier, the natural next step.
- **Map independence.** A series is treated as maps won independently with one chance. The
  reliability tables show no overconfidence from this, but map pools and side choice are
  ignored: Kiming has no map names for most series.
- **Line-ups are per event, not per match.** A substitute who played one match is not seen.
  Lists of ten (main and academy together) average both squads.
- **The deviation is approximate.** It comes from the diagonal of the curvature, which ignores
  correlations (a whole pool moving together). The calibration-by-spread table is the empirical
  check that it is good enough for chances.
- **Selection.** The test window is March to November 2026 and includes one Worlds and one RLCS
  championship. Rocket League has only 282 test series, so its gains have wide intervals.
- **Chess:** one month of games, current ratings rather than ratings at the time, and speed read
  from names.
- **What is not in the data at all:**
  - LAN against online (no field anywhere);
  - region (empty for every team in the frame);
  - map names and round scores (no free source);
  - patch or meta changes;
  - player lines for most past games.

  Home advantage and LAN effects could not be tested. If the backfill brings event ids and
  locations, both can be tested the same way.

## 13. What more history would change

- **League** gains most. Two years hold few meetings between pools: League has 28 pools, playing
  5–15% outside themselves. More years add Worlds, MSI and continental events, which firm up how
  the leagues compare. They also give the player parts more moves to learn from.
- **The half-life would not grow**: 120 days was best with two years. But the warm-up window
  could be longer, and a backtest over more seasons would make the intervals in §6 narrower.
- **Event ids** (not more years) would allow league-level middles instead of tier-level, which
  §4.9 suggests matters more than any setting here.
- **Chess:** the broadcast archive turns §8.1 into a real Kiming rating, testable on hundreds of
  thousands of games.
- **Trackmania:** the cup archive makes §11 possible at all.

## 14. References

- Agresti, A. (2013). _Categorical Data Analysis_, 3rd ed. Wiley. Ch. 11 (paired comparisons).
- Bradley, R. A., & Terry, M. E. (1952). Rank analysis of incomplete block designs I. _Biometrika_
  39:324–345. https://doi.org/10.2307/2334029
- Dangauthier, P., Herbrich, R., Minka, T., & Graepel, T. (2007). TrueSkill Through Time:
  revisiting the history of chess. _NeurIPS 20_.
  https://papers.nips.cc/paper/2007/hash/9f53d83ec0691550f7d2507d57f4f5a2-Abstract.html
- Davidson, R. R. (1970). On extending the Bradley–Terry model to accommodate ties in paired
  comparison experiments. _JASA_ 65:317–328. https://doi.org/10.1080/01621459.1970.10481082
- Dixon, M. J., & Coles, S. G. (1997). Modelling association football scores and inefficiencies
  in the football betting market. _JRSS C_ 46:265–280. https://doi.org/10.1111/1467-9876.00065
- Elo, A. E. (1978). _The Rating of Chessplayers, Past and Present_. Arco.
- FiveThirtyEight. How our NFL predictions work.
  https://fivethirtyeight.com/methodology/how-our-nfl-predictions-work/
- Gelman, A., et al. (2013). _Bayesian Data Analysis_, 3rd ed. CRC. Ch. 5 (hierarchical models).
- Glickman, M. E. (1999). Parameter estimation in large dynamic paired comparison experiments.
  _JRSS C_ 48:377–394. http://www.glicko.net/research/glicko.pdf
- Glickman, M. E. (2012/2022). Example of the Glicko-2 system.
  http://www.glicko.net/glicko/glicko2.pdf
- Gneiting, T., & Raftery, A. E. (2007). Strictly proper scoring rules, prediction, and
  estimation. _JASA_ 102:359–378. https://doi.org/10.1198/016214506000001437
- Haworth, G., Regan, K., & Di Fatta, G. (2010). Performance and prediction: Bayesian modelling
  of fallible choice in chess. _Advances in Computer Games_, LNCS 6048.
- Herbrich, R., Minka, T., & Graepel, T. (2006). TrueSkill: a Bayesian skill rating system.
  _NeurIPS 19_.
  https://papers.nips.cc/paper/2006/hash/f44ee263952e65b3610b8ba51229d1f9-Abstract.html
- Hunter, D. R. (2004). MM algorithms for generalized Bradley–Terry models. _Annals of
  Statistics_ 32:384–406. https://doi.org/10.1214/aos/1079120141
- Künsch, H. R. (1989). The jackknife and the bootstrap for general stationary observations.
  _Annals of Statistics_ 17:1217–1241. https://doi.org/10.1214/aos/1176347265
- Luce, R. D. (1959). _Individual Choice Behavior_. Wiley.
- Massey, K. (1997). Statistical models applied to the rating of sports teams. Bluefield College.
- Murphy, A. H., & Winkler, R. L. (1977). Reliability of subjective probability forecasts of
  precipitation and temperature. _JRSS C_ 26:41–47.
- Nocedal, J., & Wright, S. J. (2006). _Numerical Optimization_, 2nd ed. Springer. Ch. 7.
- Plackett, R. L. (1975). The analysis of permutations. _JRSS C_ 24:193–202.
- Platt, J. (1999). Probabilistic outputs for support vector machines. _Advances in Large Margin
  Classifiers_.
- Raghavan, U. N., Albert, R., & Kumara, S. (2007). Near linear time algorithm to detect
  community structures in large-scale networks. _Phys. Rev. E_ 76:036106.
  https://doi.org/10.1103/PhysRevE.76.036106
- Sonas, J. (2011). The Sonas rating formula, and draw rates by rating. ChessBase / Chessmetrics.
- Zermelo, E. (1929). Die Berechnung der Turnier-Ergebnisse als ein Maximumproblem der
  Wahrscheinlichkeitsrechnung. _Mathematische Zeitschrift_ 29:436–460.
