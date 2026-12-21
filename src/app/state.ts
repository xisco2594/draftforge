import type { ActiveDataset } from "./dataset.ts";
import { DEFAULT_FILTERS, type TendencyFilters } from "./filters.ts";
import {
  DraftValidationError,
  applyAction,
  completeGameAndAdvance,
  createSeries,
  getNextSlot,
  redo,
  undo,
} from "../engine/fearless.ts";
import type { FearlessMode, Role, SeriesFormat, SeriesState, Side } from "../engine/types.ts";
import type { SavedSeries } from "../io/seriesFile.ts";

export interface Notice {
  readonly kind: "info" | "success" | "error";
  readonly text: string;
}

export interface AppState {
  readonly dataset: ActiveDataset;
  readonly series: SeriesState;
  /** The team the coach works for and the scouted rival (both always exist in the dataset). */
  readonly ourTeamId: string;
  readonly rivalTeamId: string;
  readonly whatIfChampionId: string | null;
  readonly filters: TendencyFilters;
  readonly notice: Notice | null;
  /** Counter used to build unique series ids for new series. */
  readonly seriesCounter: number;
}

export interface NewSeriesInput {
  readonly format: SeriesFormat;
  readonly fearlessMode: FearlessMode;
  readonly patch: string;
  readonly ourTeamId: string;
  readonly rivalTeamId: string;
  readonly ourSide: Side;
}

export type Action =
  | { readonly type: "pick"; readonly championId: string; readonly role?: Role }
  | { readonly type: "undo" }
  | { readonly type: "redo" }
  | { readonly type: "completeGame"; readonly winner: Side }
  | { readonly type: "newSeries"; readonly input: NewSeriesInput }
  | { readonly type: "loadSaved"; readonly saved: SavedSeries }
  | { readonly type: "setDataset"; readonly dataset: ActiveDataset }
  | { readonly type: "setRival"; readonly teamId: string }
  | { readonly type: "setWhatIf"; readonly championId: string | null }
  | { readonly type: "setFilters"; readonly filters: Partial<TendencyFilters> }
  | { readonly type: "notice"; readonly notice: Notice | null };

export function defaultTeams(dataset: ActiveDataset): { ourTeamId: string; rivalTeamId: string } {
  const p = dataset.planted;
  if (p && dataset.roster.teamsById.has(p.r1BanTeamId) && dataset.roster.teamsById.has(p.signatureTeamId)) {
    return { ourTeamId: p.r1BanTeamId, rivalTeamId: p.signatureTeamId };
  }
  const [a, b] = dataset.roster.teams;
  return { ourTeamId: a?.id ?? "", rivalTeamId: b?.id ?? a?.id ?? "" };
}

export function newSeriesId(counter: number): string {
  return `live-${String(counter).padStart(3, "0")}`;
}

export function createInitialState(dataset: ActiveDataset): AppState {
  const { ourTeamId, rivalTeamId } = defaultTeams(dataset);
  return {
    dataset,
    series: createSeries({
      seriesId: newSeriesId(1),
      patch: dataset.patches[0] ?? "P1",
      blueTeamId: ourTeamId,
      redTeamId: rivalTeamId,
      format: "bo5",
      fearlessMode: dataset.fearlessMode,
    }),
    ourTeamId,
    rivalTeamId,
    whatIfChampionId: dataset.planted?.signatureG1ChampionId ?? null,
    filters: DEFAULT_FILTERS,
    notice: null,
    seriesCounter: 1,
  };
}

function errorNotice(e: unknown): Notice {
  if (e instanceof DraftValidationError) return { kind: "error", text: e.message };
  return { kind: "error", text: e instanceof Error ? e.message : String(e) };
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "pick": {
      try {
        const slot = getNextSlot(state.series);
        if (!slot) return { ...state, notice: { kind: "error", text: "This game's draft is complete. Record the winner to continue." } };
        const champ = state.dataset.roster.championsById.get(action.championId);
        const role = action.role ?? (slot.action === "pick" ? champ?.primaryRole : undefined);
        const next = applyAction(
          state.series,
          { side: slot.side, action: slot.action, championId: action.championId, ...(role ? { role } : {}) },
          new Set(state.dataset.roster.championsById.keys())
        );
        return { ...state, series: next, notice: null };
      } catch (e) {
        return { ...state, notice: errorNotice(e) };
      }
    }
    case "undo": {
      const next = undo(state.series);
      return next === state.series ? { ...state, notice: { kind: "info", text: "Nothing to undo." } } : { ...state, series: next, notice: null };
    }
    case "redo": {
      const next = redo(state.series);
      return next === state.series ? { ...state, notice: { kind: "info", text: "Nothing to redo." } } : { ...state, series: next, notice: null };
    }
    case "completeGame": {
      try {
        return { ...state, series: completeGameAndAdvance(state.series, action.winner), notice: null };
      } catch (e) {
        return { ...state, notice: errorNotice(e) };
      }
    }
    case "newSeries": {
      const i = action.input;
      if (i.ourTeamId === i.rivalTeamId) {
        return { ...state, notice: { kind: "error", text: "Choose two different teams." } };
      }
      if (!state.dataset.roster.teamsById.has(i.ourTeamId) || !state.dataset.roster.teamsById.has(i.rivalTeamId)) {
        return { ...state, notice: { kind: "error", text: "Unknown team." } };
      }
      const counter = state.seriesCounter + 1;
      const blue = i.ourSide === "blue" ? i.ourTeamId : i.rivalTeamId;
      const red = i.ourSide === "blue" ? i.rivalTeamId : i.ourTeamId;
      return {
        ...state,
        series: createSeries({
          seriesId: newSeriesId(counter),
          patch: i.patch,
          blueTeamId: blue,
          redTeamId: red,
          format: i.format,
          fearlessMode: i.fearlessMode,
        }),
        ourTeamId: i.ourTeamId,
        rivalTeamId: i.rivalTeamId,
        seriesCounter: counter,
        notice: { kind: "success", text: `New ${i.format.toUpperCase()} series started (Fearless: ${i.fearlessMode}).` },
      };
    }
    case "loadSaved": {
      return {
        ...state,
        series: action.saved.series,
        ourTeamId: action.saved.ourTeamId,
        rivalTeamId: action.saved.rivalTeamId,
        seriesCounter: state.seriesCounter + 1,
        notice: { kind: "success", text: `Series "${action.saved.series.seriesId}" loaded (${action.saved.series.games.length} game(s)).` },
      };
    }
    case "setDataset": {
      const fresh = createInitialState(action.dataset);
      return {
        ...fresh,
        seriesCounter: state.seriesCounter + 1,
        notice: {
          kind: "success",
          text: `Active dataset: ${action.dataset.label}. A new series was started.`,
        },
      };
    }
    case "setRival": {
      if (!state.dataset.roster.teamsById.has(action.teamId)) return state;
      return { ...state, rivalTeamId: action.teamId };
    }
    case "setWhatIf":
      return { ...state, whatIfChampionId: action.championId };
    case "setFilters":
      return { ...state, filters: { ...state.filters, ...action.filters } };
    case "notice":
      return { ...state, notice: action.notice };
  }
}
