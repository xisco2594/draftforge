# Draft Edge: method, limits and evidence

**Draft Edge is a heuristic composite index (0-100). It is not a win probability and it is not calibrated.**
The user interface says so next to every number ("Heuristic index, not a win probability", a "Not calibrated" badge and a "Method and limits" panel), the report says so, and `DraftEdgeResult.calibrated` is the literal type `false`.

> **Summary, in plain terms.** Draft Edge is an exploratory heuristic. On the synthetic pack its Brier score is **0.2547** (all 433 games) and **0.2592** (107-game holdout) against **0.2500** for the constant 0.5 baseline: it does **not** beat the baseline. Do not take it as a calibrated probability, and do not take it as evidence of a predictive advantage. The synthetic outcomes are independent of draft quality, so this result neither supports nor refutes the index on real matches; it has never been tested on real data.

## What it computes

For the current game, each factor is a *blue minus red* difference, multiplied by a hand-set weight. The sum is the logit; the index is `sigmoid(logit) * 100` for blue (red is the complement).

| Factor | Raw difference (blue - red) | Weight |
|---|---|---|
| Player comfort | Average comfort of the best one-to-one match between picks and players (see below) | 1.4 |
| Opponent tendency | Mean historical pick rate of the side's own picks (red habit minus blue habit); 0 without a scouting report | 1.2 |
| Archetype synergy | Largest archetype-tag overlap among the side's picks, divided by the number of picks | 0.8 |
| Pool pressure | Average Fearless pool burn ratio (red minus blue) | 0.7 |
| Patch meta tier | Mean (tier - 1) / 4 of the picks on the series patch; unknown champions count as tier 3 | 0.6 |
| Side offset | Constant | 0.05 |

The weights are round numbers chosen by hand. **They were not fitted to any outcome data.** Every factor, raw difference, weight and contribution is shown in the Draft Edge view.

## Comfort matching (fixed in this revision)

The previous version took, for each picked champion, the *maximum comfort over all five players* and floored it at 0.35. That let one player "play" every pick, ignored roles, and hid low recorded comfort. It is replaced by `computeTeamComfort` (`src/engine/draftEdge.ts`):

1. Each player can justify at most one pick (one-to-one matching, exhaustive search, at most 5 picks).
2. A pick that carries a role can only be matched to the player of that role.
3. The matching first uses as many recorded pool entries as possible, then maximizes total comfort; ties resolve to the lowest player slot (deterministic).
4. A pick with no usable pool record gets a neutral prior of **0.35** and is flagged unknown (`unknownCount`, shown in the view). A *recorded* low comfort stays low: there is no floor.
5. With no picks the average is 0.5.

Regression tests (`tests/draftEdgeComfort.test.ts`) cover the old failure (one player cannot justify two picks), optimal-versus-greedy matching, role strictness, low-comfort preservation, unknown-versus-low, and order invariance (property test).

## Evidence: it is scored, not assumed

`npm run eval:edge` (and `tests/calibration.test.ts`) score the index against the real outcome of every completed game in the synthetic pack (seed 20261221, 120 series, 433 games), with a fixed holdout (series index mod 4 = 3, 107 games). Result of the run documented here:

| Set | Games | Brier, Draft Edge | Brier, constant 0.5 | Log loss, Draft Edge | Log loss, constant 0.5 | Brier skill vs 0.5 |
|---|---|---|---|---|---|---|
| All | 433 | 0.2547 | 0.2500 | 0.7029 | 0.6931 | -0.019 |
| Holdout | 107 | 0.2592 | 0.2500 | 0.7121 | 0.6931 | -0.037 |

**Reading:** the index is slightly *worse* than always saying 0.5. That is expected: in the synthetic pack the winner of a game is drawn independently of draft quality (only the planted what-if effect changes it), so there is nothing for the index to find. It is therefore shown as a transparent decomposition of a draft, not as a forecast. The reliability bins printed by the script show the same thing (predictions between 0.2 and 0.8, observed rates not following them).

## What would be needed to call it a probability

1. Real, labelled match outcomes, with a train / validation / test split by series (never by game).
2. A fit of the weights (or a recalibration such as Platt scaling or isotonic regression) on the training split only.
3. Brier score and log loss on the untouched test split with confidence intervals, compared with at least a constant baseline and a side-only baseline.
4. A reliability diagram and a statement of the population it applies to (patch, region, level of play).

None of this exists in this repository. DraftForge ships no real data (see the GRID guard) and does not claim any of it.

## Other limits

- Synthetic data only; imported DF v1 data changes the inputs but not the weights.
- Scouting (opponent tendency) is only used when a report is supplied; `eval:edge` does not supply one.
- Games inside a series are correlated; the holdout is split by series for that reason, but the sample is still small.
- The comfort pool of an imported dataset is derived from pick frequency, which is a proxy for comfort, not a measurement of it.

## Reproduce

```bash
npm run eval:edge           # table
npx vite-node scripts/eval-draft-edge.ts --json   # machine-readable
npx vitest run tests/calibration.test.ts tests/draftEdgeComfort.test.ts
```
