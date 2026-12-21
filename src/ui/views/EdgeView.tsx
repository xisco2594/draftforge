import { useMemo } from "react";
import { currentTeams, edgeResult } from "../../app/selectors.ts";
import { SYNTHETIC_MODEL_LABEL } from "../../legal.ts";
import { Badge, Bar, Card, DivergingBar, fmtPct } from "../kit.tsx";
import { useStore } from "../store.tsx";

export function EdgeView() {
  const { state } = useStore();
  const { game, blueTeam, redTeam } = currentTeams(state);
  const edge = useMemo(() => edgeResult(state), [state]);
  const scale = Math.max(0.2, ...edge.factors.map((f) => Math.abs(f.contribution)));
  const picks = game.actions.filter((a) => a.action === "pick").length;
  return (
    <div className="stack">
      <Card title="Draft Edge" actions={<Badge tone="amber">{SYNTHETIC_MODEL_LABEL}</Badge>}>
        <p className="model-label" data-testid="synthetic-label">
          {SYNTHETIC_MODEL_LABEL}
        </p>
        <p className="muted">
          A transparent logistic model: probability = sigmoid(sum of the contributions below). It is illustrative, built on synthetic data and never claims to predict real matches. Game {game.gameNumber}, {picks} pick(s) so far.
        </p>
        <div className="edge-probs">
          <div className="edge-side side-blue">
            <span className="side-dot dot-blue" aria-hidden="true" /> {blueTeam.name} (Blue)
            <strong>{fmtPct(edge.blueWinProbability)}</strong>
          </div>
          <div className="edge-side side-red">
            <span className="side-dot dot-red" aria-hidden="true" /> {redTeam.name} (Red)
            <strong>{fmtPct(edge.redWinProbability)}</strong>
          </div>
        </div>
        <Bar value={edge.blueWinProbability} max={1} tone="cyan" label={`Blue ${fmtPct(edge.blueWinProbability)} versus Red ${fmtPct(edge.redWinProbability)}`} />
      </Card>
      <Card title="Contribution breakdown (blue logit)">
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
        <p className="muted small">{edge.disclaimer}</p>
      </Card>
    </div>
  );
}
