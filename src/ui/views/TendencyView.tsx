import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { championName, teamName } from "../../app/dataset.ts";
import { evidenceSeries, rivalTendencies } from "../../app/selectors.ts";
import type { AppState } from "../../app/state.ts";
import type { RankedTendency, FearlessShiftEntry } from "../../engine/stats.ts";
import { ROLES, type HistoricalSeries, type Role, type Side } from "../../engine/types.ts";
import { Badge, Card, Glyph, WilsonRange, fmtPct, TableScroll } from "../kit.tsx";
import { useStore } from "../store.tsx";

interface Evidence {
  readonly title: string;
  readonly ids: readonly string[];
}

function gameLine(state: AppState, s: HistoricalSeries, teamId: string): string[] {
  const ds = state.dataset;
  return s.games
    .filter((g) => g.blueTeamId === teamId || g.redTeamId === teamId)
    .map((g) => {
      const side: Side = g.blueTeamId === teamId ? "blue" : "red";
      const opp = teamName(ds, side === "blue" ? g.redTeamId : g.blueTeamId);
      const picks = g.actions.filter((a) => a.side === side && a.action === "pick").map((a) => championName(ds, a.championId));
      const bans = g.actions.filter((a) => a.side === side && a.action === "ban").map((a) => championName(ds, a.championId));
      const result = g.winnerSide ? (g.winnerSide === side ? "won" : "lost") : "no result";
      return `G${g.gameNumber} (${side}, vs ${opp}, ${result}) picks: ${picks.join(", ") || "-"} | bans: ${bans.join(", ") || "-"}`;
    });
}

