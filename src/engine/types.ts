export const ROLES = ["top", "jungle", "mid", "bot", "support"] as const;
export type Role = (typeof ROLES)[number];

export const ARCHETYPES = [
  "engage",
  "poke",
  "scaling",
  "pick",
  "siege",
  "skirmish",
  "protect",
] as const;
export type Archetype = (typeof ARCHETYPES)[number];

export const PATCHES = ["P1", "P2", "P3"] as const;
/** Patch identifier. Synthetic data uses P1..P3; imported DF v1 data may use any non-empty label. */
export type PatchId = string;
export type SyntheticPatchId = (typeof PATCHES)[number];

export type Side = "blue" | "red";
export type DraftActionType = "ban" | "pick";
export type DraftPhase = "ban1" | "pick1" | "ban2" | "pick2";
export type SeriesFormat = "bo1" | "bo3" | "bo5";

/**
 * Fearless Draft variants:
 * - "shared" (Hard Fearless): any champion picked in a previous game is locked for both teams.
 * - "per_team" (Soft Fearless): any champion picked in a previous game is locked only for the team that picked it.
 * - "off": standard draft with no cross-game locks.
 */
export type FearlessMode = "shared" | "per_team" | "off";

export interface DraftSlot {
  readonly order: number;
  readonly phase: DraftPhase;
  readonly side: Side;
  readonly action: DraftActionType;
}

export interface Champion {
  readonly id: string;
  readonly name: string;
  readonly primaryRole: Role;
  readonly flexRoles: readonly Role[];
  readonly archetypes: readonly Archetype[];
  /** Meta strength per patch from 1 (niche) to 5 (S-tier). */
  readonly metaTier: Readonly<Record<PatchId, number>>;
}

export interface PlayerComfort {
  readonly championId: string;
  /** Comfort rating in [0, 1]. */
  readonly comfort: number;
}

export interface Player {
  readonly id: string;
  readonly handle: string;
  readonly role: Role;
  readonly pool: readonly PlayerComfort[];
}

export interface Team {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  readonly players: Readonly<Record<Role, Player>>;
}

export interface DraftAction {
  readonly order: number;
  readonly side: Side;
  readonly action: DraftActionType;
  readonly championId: string;
  readonly role?: Role;
}

export interface GameDraftState {
  readonly gameNumber: number;
  readonly blueTeamId: string;
  readonly redTeamId: string;
  readonly actions: readonly DraftAction[];
  readonly winnerSide?: Side;
}

export interface SeriesConfig {
  readonly format: SeriesFormat;
  readonly fearlessMode: FearlessMode;
  readonly draftOrder: readonly DraftSlot[];
}

export interface SeriesState {
  readonly seriesId: string;
  readonly patch: PatchId;
  readonly config: SeriesConfig;
  readonly games: readonly GameDraftState[];
  readonly currentGameIndex: number;
  readonly history: readonly (readonly GameDraftState[])[];
  readonly future: readonly (readonly GameDraftState[])[];
}

export interface HistoricalSeries {
  readonly seriesId: string;
  readonly patch: PatchId;
  readonly format: SeriesFormat;
  readonly fearlessMode: FearlessMode;
  readonly games: readonly GameDraftState[];
}

export type DraftErrorCode =
  | "GAME_COMPLETE"
  | "WRONG_SIDE"
  | "WRONG_ACTION"
  | "UNKNOWN_CHAMPION"
  | "DUPLICATE_IN_GAME"
  | "FEARLESS_LOCKED"
  | "INVALID_GAME_STATE"
  | "INVALID_DRAFT_ORDER"
  | "INVALID_SERIES_CONFIG"
  | "INVALID_ACTION"
  | "SERIES_COMPLETE";

export interface ValidationResult {
  readonly valid: boolean;
  readonly code?: DraftErrorCode;
  readonly message?: string;
}

export interface WilsonEstimate {
  readonly successes: number;
  readonly total: number;
  readonly proportion: number;
  readonly lower: number;
  readonly upper: number;
  readonly betaSmoothed: number;
  readonly insufficientSample: boolean;
}
