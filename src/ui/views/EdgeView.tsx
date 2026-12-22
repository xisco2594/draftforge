import { useMemo } from "react";
import { currentTeams, edgeResult } from "../../app/selectors.ts";
import { SYNTHETIC_MODEL_LABEL } from "../../legal.ts";
import { EDGE_INDEX_LABEL, formatEdgeIndex } from "../../engine/draftEdge.ts";
import { Badge, Bar, Card, DivergingBar, TableScroll } from "../kit.tsx";
import { useStore } from "../store.tsx";

export function EdgeView() {
  const { state } = useStore();
  const { game, blueTeam, redTeam } = currentTeams(state);
  const edge = useMemo(() => edgeResult(state), [state]);
  const scale = Math.max(0.2, ...edge.factors.map((f) => Math.abs(f.contribution)));
  const picks = game.actions.filter((a) => a.action === "pick").length;
  return (
    <div className="stack">
      <Card title="Draft Edge" actions={
        <>
          <Badge tone="grey">Not calibrated</Badge>
        </>
      }>
        <p className="model-label" data-testid="synthetic-label">
          {SYNTHETIC_MODEL_LABEL}
        </p>
        <p className="muted">
          {EDGE_INDEX_LABEL}: index = sigmoid(sum of the contributions below), shown as 0-100. The weights are hand-set and were not fitted or calibrated, so the number is a composite score and not a probability of winning. It is illustrative, built on synthetic data and never claims to predict real matches. Game {game.gameNumber}, {picks} {picks === 1 ? "pick" : "picks"} so far.
        </p>
        <div className="edge-probs">
          <div className="edge-side side-blue">
            <span className="tile-title">
              <span className="side-dot dot-blue" aria-hidden="true" /> {blueTeam.name} (Blue)
            </span>
            <strong>{formatEdgeIndex(edge.blueEdgeIndex)}</strong>
            <span className="tile-sub">Heuristic index, not a win probability</span>
          </div>
          <div className="edge-side side-red">
            <span className="tile-title">
              <span className="side-dot dot-red" aria-hidden="true" /> {redTeam.name} (Red)
            </span>
            <strong>{formatEdgeIndex(edge.redEdgeIndex)}</strong>
            <span className="tile-sub">Heuristic index, not a win probability</span>
          </div>
        </div>
        <Bar value={edge.blueEdgeIndex} max={1} tone="cyan" against="amber" label={`Blue ${formatEdgeIndex(edge.blueEdgeIndex)} versus Red ${formatEdgeIndex(edge.redEdgeIndex)}`} />
      </Card>
      <Card title="Contribution breakdown (blue logit)">
        <TableScroll label="Contribution breakdown">
          <table className="data edge-table">
            <thead>
              <tr>
                <th>Factor</th>
                <th className="bar-col">Favours Red &larr; &rarr; Favours Blue</th>
                <th className="num">Raw delta</th>
                <th className="num">Weight</th>
                <th className="num">Contribution</th>
              </tr>
            </thead>
            <tbody>
              {edge.factors.map((f) => (
                <tr key={f.key} data-factor={f.key}>
                  <td>
                    <strong>{f.name}</strong>
                    <div className="muted small">{f.explanation}</div>
                  </td>
                  <td className="bar-col">
                    <DivergingBar value={f.contribution} scale={scale} label={`${f.name}: contribution ${f.contribution.toFixed(3)}`} />
                  </td>
                  <td className="num">{f.rawDelta.toFixed(3)}</td>
                  <td className="num">{f.weight.toFixed(2)}</td>
                  <td className="num">
                    <strong>
                      {f.contribution >= 0 ? "+" : ""}
                      {f.contribution.toFixed(3)}
                    </strong>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={4}>Total logit</td>
                <td className="num">
                  <strong>{edge.logit.toFixed(3)}</strong>
                </td>
              </tr>
            </tfoot>
          </table>
        </TableScroll>
        <p className="muted small">{edge.disclaimer}</p>
        <details className="muted small" data-testid="edge-methodology">
          <summary>Method and limits of this index</summary>
          <ul>
            <li>Six factors (comfort, opponent tendency, archetype synergy, pool pressure, patch meta tier, side offset) are each a blue-minus-red difference multiplied by a hand-set weight.</li>
            <li>Comfort is the best one-to-one match between picks and players (a player counts for one pick; a pick with a role goes to that role's player). Picks with no pool record use a neutral prior of 0.35 and are not counted as known.</li>
            <li>Nothing was fitted to match results. On the synthetic data the index is scored against outcomes with the Brier score (see <code>npm run eval:edge</code> and docs/DRAFT_EDGE_METHODOLOGY.md); it is not claimed to beat the constant 0.5 baseline.</li>
            <li>Unmatched comfort picks now: Blue {edge.comfort.blue.unknownCount}, Red {edge.comfort.red.unknownCount}.</li>
          </ul>
        </details>
      </Card>
    </div>
  );
}
