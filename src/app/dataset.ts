import {
  ARCHETYPES,
  ROLES,
  type Champion,
  type FearlessMode,
  type HistoricalSeries,
  type Role,
  type Team,
} from "../engine/types.ts";
import { generateSyntheticDataset, type PlantedSignalsConfig } from "../synth/index.ts";

export interface DatasetRoster {
  readonly champions: readonly Champion[];
  readonly championsById: ReadonlyMap<string, Champion>;
  readonly teams: readonly Team[];
  readonly teamsById: ReadonlyMap<string, Team>;
}

export interface ActiveDataset {
  readonly kind: "synthetic" | "imported";
  readonly label: string;
  readonly roster: DatasetRoster;
  readonly series: readonly HistoricalSeries[];
  readonly patches: readonly string[];
  readonly fearlessMode: FearlessMode;
  /** Only the synthetic dataset knows its planted signals (used for sensible defaults and tests). */
  readonly planted?: PlantedSignalsConfig;
  /** Human-readable notes about how the dataset was derived (e.g. pools derived from pick frequency). */
  readonly notes: readonly string[];
}

export const DEFAULT_SYNTHETIC_SERIES_COUNT = 400;

export function sortedPatches(series: readonly HistoricalSeries[]): string[] {
  return [...new Set(series.map((s) => s.patch))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}

export function buildSyntheticActiveDataset(
  seriesCount: number = DEFAULT_SYNTHETIC_SERIES_COUNT
): ActiveDataset {
  const ds = generateSyntheticDataset({ seriesCount });
  return {
    kind: "synthetic",
    label: `Synthetic demo (seed ${ds.seed}, ${ds.series.length} series, fictional teams and champions)`,
    roster: {
      champions: ds.roster.champions,
      championsById: ds.roster.championsById,
      teams: ds.roster.teams,
      teamsById: ds.roster.teamsById,
    },
    series: ds.series,
    patches: sortedPatches(ds.series),
    fearlessMode: "shared",
    planted: ds.roster.plantedSignals,
    notes: ["Planted signals are known and verified by tests; the model is illustrative only."],
  };
}

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

export function isArchetype(value: string): boolean {
  return (ARCHETYPES as readonly string[]).includes(value);
}

export function championName(dataset: ActiveDataset, id: string): string {
  return dataset.roster.championsById.get(id)?.name ?? id;
}

export function teamName(dataset: ActiveDataset, id: string): string {
  return dataset.roster.teamsById.get(id)?.name ?? id;
}
