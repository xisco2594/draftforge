import { useMemo, useState } from "react";
import { championName } from "../../app/dataset.ts";
import { poolReports } from "../../app/selectors.ts";
import type { RolePoolPressure, TeamPoolPressureReport } from "../../engine/poolPressure.ts";
import { ROLES } from "../../engine/types.ts";
import { Badge, Bar, Card, Glyph, fmtPct } from "../kit.tsx";
import { useStore } from "../store.tsx";

export const POOL_ALERT_THRESHOLD = 3;

function RoleRow({ r }: { r: RolePoolPressure }) {
  const { state } = useStore();
  const ds = state.dataset;
  const noData = r.totalViable === 0;
  const alert = !noData && r.remainingCount <= POOL_ALERT_THRESHOLD;
  const tone = r.severity === "critical" ? "red" : alert ? "amber" : "cyan";
  return (
    <div className={alert ? `pool-row alert-row sev-${r.severity}` : "pool-row"} data-alert={alert ? "true" : "false"}>
      <div className="pool-head">
        <strong className="role-name">{r.role}</strong> <span className="muted">{r.playerHandle}</span>
        {noData ? (
          <Badge tone="grey">no pool data</Badge>
        ) : alert ? (
          <Badge tone={r.severity === "critical" ? "red" : "amber"}>
            {r.severity === "critical" ? "CRITICAL" : "ALERT"}: {r.remainingCount} viable left (&le; {POOL_ALERT_THRESHOLD})
          </Badge>
        ) : (
          <Badge tone="green">{r.remainingCount} viable</Badge>
        )}
      </div>
      <Bar
        value={r.remainingCount}
        max={Math.max(1, r.totalViable)}
        tone={tone}
        label={`${r.role}: ${r.remainingCount} of ${r.totalViable} viable champions remain`}
      />
      <div className="pool-meta">
        {r.remainingCount}/{r.totalViable} viable remain - burned by Fearless: {r.burnedByFearless.length} - pressure {fmtPct(r.burnRatio, 0)}
      </div>
      <ul className="chips">
        {r.remainingViable.map((p) => {
          const c = ds.roster.championsById.get(p.championId);
          return (
            <li key={p.championId} className="chip" title={`comfort ${fmtPct(p.comfort, 0)}`}>
              {c && <Glyph champion={c} size={22} decorative />}
              {championName(ds, p.championId)} <span className="muted">{fmtPct(p.comfort, 0)}</span>
            </li>
          );
        })}
        {r.remainingViable.length === 0 && <li className="chip chip-empty">no viable champion left</li>}
      </ul>
      {r.burnedByFearless.length > 0 && (
        <div className="muted small">Burned: {r.burnedByFearless.map((id) => championName(ds, id)).join(", ")}</div>
      )}
    </div>
  );
}

function TeamPanel({ report, side }: { report: TeamPoolPressureReport; side: "blue" | "red" }) {
  return (
    <Card
      title={
        <>
          <span className={`side-dot dot-${side}`} aria-hidden="true" /> {side === "blue" ? "Blue" : "Red"} - {report.teamName}
        </>
      }
      actions={<Badge tone={report.overallSeverity === "healthy" ? "green" : report.overallSeverity === "critical" ? "red" : "amber"}>{report.overallSeverity}</Badge>}
    >
      {ROLES.map((role) => (
        <RoleRow key={role} r={report.byRole[role]} />
      ))}
    </Card>
  );
}

export function PoolView() {
  const { state } = useStore();
  const [threshold, setThreshold] = useState(0.65);
  const reports = useMemo(() => poolReports(state, { comfortThreshold: threshold, warningThreshold: POOL_ALERT_THRESHOLD }), [state, threshold]);
  const alerts = [...reports.blue.collapseAlerts, ...reports.red.collapseAlerts];
  return (
    <div className="stack">
      <Card title="Pool Pressure">
        <p>
          For each team and role: how many <em>viable</em> champions (player comfort &ge; {fmtPct(threshold, 0)}) remain after the Fearless locks of Game{" "}
          {reports.blue.gameNumber}. An alert appears when a role has {POOL_ALERT_THRESHOLD} or fewer viable champions left.
        </p>
        <label className="inline-field">
          Viability threshold (comfort)
          <input type="range" min={0.4} max={0.9} step={0.05} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
          <strong>{fmtPct(threshold, 0)}</strong>
        </label>
        {alerts.length > 0 ? (
          <div className="alert alert-amber" role="status">
            <strong>{alerts.length} pool alert(s)</strong>
            <ul>
              {alerts.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="alert alert-green" role="status">
            No role is at or below {POOL_ALERT_THRESHOLD} viable champions.
          </div>
        )}
      </Card>
      <div className="two-col">
        <TeamPanel report={reports.blue} side="blue" />
        <TeamPanel report={reports.red} side="red" />
      </div>
    </div>
  );
}
