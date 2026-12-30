import { useState } from "react";
import { buildSyntheticActiveDataset } from "../../app/dataset.ts";
import { DF_V1_COLUMNS, datasetToDfV1Csv, datasetToDfV1Json, parseDfV1, type ImportResult } from "../../io/dfv1.ts";
import type { FearlessMode } from "../../engine/types.ts";
import { downloadText, readFileText } from "../download.ts";
import { Badge, Card } from "../kit.tsx";
import { useStore } from "../store.tsx";

/** Stable React keys for a bounded issue list: location + message + occurrence number (identical issues stay distinct). */
function keyIssues<T extends { where: string; message: string }>(issues: readonly T[]): { issue: T; key: string }[] {
  const seen = new Map<string, number>();
  return issues.map((issue) => {
    const base = `${issue.where}\u0000${issue.message}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { issue, key: `${base}\u0000${n}` };
  });
}

export function DataImportView() {
  const { state, dispatch } = useStore();
  const ds = state.dataset;
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [mode, setMode] = useState<FearlessMode>("shared");
  const [result, setResult] = useState<ImportResult | null>(null);

  function runImport(source: string) {
    const res = parseDfV1(source, { fearlessMode: mode, label: fileName ? `Imported: ${fileName}` : undefined });
    setResult(res);
    if (res.ok) dispatch({ type: "setDataset", dataset: res.dataset });
  }

  return (
    <div className="stack">
      <Card title="Active dataset" actions={<Badge tone={ds.kind === "synthetic" ? "cyan" : "amber"}>{ds.kind}</Badge>}>
        <p>{ds.label}</p>
        <p className="muted">
          {ds.roster.teams.length} teams, {ds.roster.champions.length} champions, {ds.series.length} historical series, patches {ds.patches.join(", ") || "-"}, Fearless {ds.fearlessMode}.
        </p>
        {ds.notes.length > 0 && (
          <ul className="small muted">
            {ds.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        <div className="btn-row">
          <button
            type="button"
            className="btn"
            disabled={ds.kind === "synthetic"}
            onClick={() => {
              dispatch({ type: "setDataset", dataset: buildSyntheticActiveDataset() });
              setResult(null);
            }}
          >
            Back to the default synthetic dataset
          </button>
        </div>
      </Card>

      <Card title="Import a DraftForge v1 (DF v1) dataset">
        <p className="muted">
          One row per draft action. CSV header: <code>{DF_V1_COLUMNS.join(",")}</code>. JSON: <code>{"{ \"schema\": \"draftforge/v1\", \"fearless_mode\": \"shared\", \"rows\": [ ... ] }"}</code> or a bare array of rows. Validation is strict
          and reports every problem by line or row. Data stays in your browser. Importing replaces the active dataset and starts a new series (save your series first).
        </p>
        <div className="filters">
          <label className="file-field">
            Choose a .json or .csv file
            <input
              type="file"
              accept=".json,.csv,application/json,text/csv"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setFileName(file.name);
                setText(await readFileText(file));
                setResult(null);
                e.target.value = "";
              }}
            />
          </label>
          <label>
            Fearless mode of this data (CSV; JSON may override)
            <select value={mode} onChange={(e) => setMode(e.target.value as FearlessMode)}>
              <option value="shared">shared (hard)</option>
              <option value="per_team">per_team (soft)</option>
              <option value="off">off</option>
            </select>
          </label>
        </div>
        <label className="block">
          Or paste DF v1 JSON / CSV{fileName ? ` (loaded: ${fileName})` : ""}
          <textarea rows={9} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} placeholder={`${DF_V1_COLUMNS.join(",")}\ns001,1,P1,Team Alpha,Team Bravo,blue,1,blue,ban,Aurelith,`} />
        </label>
        <div className="btn-row">
          <button type="button" className="btn btn-primary" onClick={() => runImport(text)}>
            Validate and import
          </button>
          <button type="button" className="btn" onClick={() => downloadText("draftforge-df-v1-sample.json", "application/json", datasetToDfV1Json(ds, 12))}>
            Download sample JSON (12 series)
          </button>
          <button type="button" className="btn" onClick={() => downloadText("draftforge-df-v1-sample.csv", "text/csv", datasetToDfV1Csv(ds, 12))}>
            Download sample CSV (12 series)
          </button>
        </div>
        {result?.ok && (
          <div className="alert alert-green" role="status" data-testid="import-ok">
            <strong>Import OK.</strong> {result.stats.rows} rows, {result.stats.series} series, {result.stats.games} games, {result.stats.teams} teams, {result.stats.champions} champions. The dataset is now active.
            {result.warnings.length > 0 && (
              <ul className="small">
                {result.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        {result && !result.ok && (
          <div className="alert alert-red empty-state-error" role="alert" data-testid="import-errors">
            <strong>Import rejected: {result.issues.length + result.hiddenIssueCount} problem(s). Nothing was changed.</strong>
            <p>Fix the listed lines, or download a sample file and import that instead.</p>
            <ul>
              {keyIssues(result.issues).map(({ issue: i, key }) => (
                <li key={key}>
                  <code>{i.where}</code>: {i.message}
                </li>
              ))}
            </ul>
            {result.hiddenIssueCount > 0 && <p>...and {result.hiddenIssueCount} more.</p>}
          </div>
        )}
      </Card>
    </div>
  );
}