function EvidenceDrawer({ evidence, openerRef, onClose }: { evidence: Evidence; openerRef: RefObject<HTMLElement | null>; onClose: () => void }) {
  const { state } = useStore();
  const list = useMemo(() => evidenceSeries(state, evidence.ids), [state, evidence]);
  const closeRef = useRef<HTMLButtonElement>(null);
  // Move focus to Close whenever the drawer opens or switches evidence.
  useEffect(() => {
    if (evidence) closeRef.current?.focus();
  }, [evidence]);
  // Give focus back to the latest active opener when the drawer closes.
  useEffect(() => {
    return () => {
      const opener = openerRef.current;
      if (opener?.isConnected && !(opener as HTMLButtonElement).disabled) opener.focus();
    };
  }, [openerRef]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const shown = list.slice(0, 40);
  return (
    <aside className="drawer" role="dialog" aria-label="Evidence drawer">
      <header className="drawer-head">
        <div>
          <h2>Evidence</h2>
          <p className="muted">{evidence.title}</p>
        </div>
        <button type="button" className="btn" ref={closeRef} onClick={onClose}>
          Close
        </button>
      </header>
      <p>
        {list.length} supporting {state.dataset.kind === "synthetic" ? "synthetic " : ""}series (open drafts below, {teamName(state.dataset, state.rivalTeamId)} view).
      </p>
      <ul className="evidence-list">
        {shown.map((s) => (
          <li key={s.seriesId}>
            <strong>{s.seriesId}</strong> <Badge tone="grey">{s.patch}</Badge> <Badge tone="grey">{s.format}</Badge>
            <ul>
              {gameLine(state, s, state.rivalTeamId).map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {list.length > shown.length && <p className="muted">...and {list.length - shown.length} more series.</p>}
    </aside>
  );
}

function RateTable({
  title,
  rows,
  label,
  onEvidence,
  glyph,
  emptyHint = "Widen Patch, Side, Game phase or Role to see rival tendencies again.",
}: {
  title: string;
  rows: readonly RankedTendency[];
  label: (key: string) => string;
  onEvidence: (e: Evidence, trigger: HTMLElement) => void;
  glyph?: (key: string) => React.ReactNode;
  emptyHint?: string;
}) {
  return (
    <Card title={title}>
      {rows.length === 0 ? (
        <div className="empty-state">
          <strong>No data for the current filters.</strong>
          <p>{emptyHint}</p>
        </div>
      ) : (
        <TableScroll label={title}>
          <table className="data">
            <thead>
              <tr>
                <th>Tendency</th>
                <th className="num">Rate</th>
                <th className="num">n</th>
                <th>95% Wilson interval</th>
                <th>Evidence</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>
                    {glyph?.(r.key)} {label(r.key)}
                  </td>
                  <td className="num">{fmtPct(r.estimate.proportion)}</td>
                  <td className="num">{r.estimate.total}</td>
                  <td className="wilson-cell">
                    <WilsonRange est={r.estimate} />
                    <span className="small">
                      [{fmtPct(r.estimate.lower)}, {fmtPct(r.estimate.upper)}] {r.estimate.insufficientSample && <Badge tone="amber">low n</Badge>}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-small"
                      aria-label={`${r.evidenceSeriesIds.length} series: ${label(r.key)}`}
                      onClick={(e) => onEvidence({ title: `${title}: ${label(r.key)}`, ids: r.evidenceSeriesIds }, e.currentTarget)}
                    >
                      {r.evidenceSeriesIds.length} series
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Card>
  );
}

function ShiftTable({
  title,
  rows,
  label,
  emptyHint = "Widen Patch, Side, Game phase or Role to see rival tendencies again.",
}: {
  title: string;
  rows: readonly FearlessShiftEntry[];
  label: (key: string) => string;
  emptyHint?: string;
}) {
  return (
    <Card title={title}>
      {rows.length === 0 ? (
        <div className="empty-state">
          <strong>No data for the current filters.</strong>
          <p>{emptyHint}</p>
        </div>
      ) : (
        <TableScroll label={title}>
          <table className="data">
            <thead>
              <tr>
                <th>Key</th>
                <th className="num">G1</th>
                <th className="num">n(G1)</th>
                <th className="num">G3+</th>
                <th className="num">n(G3+)</th>
                <th className="num">Shift</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>{label(r.key)}</td>
                  <td className="num">{fmtPct(r.game1.proportion)}</td>
                  <td className="num">{r.game1.total}</td>
                  <td className="num">{fmtPct(r.lateGames.proportion)}</td>
                  <td className="num">{r.lateGames.total}</td>
                  <td className="num">
                    {r.delta >= 0 ? "+" : ""}
                    {(r.delta * 100).toFixed(1)} pp {r.insufficientSample && <Badge tone="amber">low n</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Card>
  );
}

export function TendencyView() {
  const { state, dispatch } = useStore();
  const ds = state.dataset;
  const f = state.filters;
  const report = useMemo(() => rivalTendencies(state), [state]);
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const evidenceOpenerRef = useRef<HTMLElement | null>(null);
  const openEvidence = (next: Evidence, trigger: HTMLElement) => {
    evidenceOpenerRef.current = trigger;
    setEvidence(next);
  };
  const roleOf = (id: string): Role | undefined => ds.roster.championsById.get(id)?.primaryRole;
  const picks = report.championPicks.filter((p) => f.role === "all" || roleOf(p.key) === f.role).slice(0, 12);
  const champLabel = (id: string) => championName(ds, id);
  const shiftChamps = report.championShiftG1VsLate.filter((e) => f.role === "all" || roleOf(e.key) === f.role).slice(0, 8);

  return (
    <div className="stack tendency-panel">
      <Card title={`Tendency Panel: ${teamName(ds, state.rivalTeamId)}`}>
        <p className="muted">
          Evidence: {report.gamesPlayed} games in {report.seriesPlayed} series (G1: {report.game1Count}, G3+: {report.lateGamesCount}). Every rate shows its sample size n and a 95% Wilson interval; rows with n &lt; 8 are flagged
          "low n". Open a series count to read the supporting drafts.
        </p>
        <div className="filters">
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
          <label>
            Patch
            <select value={f.patch} onChange={(e) => dispatch({ type: "setFilters", filters: { patch: e.target.value } })}>
              <option value="all">All patches</option>
              {ds.patches.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label>
            Side played
            <select value={f.side} onChange={(e) => dispatch({ type: "setFilters", filters: { side: e.target.value as Side | "all" } })}>
              <option value="all">Both sides</option>
              <option value="blue">Blue</option>
              <option value="red">Red</option>
            </select>
          </label>
          <label>
            Game phase
            <select value={f.phase} onChange={(e) => dispatch({ type: "setFilters", filters: { phase: e.target.value as "all" | "g1" | "g3plus" } })}>
              <option value="all">All games</option>
              <option value="g1">Game 1 only</option>
              <option value="g3plus">Game 3+ only</option>
            </select>
          </label>
          <label>
            Role
            <select value={f.role} onChange={(e) => dispatch({ type: "setFilters", filters: { role: e.target.value as Role | "all" } })}>
              <option value="all">All roles</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Card>
      <RateTable
        title="Champion picks"
        rows={picks}
        label={champLabel}
        onEvidence={openEvidence}
        glyph={(id) => {
          const c = ds.roster.championsById.get(id);
          return c ? <Glyph champion={c} size={22} /> : null;
        }}
      />
      <div className="two-col">
        <RateTable title="First-round bans made" rows={report.firstRoundBansMade.filter((b) => f.role === "all" || roleOf(b.key) === f.role).slice(0, 8)} label={champLabel} onEvidence={openEvidence} />
        <RateTable
          title="Archetype of picks (share of games)"
          rows={report.archetypePicks.slice(0, 7)}
          label={(k) => k}
          onEvidence={openEvidence}
          emptyHint="Widen Patch, Side or Game phase to see archetype tendencies again. The Role filter does not apply to this table."
        />
      </div>
      <div className="two-col">
        <ShiftTable
          title="Archetype shift: Game 1 vs Game 3+"
          rows={report.archetypeShiftG1VsLate.slice(0, 7)}
          label={(k) => k}
          emptyHint="Widen Patch, Side or Game phase to see archetype shifts again. The Role filter does not apply to this table."
        />
        <ShiftTable title="Champion shift: Game 1 vs Game 3+" rows={shiftChamps} label={champLabel} />
      </div>
      {evidence && <EvidenceDrawer evidence={evidence} openerRef={evidenceOpenerRef} onClose={() => setEvidence(null)} />}
    </div>
  );
}
