import { useEffect, useMemo, useRef, useState } from "react";
import { championViews, currentTeams, seriesScoreLine, poolReports } from "../../app/selectors.ts";
import { championName, teamName } from "../../app/dataset.ts";
import { getNextSlot, getSeriesScore, maxGamesForFormat } from "../../engine/fearless.ts";
import { ROLES, type FearlessMode, type GameDraftState, type Role, type SeriesFormat, type Side } from "../../engine/types.ts";
import type { AppState } from "../../app/state.ts";
import { parseSavedSeries, serializeSeries } from "../../io/seriesFile.ts";
import { downloadText, readFileText } from "../download.ts";
import { Badge, Card, Glyph } from "../kit.tsx";
import { useStore } from "../store.tsx";

const FORMATS: readonly SeriesFormat[] = ["bo1", "bo3", "bo5"];
const FEARLESS: readonly { id: FearlessMode; label: string }[] = [
  { id: "shared", label: "Shared (hard): picks are locked for both teams" },
  { id: "per_team", label: "Per team (soft): picks are locked for the team that played them" },
  { id: "off", label: "Off: standard draft" },
];
const ROLE_LABELS: Record<Role, string> = {
  top: "Top",
  jungle: "Jgl",
  mid: "Mid",
  bot: "Bot",
  support: "Sup",
};

/**
 * Initial values of the Series setup form, always derived from the store (the single source of truth):
 * format, Fearless mode, patch and teams of the current series, and the side our team plays in Game 1.
 */
export function seriesSetupDefaults(state: AppState) {
  const game1 = state.series.games[0];
  const ourSide: Side = game1?.redTeamId === state.ourTeamId ? "red" : "blue";
  return {
    format: state.series.config.format,
    fearless: state.series.config.fearlessMode,
    patch: state.series.patch,
    our: state.ourTeamId,
    rival: state.rivalTeamId,
    ourSide,
  };
}

/** The form keeps local draft state, so it is remounted (and re-initialised from the store) whenever the series, teams or dataset change. */
export function seriesSetupKey(state: AppState): string {
  return [state.seriesCounter, state.series.seriesId, state.dataset.label, state.ourTeamId, state.rivalTeamId].join("|");
}

