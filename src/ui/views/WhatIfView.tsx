import { useMemo } from "react";
import { championName, teamName } from "../../app/dataset.ts";
import { rivalTendencies, whatIfResult } from "../../app/selectors.ts";
import { Badge, Card, Glyph, WilsonRange, fmtPct, TableScroll } from "../kit.tsx";
import { useStore } from "../store.tsx";

export function WhatIfView() {
  const { state, dispatch } = useStore();
  const ds = state.dataset;
  const result = useMemo(() => whatIfResult(state), [state]);
  const rivalName = teamName(ds, state.rivalTeamId);
  const quick = useMemo(() => rivalTendencies({ ...state, filters: { ...state.filters, phase: "g1", patch: "all", side: "all", role: "all" } }).championPicks.slice(0, 6), [state]);
  const sorted = useMemo(() => [...ds.roster.champions].sort((a, b) => a.name.localeCompare(b.name)), [ds]);
  const bannedChamp = state.whatIfChampionId ? ds.roster.championsById.get(state.whatIfChampionId) : undefined;
  const insufficient = result?.verdict === "insufficient sample";

  return (
    <div className="stack whatif-panel">
      <Card title={`What-if Ban Simulator: what if we ban ${bannedChamp?.name ?? "X"} in G1 against ${rivalName}?`}>
        <p className="muted">
          Combines the deterministic Fearless pool trajectory of {rivalName} with what they did historically when this champion was banned in Game 1. Association, not causation. With n &lt; 8 the historical recommendation is blocked.
        </p>
        <div className="filters">
          <label>
            Champion to ban in G1
            <select value={state.whatIfChampionId ?? ""} onChange={(e) => dispatch({ type: "setWhatIf", championId: e.target.value || null })}>
              <option value="">Select a champion...</option>
              {sorted.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.primaryRole})
                </option>
              ))}
            </select>
          </label>
          <label>
            Rival
            <select value={state.rivalTeamId} onChange={(e) => dispatch({ type: "setRival", teamId: e.target.value })}>
              {ds.roster.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="quick">
          <span className="muted">Their most-picked champions in G1:</span>
          {quick.map((q) => {
            const c = ds.roster.championsById.get(q.key);
            return (
              <button key={q.key} type="button" className="btn btn-small" onClick={() => dispatch({ type: "setWhatIf", championId: q.key })}>
                {c && <Glyph champion={c} size={18} decorative />} {championName(ds, q.key)} ({fmtPct(q.estimate.proportion, 0)}, n={q.estimate.total})
              </button>
            );
          })}
        </div>
      </Card>

      {!result ? (
        <Card>
          <div className="empty-state" role="status">
            <strong>No ban selected.</strong>
            <p>Select a champion to simulate banning in Game 1. Use the list above or one of the rival&apos;s most-picked Game 1 champions.</p>
          </div>
        </Card>
      ) : (
        <>
          <Card
            title="Evidence status"
            actions={<Badge tone={insufficient ? "amber" : "green"}>{insufficient ? "insufficient sample" : "evidence available"}</Badge>}
          >
            {insufficient ? (
              <div className="alert alert-amber" role="status" data-testid="whatif-blocked">
                <strong>insufficient sample</strong>: only n={result.sampleSize} historical G1-G2 games of {rivalName} with {bannedChamp?.name} banned in G1 (minimum {result.minSample}). The historical recommendation is blocked; only the
                deterministic pool impact below is shown.
              </div>
            ) : (
              <>
                <p className="recommend-callout">
                  <strong>Recommendation.</strong> {result.recommendation}
                </p>
                <TableScroll label="Ban impact by role">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Branch</th>
                        <th className="num">Win rate</th>
                        <th className="num">n</th>
                        <th>95% Wilson interval</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(
                        [
                          ["Banned in G1", result.historical.targetWinRateWhenBannedG1],
                          ["Not banned in G1", result.historical.targetWinRateWhenNotBannedG1],
                        ] as const
                      ).map(([l, e]) => (
                        <tr key={l}>
                          <td>{l}</td>
                          <td className="num">{fmtPct(e.proportion)}</td>
                          <td className="num">{e.total}</td>
                          <td className="wilson-cell">
                            <WilsonRange est={e} /> <span className="small">[{fmtPct(e.lower)}, {fmtPct(e.upper)}]</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
                <h3>What {rivalName} played instead (G1-G2 pivots)</h3>
                <TableScroll label="Pivot picks">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Pivot pick</th>
                        <th className="num">Rate</th>
                        <th className="num">n</th>
                        <th>95% Wilson interval</th>
                        <th>Evidence series</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.historical.g1G2PivotPicks.map((p) => (
                        <tr key={p.championId}>
                          <td>{championName(ds, p.championId)}</td>
                          <td className="num">{fmtPct(p.estimate.proportion)}</td>
                          <td className="num">{p.estimate.total}</td>
                          <td>
                            [{fmtPct(p.estimate.lower)}, {fmtPct(p.estimate.upper)}]
                          </td>
                          <td className="small">{p.evidenceSeriesIds.slice(0, 5).join(", ")}{p.evidenceSeriesIds.length > 5 ? ` (+${p.evidenceSeriesIds.length - 5})` : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
              </>
            )}
            <p className="muted small">{result.disclaimer}</p>
          </Card>

          <Card title={`Impact on ${rivalName}'s pool (${result.format.toUpperCase()}, Fearless ${result.fearlessMode})`}>
            {result.affectedRoles.length === 0 ? (
              <p>{result.counterSuggestions[0]}</p>
            ) : (
              result.affectedRoles.map((r) => (
                <div key={r.role} className="whatif-role">
                  <h3>
                    {r.role} - {r.playerHandle} <span className="muted">comfort on {bannedChamp?.name}: {fmtPct(r.comfortOnBannedChamp, 0)}, {r.totalViable} viable total</span>{" "}
                    {r.acceleratesCollapse && <Badge tone="red">accelerates pool collapse</Badge>}
                  </h3>
                  <TableScroll label={`${r.role} pool comfort`}>
                    <table className="data">
                      <thead>
                        <tr>
                          <th>Game</th>
                          {r.trajectory.map((t) => (
                            <th key={t.gameNumber} className="num">
                              G{t.gameNumber}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>Viable left (baseline)</td>
                          {r.trajectory.map((t) => (
                            <td key={t.gameNumber} className="num">
                              {t.baselineRemaining}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td>Viable left (with ban)</td>
                          {r.trajectory.map((t) => (
                            <td key={t.gameNumber} className={t.withBanG1Remaining <= 3 ? "num cell-alert" : "num"}>
                              {t.withBanG1Remaining}
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </TableScroll>
                </div>
              ))
            )}
          </Card>
        </>
      )}
    </div>
  );
}
