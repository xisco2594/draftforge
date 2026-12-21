/**
 * Reproducible scoring of the Draft Edge heuristic index on the synthetic pack.
 * Usage: npm run eval:edge   (prints a table; add --json for machine-readable output)
 * The weights are hand-set and NOT fitted here; this script only measures them (Brier score and log loss versus the
 * constant 0.5 baseline) on a fixed seed, so anyone can re-run it and get the same numbers.
 */
import { evaluateDraftEdge, type EdgeScoreSet } from "../src/engine/calibration.ts";
import { generateSyntheticDataset } from "../src/synth/generator.ts";

const SEED = 20261221;
const SERIES = 120;
const dataset = generateSyntheticDataset({ seed: SEED, seriesCount: SERIES });
const evaluation = evaluateDraftEdge(dataset.series, dataset.roster.teamsById, dataset.roster.championsById);

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ seed: SEED, series: SERIES, ...evaluation }, null, 2));
} else {
  const f = (x: number) => x.toFixed(4);
  const row = (name: string, s: EdgeScoreSet) =>
    `${name.padEnd(8)} n=${String(s.games).padEnd(4)} blue win rate ${f(s.blueWinRate)}  Brier edge ${f(s.brierEdge)}  Brier 0.5 ${f(s.brierConstantHalf)}  Brier base-rate ${f(s.brierBaseRate)}  logloss edge ${f(s.logLossEdge)}  logloss 0.5 ${f(s.logLossConstantHalf)}`;
  console.log(`Draft Edge heuristic index on the synthetic pack (seed ${SEED}, ${SERIES} series; weights hand-set, not fitted)`);
  console.log(row("all", evaluation.all));
  console.log(row("holdout", evaluation.holdout));
  console.log(`Brier skill vs constant 0.5: all ${f(evaluation.skillVsHalfAll)}, holdout ${f(evaluation.skillVsHalfHoldout)} (positive = better than saying 0.5; <= 0 = no demonstrated skill)`);
  console.log("Reliability (all games): predicted bin -> n, mean index, observed blue win rate");
  for (const b of evaluation.all.reliability) {
    console.log(`  [${b.lower.toFixed(1)}, ${b.upper.toFixed(1)}] n=${b.n} mean=${Number.isNaN(b.meanPrediction) ? "-" : f(b.meanPrediction)} observed=${Number.isNaN(b.observedBlueWinRate) ? "-" : f(b.observedBlueWinRate)}`);
  }
}
