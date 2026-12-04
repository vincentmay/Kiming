# Ratings v2: research for the best rating Kiming can build

Status: research only; nothing in the product is changed. Written 2026-12-04 on the branch
`t3/ratings-v2-research`. It builds on [RATINGS.md](RATINGS.md) (the 2026-11-30 study, called
"v1" below) and does not repeat it. Every number about Kiming's data comes from a script in
`scripts/research/ratings/v2/` (§2.4 says how to run them); none was typed in by hand.

«SUMMARY»

## 1. What was asked, and what is new here

The owner asked for "the literal best rating system we can create", planned thoroughly, grounded
in peer-reviewed work and tested on Kiming's own data. Eight questions (one section each):

| § | Question |
| - | -------- |
| 3 | One shared system, or a model tailored to each game? Can gaps be compared across games? |
| 4 | Which core model is best for each game? |
| 5 | Inactivity and roster changes: who should stay #1? |
| 6 | Ratings of individual players, and what free per-player data exists |
| 7 | "Power" views: form, momentum, peak, best of all time |
| 8 | Chess: anything to add to FIDE's three lists? One overall rating? All-time ratings? |
| 9 | Rating history: how to keep it and show it |
| 10 | Trackmania and MCSR Ranked |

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

## 2. Data and protocol

### 2.1 Data

Read once from production on 2026-12-04, read-only (`pull.mjs --prod`, 55 calls of
`results:exportPage`; `pull-lineups.mjs --prod`, 29 calls of `ratings:changedLineups`): about
65 MB of reads, a small part of one day's free allowance. start.gg's sets are left out (v1 §15).

| Game | Series | Teams | First | Before 2022 | 2022–2024 | 2025–2026-11 | Decided | LAN flag known (LAN share) | Line-ups for both sides (2022+) | Bo1 / Bo3 / Bo5 |
|---|--:|--:|---|--:|--:|--:|--:|--:|--:|---|
| CS2 (with CS:GO) | 95,396 | 5,087 | 2016-01 | 25,707 | 40,866 | 28,823 | 99.5% | 34% (17%) | 97% | 32,821 / 61,550 / 656 |
| League | 47,571 | 1,874 | 2014-06 | 21,854 | 17,594 | 8,123 | 98.5% | 19% (31%) | 93% | 26,569 / 15,628 / 4,674 |
| Dota 2 | 39,367 | 2,457 | 2015-10 | 18,410 | 13,160 | 7,797 | 91.8% | 22% (14%) | 89% | 4,360 / 30,684 / 985 |
| Valorant | 18,610 | 1,919 | 2021-01 | 1,678 | 10,328 | 6,604 | 99.0% | 36% (25%) | 85% | 2,644 / 14,738 / 1,052 |
| Siege | 8,487 | 635 | 2020-01 | 2,586 | 3,656 | 2,245 | 98.6% | 28% (20%) | 91% | 5,726 / 2,623 / 118 |
| Rocket League | 7,247 | 587 | 2019-10 | 3,371 | 2,609 | 1,267 | 99.1% | 21% (43%) | 95% | 0 / 160 / 5,383 |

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
(`REACH` in `convex/ratingsWalk.ts`). One caveat: v1 chose the shipped settings on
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
node scripts/research/ratings/v2/core.ts report test <game|all> M0 <spec…>   # §4.3
node scripts/research/ratings/v2/scale.ts slope ship | top 2026-12-01        # §3
node scripts/research/ratings/v2/stretch.ts ship                    # §4.4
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
take seconds; the shipped model 15 s (Rocket League) to «CS2TIME» (CS2) per walk.

«SECTIONS»