export function SeriesSetup() {
  const { state, dispatch } = useStore();
  const ds = state.dataset;
  const init = seriesSetupDefaults(state);
  const { blueTeam, redTeam } = currentTeams(state);
  const [format, setFormat] = useState<SeriesFormat>(init.format);
  const [fearless, setFearless] = useState<FearlessMode>(init.fearless);
  const [patch, setPatch] = useState(init.patch);
  const [our, setOur] = useState(init.our);
  const [rival, setRival] = useState(init.rival);
  const [ourSide, setOurSide] = useState<Side>(init.ourSide);
  // The current series' patch must always be selectable, even when the dataset does not list it (for example a loaded file).
  const patches = ds.patches.includes(state.series.patch) ? ds.patches : [state.series.patch, ...ds.patches];
  return (
    <details className="setup-drawer">
      <summary className="setup-summary">
        <span className="setup-summary-main">
          <strong className="setup-title">Series setup</strong><Badge tone={ds.kind === "synthetic" ? "cyan" : "amber"}>{ds.kind === "synthetic" ? "synthetic" : "imported"}</Badge>
          <span className="setup-pill">{state.series.config.format.toUpperCase()}</span>
          <span className="setup-pill">Fearless {state.series.config.fearlessMode}</span>
          <span className="setup-pill">Patch {state.series.patch}</span>
          <span className="setup-matchup">
            <span className="side-dot dot-blue" aria-hidden="true" />
            <span>{blueTeam.name}</span>
            <span className="muted">vs</span>
            <span className="side-dot dot-red" aria-hidden="true" />
            <span>{redTeam.name}</span>
          </span>
        </span>
        <span className="setup-summary-right">
          <Badge tone="grey">{state.series.seriesId}</Badge>
          <span className="setup-toggle-pill">Configure</span>
        </span>
      </summary>
      <div className="setup-body">
        <form
          className="grid-form"
          onSubmit={(e) => {
            e.preventDefault();
            dispatch({ type: "newSeries", input: { format, fearlessMode: fearless, patch, ourTeamId: our, rivalTeamId: rival, ourSide } });
          }}
        >
          <label>
            Format
            <select value={format} onChange={(e) => setFormat(e.target.value as SeriesFormat)}>
              {FORMATS.map((f) => (
                <option key={f} value={f}>
                  {f === "bo1" ? "Bo1" : f === "bo3" ? "Bo3" : "Bo5"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Fearless mode
            <select value={fearless} onChange={(e) => setFearless(e.target.value as FearlessMode)}>
              {FEARLESS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Patch
            <select value={patch} onChange={(e) => setPatch(e.target.value)}>
              {patches.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label>
            Our team
            <select value={our} onChange={(e) => setOur(e.target.value)}>
              {ds.roster.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Rival team
            <select value={rival} onChange={(e) => setRival(e.target.value)}>
              {ds.roster.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Our side in Game 1
            <select value={ourSide} onChange={(e) => setOurSide(e.target.value as Side)}>
              <option value="blue">Blue</option>
              <option value="red">Red</option>
            </select>
          </label>
          <div className="form-actions">
            <button type="submit" className="btn btn-primary">
              Start new series
            </button>
            <span className="muted">Starting a new series discards the current one (use Save JSON first).</span>
          </div>
        </form>
      </div>
    </details>
  );
}

function GameCard({ game, index }: { game: GameDraftState; index: number }) {
  const { state } = useStore();
  const ds = state.dataset;
  const isCurrent = index === state.series.currentGameIndex;
  const slots = state.series.config.draftOrder;
  const nextSlot = getNextSlot(state.series);
  const sideBlock = (side: Side) => {
    const teamId = side === "blue" ? game.blueTeamId : game.redTeamId;
    const bans = game.actions.filter((a) => a.side === side && a.action === "ban");
    const picks = game.actions.filter((a) => a.side === side && a.action === "pick");
    const banSlots = slots.filter((s) => s.side === side && s.action === "ban").length;
    const pickSlots = slots.filter((s) => s.side === side && s.action === "pick").length;
    const cell = (a: { championId: string } | undefined, key: string, extra: string | undefined, slotIndex: number, action: "ban" | "pick") => {
      const champ = a ? ds.roster.championsById.get(a.championId) : undefined;
      const filledCount = action === "ban" ? bans.length : picks.length;
      const isNext = Boolean(isCurrent && !champ && nextSlot && nextSlot.side === side && nextSlot.action === action && filledCount === slotIndex);
      return (
        <li key={key} className={["slot", action === "ban" ? "slot-ban" : "slot-pick", champ ? "filled" : "", isNext ? "next" : ""].filter(Boolean).join(" ")} title={champ ? champ.name : "empty"}>
          {champ ? <Glyph champion={champ} size={30} decorative className="slot-portrait" /> : <span className="slot-empty" role="img" aria-label="empty slot" />}
          {champ && <span className="slot-name">{champ.name}</span>}
          {extra && champ && <span className="slot-role">{extra}</span>}
        </li>
      );
    };
    return (
      <div className={`side side-${side}`}>
        <h4>
          <span className={`side-dot dot-${side}`} aria-hidden="true" /> {side === "blue" ? "Blue" : "Red"} - {teamName(ds, teamId)}
          {game.winnerSide === side && <Badge tone="green">Winner</Badge>}
        </h4>
        <div className="slot-label">Bans</div>
        <ul className="slots" aria-label={`${side === "blue" ? "Blue" : "Red"} bans, Game ${game.gameNumber}`}>
          {Array.from({ length: banSlots }, (_, i) => cell(bans[i], `b${i}`, undefined, i, "ban"))}
        </ul>
        <div className="slot-label">Picks</div>
        <ul className="slots" aria-label={`${side === "blue" ? "Blue" : "Red"} picks, Game ${game.gameNumber}`}>
          {Array.from({ length: pickSlots }, (_, i) => cell(picks[i], `p${i}`, picks[i]?.role, i, "pick"))}
        </ul>
      </div>
    );
  };
  return (
    <div className={isCurrent ? "game-card current" : "game-card"} aria-current={isCurrent ? "true" : undefined}>
      <h3>
        Game {game.gameNumber} {isCurrent && <Badge tone="grey">current</Badge>}{" "}
        <span className="muted num">
          {game.actions.length}/{slots.length} actions
        </span>
      </h3>
      <div className="sides">
        {sideBlock("blue")}
        {sideBlock("red")}
      </div>
    </div>
  );
}

const ORDER_PHASES = [
  ["ban1", "Ban 1"],
  ["pick1", "Pick 1"],
  ["ban2", "Ban 2"],
  ["pick2", "Pick 2"],
] as const;

function DraftOrderStrip() {
  const { state } = useStore();
  const { game, nextSlot } = currentTeams(state);
  const order = state.series.config.draftOrder;
  return (
    <ol className="order-strip" aria-label="Draft order">
      {ORDER_PHASES.map(([phase, label]) => {
        const inPhase = order.filter((s) => s.phase === phase);
        if (inPhase.length === 0) return null;
        return (
          <li key={phase} className="order-phase">
            <span className="phase-label">{label}</span>
            <ol className="order-chips" aria-label={label}>
              {inPhase.map((s) => {
                const done = game.actions.length >= s.order;
                const next = nextSlot?.order === s.order;
                return (
                  <li
                    key={s.order}
                    className={`order-chip side-${s.side} ${s.action} ${done ? "done" : ""} ${next ? "next" : ""}`}
                    aria-current={next ? "step" : undefined}
                    title={`${s.order}. ${s.side} ${s.action}`}
                  >
                    <span className="order-n">{s.order}</span>
                    <span className="order-side">{s.side === "blue" ? "Blue" : "Red"}</span>
                    <span className="order-action">{s.action}</span>
                    <span className="sr-only">{done ? " (done)" : next ? " (next)" : " (pending)"}</span>
                  </li>
                );
              })}
            </ol>
          </li>
        );
      })}
    </ol>
  );
}

function ChampionPicker() {
  const { state, dispatch } = useStore();
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<Role | "all">("all");
  const searchRef = useRef<HTMLInputElement>(null);
  const views = useMemo(() => championViews(state), [state]);
  const { nextSlot } = currentTeams(state);
  const q = query.trim().toLowerCase();
  const shown = views.filter((v) => (role === "all" || v.champion.primaryRole === role) && (q === "" || v.champion.name.toLowerCase().includes(q)));
  const lockedCount = views.filter((v) => v.lockedFor.length > 0).length;
  return (
    <Card
      title={
        nextSlot
          ? `Champion Pool · ${nextSlot.side === "blue" ? "Blue" : "Red"} ${nextSlot.action} (${nextSlot.order}/${state.series.config.draftOrder.length})`
          : "Champion Pool · Draft complete"
      }
      actions={<Badge tone={lockedCount > 0 ? "amber" : "grey"}>{lockedCount} Fearless-locked</Badge>}
    >
      <div className="picker-tools">
        <input ref={searchRef} type="search" aria-label="Search champion" placeholder="Search champion..." value={query} onChange={(e) => setQuery(e.target.value)} />
        <fieldset className="role-pills" aria-label="Filter by role">
          <button type="button" className={role === "all" ? "role-pill active" : "role-pill"} aria-pressed={role === "all"} onClick={() => setRole("all")}>
            All
          </button>
          {ROLES.map((r) => (
            <button
              key={r}
              type="button"
              className={role === r ? `role-pill role-${r} active` : `role-pill role-${r}`}
              aria-pressed={role === r}
              onClick={() => setRole(r)}
            >
              <span className={`role-dot role-${r}`} aria-hidden="true" />
              {ROLE_LABELS[r]}
            </button>
          ))}
        </fieldset>
      </div>
      {shown.length === 0 ? (
        <div className="empty-state" role="status">
          <strong>No champions match.</strong>
          <p>Clear the search or choose All to see the full champion pool, then continue the ban or pick.</p>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => {
              setQuery("");
              setRole("all");
              searchRef.current?.focus();
            }}
          >
            Show all champions
          </button>
        </div>
      ) : (
        <ul className="champ-grid champion-list">
          {shown.map((v) => {
            const disabled = v.status.kind !== "available";
            const cls = ["champ", `role-${v.champion.primaryRole}`, v.status.kind === "used" ? "is-used" : "", v.lockedFor.length > 0 ? "is-locked" : ""].filter(Boolean).join(" ");
            const lockText =
              v.lockedFor.length === 2 ? "LOCKED (both)" : v.lockedFor[0] === "blue" ? "LOCKED (Blue)" : v.lockedFor[0] === "red" ? "LOCKED (Red)" : "";
            return (
              <li key={v.champion.id}>
                <button
                  type="button"
                  className={cls}
                  disabled={disabled}
                  onClick={() => dispatch({ type: "pick", championId: v.champion.id })}
                  title={v.status.kind === "available" ? "Select" : "detail" in v.status ? v.status.detail : ""}
                >
                  <Glyph champion={v.champion} size={36} decorative />
                  <span className="champ-name">{v.champion.name}</span>{" "}
                  <span className={`champ-meta role-tag-${v.champion.primaryRole}`}>{v.champion.primaryRole}</span>{" "}
                  {lockText && (
                    <span className="lock-tag">
                      {lockText}
                      {v.pickedInGame ? ` G${v.pickedInGame}` : ""}
                    </span>
                  )}
                  {v.status.kind === "used" && <span className="lock-tag used-tag">USED</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function NextActionBar() {
  const { state, dispatch } = useStore();
  const { game, blueTeam, redTeam, nextSlot } = currentTeams(state);
  const score = getSeriesScore(state.series);
  const lockedCount = useMemo(() => championViews(state).filter((v) => v.lockedFor.length > 0).length, [state]);
  const totalSlots = state.series.config.draftOrder.length;
  return (
    <section className="next-action-bar" aria-label="Next action">
      <div className="next-action-info">
        <span className="next-kicker">Next action</span>
        {nextSlot ? (
          <>
            <span className="next-step num">
              Step {nextSlot.order}/{totalSlots}
            </span>
            <span className={`side-dot dot-${nextSlot.side}`} aria-hidden="true" />
            <strong>{nextSlot.side === "blue" ? blueTeam.name : redTeam.name}</strong>
            <span className={`next-verb side-text-${nextSlot.side}`}>
              {nextSlot.side === "blue" ? "Blue" : "Red"} {nextSlot.action}
            </span>
          </>
        ) : score.finished ? (
          <strong>Series finished · {seriesScoreLine(state)}</strong>
        ) : (
          <strong>Game {game.gameNumber} draft complete · Record winner</strong>
        )}
      </div>
      <div className="next-action-controls">
        <Badge tone={lockedCount > 0 ? "amber" : "grey"}>{lockedCount} locked</Badge>
        {!nextSlot && !score.finished && game.winnerSide === undefined && (
          <>
            <button type="button" className="btn btn-small btn-blue" onClick={() => dispatch({ type: "completeGame", winner: "blue" })}>
              {blueTeam.name} won
            </button>
            <button type="button" className="btn btn-small btn-red" onClick={() => dispatch({ type: "completeGame", winner: "red" })}>
              {redTeam.name} won
            </button>
          </>
        )}
        <span className="next-progress num">{game.actions.length}/{totalSlots} done</span>
      </div>
    </section>
  );
}

export function BoardView() {
  const { state, dispatch } = useStore();
  const { game, blueTeam, redTeam, nextSlot } = currentTeams(state);
  const score = getSeriesScore(state.series);
  const ds = state.dataset;
  const complete = !nextSlot;
  const alerts = useMemo(() => {
    const p = poolReports(state);
    return [...p.blue.collapseAlerts, ...p.red.collapseAlerts];
  }, [state]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        dispatch({ type: "undo" });
      } else if (k === "y" || (k === "z" && e.shiftKey)) {
        e.preventDefault();
        dispatch({ type: "redo" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dispatch]);

  async function onLoad(file: File | undefined) {
    if (!file) return;
    const text = await readFileText(file);
    const res = parseSavedSeries(text, new Set(ds.roster.championsById.keys()), new Set(ds.roster.teamsById.keys()));
    if (res.ok) dispatch({ type: "loadSaved", saved: res.saved });
    else dispatch({ type: "notice", notice: { kind: "error", text: `Cannot load series: ${res.errors.join(" ")}` } });
  }

  return (
    <div className="board-workspace">
      <SeriesSetup key={seriesSetupKey(state)} />
      <div className="board-split board">
        <div className="board-pane">
          <Card
            title={`Series Board - ${state.series.config.format.toUpperCase()} - Fearless ${state.series.config.fearlessMode}`}
            actions={
              <div className="btn-row">
                <button type="button" className="btn" onClick={() => dispatch({ type: "undo" })} disabled={state.series.history.length === 0} title="Ctrl+Z">
                  Undo
                </button>
                <button type="button" className="btn" onClick={() => dispatch({ type: "redo" })} disabled={state.series.future.length === 0} title="Ctrl+Y">
                  Redo
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    downloadText(
                      `draftforge-series-${state.series.seriesId}.json`,
                      "application/json",
                      serializeSeries({ series: state.series, ourTeamId: state.ourTeamId, rivalTeamId: state.rivalTeamId, datasetKind: ds.kind, datasetLabel: ds.label })
                    )
                  }
                >
                  Save JSON
                </button>
                <label className="btn file-btn">
                  Load JSON
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => {
                      void onLoad(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            }
          >
            <p className="scoreline">
              <strong>{seriesScoreLine(state)}</strong> - Game {game.gameNumber} of up to {maxGamesForFormat(state.series.config.format)} - Blue {blueTeam.name} vs Red {redTeam.name}
              {score.finished && <Badge tone="green">Series finished</Badge>}
            </p>
            {alerts.length > 0 && (
              <div className="alert alert-amber" role="status">
                <strong>Pool pressure alert:</strong> {alerts.length} role(s) at or below 3 viable champions. See the Pool Pressure view.
              </div>
            )}
            <DraftOrderStrip />
            {complete && !score.finished && game.winnerSide === undefined && (
              <div className="alert alert-cyan" role="status">
                <strong>Draft complete.</strong> Record the winner to lock this game's picks and start the next one:
                <span className="btn-row">
                  <button type="button" className="btn btn-blue" onClick={() => dispatch({ type: "completeGame", winner: "blue" })}>
                    {blueTeam.name} (Blue) won
                  </button>
                  <button type="button" className="btn btn-red" onClick={() => dispatch({ type: "completeGame", winner: "red" })}>
                    {redTeam.name} (Red) won
                  </button>
                </span>
              </div>
            )}
            <div className="games">
              {state.series.games.map((g, i) => (
                <GameCard key={g.gameNumber} game={g} index={i} />
              ))}
            </div>
          </Card>
          <p className="muted small fearless-footnote">
            Picked in earlier games (Fearless-locked as the mode dictates): {Array.from(new Set(state.series.games.slice(0, state.series.currentGameIndex).flatMap((g) => g.actions.filter((a) => a.action === "pick").map((a) => championName(ds, a.championId))))).join(", ") || "none yet"}.
          </p>
        </div>
        {!(score.finished && complete) && (
          <div className="picker-pane">
            <ChampionPicker />
          </div>
        )}
      </div>
      <NextActionBar />
    </div>
  );
}
