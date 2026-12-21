import { ROLES } from "./types.ts";
import type {
  DraftAction,
  DraftActionType,
  DraftErrorCode,
  DraftPhase,
  DraftSlot,
  FearlessMode,
  GameDraftState,
  PatchId,
  Role,
  SeriesConfig,
  SeriesFormat,
  SeriesState,
  Side,
  ValidationResult,
} from "./types.ts";

/**
 * Standard 20-step tournament draft order (10 bans + 10 picks).
 * Configurable via SeriesConfig.draftOrder.
 */
export const DEFAULT_DRAFT_ORDER: readonly DraftSlot[] = [
  // Ban Phase 1 (B1 R1 B2 R2 B3 R3)
  { order: 1, phase: "ban1", side: "blue", action: "ban" },
  { order: 2, phase: "ban1", side: "red", action: "ban" },
  { order: 3, phase: "ban1", side: "blue", action: "ban" },
  { order: 4, phase: "ban1", side: "red", action: "ban" },
  { order: 5, phase: "ban1", side: "blue", action: "ban" },
  { order: 6, phase: "ban1", side: "red", action: "ban" },
  // Pick Phase 1 (B1 R1 R2 B2 B3 R3)
  { order: 7, phase: "pick1", side: "blue", action: "pick" },
  { order: 8, phase: "pick1", side: "red", action: "pick" },
  { order: 9, phase: "pick1", side: "red", action: "pick" },
  { order: 10, phase: "pick1", side: "blue", action: "pick" },
  { order: 11, phase: "pick1", side: "blue", action: "pick" },
  { order: 12, phase: "pick1", side: "red", action: "pick" },
  // Ban Phase 2 (R4 B4 R5 B5)
  { order: 13, phase: "ban2", side: "red", action: "ban" },
  { order: 14, phase: "ban2", side: "blue", action: "ban" },
  { order: 15, phase: "ban2", side: "red", action: "ban" },
  { order: 16, phase: "ban2", side: "blue", action: "ban" },
  // Pick Phase 2 (R4 B4 B5 R5)
  { order: 17, phase: "pick2", side: "red", action: "pick" },
  { order: 18, phase: "pick2", side: "blue", action: "pick" },
  { order: 19, phase: "pick2", side: "blue", action: "pick" },
  { order: 20, phase: "pick2", side: "red", action: "pick" },
] as const;

export class DraftValidationError extends Error {
  readonly code: DraftErrorCode;
  constructor(code: DraftErrorCode, message: string) {
    super(message);
    this.name = "DraftValidationError";
    this.code = code;
  }
}

export function maxGamesForFormat(format: SeriesFormat): number {
  switch (format) {
    case "bo1":
      return 1;
    case "bo3":
      return 3;
    case "bo5":
      return 5;
  }
}

export function winsNeededForFormat(format: SeriesFormat): number {
  return Math.ceil(maxGamesForFormat(format) / 2);
}

/** Number of slots of a complete draft: 10 bans + 10 picks. */
export const DRAFT_SLOT_COUNT = 20;
const BANS_PER_SIDE = 5;
const PICKS_PER_SIDE = 5;
const PHASE_RANK: Readonly<Record<DraftPhase, number>> = { ban1: 0, pick1: 1, ban2: 2, pick2: 3 };
const PHASE_ACTION: Readonly<Record<DraftPhase, DraftActionType>> = { ban1: "ban", pick1: "pick", ban2: "ban", pick2: "pick" };
const SERIES_FORMATS: readonly SeriesFormat[] = ["bo1", "bo3", "bo5"];
const FEARLESS_MODES: readonly FearlessMode[] = ["shared", "per_team", "off"];

function fail(code: DraftErrorCode, message: string): ValidationResult {
  return { valid: false, code, message };
}

/**
 * Strict validation of a draft order. A legal order has exactly 20 slots numbered 1..20, each slot
 * with a known phase / side / action, an action that matches its phase (ban1 and ban2 are bans, pick1 and
 * pick2 are picks), phases in the sequence ban1 -> pick1 -> ban2 -> pick2, and exactly 5 bans and
 * 5 picks per side (10 bans + 10 picks in total).
 */
export function validateDraftOrder(order: readonly DraftSlot[]): ValidationResult {
  if (!Array.isArray(order) || order.length === 0) {
    return fail("INVALID_DRAFT_ORDER", "Draft order cannot be empty.");
  }
  if (order.length !== DRAFT_SLOT_COUNT) {
    return fail("INVALID_DRAFT_ORDER", `Draft order must have exactly ${DRAFT_SLOT_COUNT} slots (10 bans + 10 picks), got ${order.length}.`);
  }
  const counts = { blue: { ban: 0, pick: 0 }, red: { ban: 0, pick: 0 } };
  let lastRank = 0;
  for (let i = 0; i < order.length; i++) {
    const slot = order[i];
    if (!slot || slot.order !== i + 1) {
      return fail("INVALID_DRAFT_ORDER", `Draft order must be sequentially numbered starting at 1 (mismatch at index ${i}).`);
    }
    const raw = slot as { side: unknown; action: unknown; phase: unknown };
    if (raw.side !== "blue" && raw.side !== "red") {
      return fail("INVALID_DRAFT_ORDER", `Slot ${slot.order} has an unknown side "${String(raw.side)}".`);
    }
    if (raw.action !== "ban" && raw.action !== "pick") {
      return fail("INVALID_DRAFT_ORDER", `Slot ${slot.order} has an unknown action "${String(raw.action)}".`);
    }
    if (typeof raw.phase !== "string" || !Object.hasOwn(PHASE_RANK, raw.phase)) {
      return fail("INVALID_DRAFT_ORDER", `Slot ${slot.order} has an unknown phase "${String(raw.phase)}".`);
    }
    const side: Side = raw.side;
    const action: DraftActionType = raw.action;
    const phase = raw.phase as DraftPhase;
    const rank = PHASE_RANK[phase];
    if (PHASE_ACTION[phase] !== action) {
      return fail("INVALID_DRAFT_ORDER", `Slot ${slot.order}: phase ${phase} only allows "${PHASE_ACTION[phase]}", got "${action}".`);
    }
    if (rank < lastRank) {
      return fail("INVALID_DRAFT_ORDER", `Slot ${slot.order}: phase ${phase} is out of sequence (expected ban1, pick1, ban2, pick2).`);
    }
    lastRank = rank;
    counts[side][action]++;
  }
  for (const side of ["blue", "red"] as const) {
    if (counts[side].ban !== BANS_PER_SIDE || counts[side].pick !== PICKS_PER_SIDE) {
      return fail(
        "INVALID_DRAFT_ORDER",
        `Each side needs ${BANS_PER_SIDE} bans and ${PICKS_PER_SIDE} picks (${side}: ${counts[side].ban} bans, ${counts[side].pick} picks).`
      );
    }
  }
  return { valid: true };
}

/** Validates the series format, the Fearless mode and the draft order. */
export function validateSeriesConfig(config: SeriesConfig): ValidationResult {
  if (!config || !SERIES_FORMATS.includes(config.format)) {
    return fail("INVALID_SERIES_CONFIG", `Series format must be one of ${SERIES_FORMATS.join(", ")}.`);
  }
  if (!FEARLESS_MODES.includes(config.fearlessMode)) {
    return fail("INVALID_SERIES_CONFIG", `Fearless mode must be one of ${FEARLESS_MODES.join(", ")}.`);
  }
  return validateDraftOrder(config.draftOrder);
}

/**
 * Validates the recorded actions of one game against a draft order: at most 20 actions, each one in
 * slot order with the slot's side and action, a non-empty champion id, no champion used twice in the game,
 * roles only on picks, and (when given) only known champion ids.
 */
export function validateGameActions(
  order: readonly DraftSlot[],
  actions: readonly DraftAction[],
  validChampionIds?: ReadonlySet<string>
): ValidationResult {
  if (actions.length > order.length) {
    return fail("INVALID_GAME_STATE", `A game has at most ${order.length} actions, got ${actions.length}.`);
  }
  const seen = new Set<string>();
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i]!;
    const slot = order[i]!;
    if (a.order !== slot.order) {
      return fail("INVALID_GAME_STATE", `Action ${i + 1} has order ${a.order}, expected ${slot.order}.`);
    }
    if (a.side !== slot.side) return fail("WRONG_SIDE", `Action ${slot.order} must be played by ${slot.side}, got ${a.side}.`);
    if (a.action !== slot.action) return fail("WRONG_ACTION", `Action ${slot.order} must be a ${slot.action}, got ${a.action}.`);
    if (typeof a.championId !== "string" || a.championId.length === 0) {
      return fail("INVALID_ACTION", `Action ${slot.order} has no champion.`);
    }
    if (validChampionIds && !validChampionIds.has(a.championId)) {
      return fail("UNKNOWN_CHAMPION", `Unknown champion ID "${a.championId}" at action ${slot.order}.`);
    }
    if (seen.has(a.championId)) {
      return fail("DUPLICATE_IN_GAME", `Champion "${a.championId}" is banned or picked twice in the same game (action ${slot.order}).`);
    }
    seen.add(a.championId);
    if (a.role !== undefined) {
      if (a.action !== "pick") return fail("INVALID_ACTION", `Action ${slot.order}: only picks can carry a role.`);
      if (!ROLES.includes(a.role)) return fail("INVALID_ACTION", `Action ${slot.order}: unknown role "${String(a.role)}".`);
    }
  }
  return { valid: true };
}

export interface CreateSeriesInput {
  readonly seriesId: string;
  readonly patch: PatchId;
  readonly blueTeamId: string;
  readonly redTeamId: string;
  readonly format?: SeriesFormat;
  readonly fearlessMode?: FearlessMode;
  readonly draftOrder?: readonly DraftSlot[];
}

export function createSeries(input: CreateSeriesInput): SeriesState {
  const draftOrder = input.draftOrder ?? DEFAULT_DRAFT_ORDER;
  const config: SeriesConfig = {
    format: input.format ?? "bo5",
    fearlessMode: input.fearlessMode ?? "shared",
    draftOrder,
  };
  const configCheck = validateSeriesConfig(config);
  if (!configCheck.valid) {
    throw new DraftValidationError(
      configCheck.code ?? "INVALID_SERIES_CONFIG",
      configCheck.message ?? "Invalid series configuration."
    );
  }
  if (!input.seriesId || !input.patch || !input.blueTeamId || !input.redTeamId) {
    throw new DraftValidationError("INVALID_SERIES_CONFIG", "seriesId, patch and both team ids are required.");
  }
  if (input.blueTeamId === input.redTeamId) {
    throw new DraftValidationError("INVALID_SERIES_CONFIG", "A team cannot play against itself.");
  }
  const game1: GameDraftState = {
    gameNumber: 1,
    blueTeamId: input.blueTeamId,
    redTeamId: input.redTeamId,
    actions: [],
  };
  return {
    seriesId: input.seriesId,
    patch: input.patch,
    config,
    games: [game1],
    currentGameIndex: 0,
    history: [],
    future: [],
  };
}

export function getCurrentGame(state: SeriesState): GameDraftState {
  const game = state.games[state.currentGameIndex];
  if (!game) {
    throw new DraftValidationError(
      "INVALID_GAME_STATE",
      `Current game index ${state.currentGameIndex} out of bounds.`
    );
  }
  return game;
}

export function getTeamIdForSide(game: GameDraftState, side: Side): string {
  return side === "blue" ? game.blueTeamId : game.redTeamId;
}

/**
 * Returns the set of champion IDs locked by Fearless Draft rules for a given gameIndex and side.
 * Only picks from strictly earlier games (0 .. gameIndex - 1) lock champions.
 */
export function getFearlessLockedChampions(
  state: Pick<SeriesState, "config" | "games">,
  gameIndex: number,
  side: Side
): ReadonlySet<string> {
  const locked = new Set<string>();
  const mode = state.config.fearlessMode;
  if (mode === "off" || gameIndex <= 0) {
    return locked;
  }

  const targetGame = state.games[gameIndex];
  if (!targetGame) {
    return locked;
  }
  const targetTeamId = getTeamIdForSide(targetGame, side);

  for (let i = 0; i < gameIndex; i++) {
    const priorGame = state.games[i];
    if (!priorGame) continue;
    for (const act of priorGame.actions) {
      if (act.action !== "pick") continue;
      if (mode === "shared") {
        locked.add(act.championId);
      } else if (mode === "per_team") {
        const actingTeamId = getTeamIdForSide(priorGame, act.side);
        if (actingTeamId === targetTeamId) {
          locked.add(act.championId);
        }
      }
    }
  }
  return locked;
}

export function getCurrentGameUsedChampions(game: GameDraftState): ReadonlySet<string> {
  const used = new Set<string>();
  for (const act of game.actions) {
    used.add(act.championId);
  }
  return used;
}

export function getNextSlot(state: SeriesState): DraftSlot | null {
  const game = getCurrentGame(state);
  const nextIndex = game.actions.length;
  return state.config.draftOrder[nextIndex] ?? null;
}

export function getAvailableChampions(
  state: SeriesState,
  allChampionIds: readonly string[],
  sideOverride?: Side
): readonly string[] {
  const game = getCurrentGame(state);
  const nextSlot = getNextSlot(state);
  const side: Side = sideOverride ?? nextSlot?.side ?? "blue";
  const used = getCurrentGameUsedChampions(game);
  const locked = getFearlessLockedChampions(state, state.currentGameIndex, side);

  return allChampionIds.filter((id) => {
    if (used.has(id)) return false;
    if (state.config.fearlessMode === "shared" && locked.has(id)) return false;
    if (
      state.config.fearlessMode === "per_team" &&
      nextSlot?.action === "pick" &&
      locked.has(id)
    ) {
      return false;
    }
    return true;
  });
}

export interface ApplyActionInput {
  readonly side: Side;
  readonly action: DraftActionType;
  readonly championId: string;
  readonly role?: Role;
}

export function validateAction(
  state: SeriesState,
  input: ApplyActionInput,
  validChampionIds?: ReadonlySet<string>
): ValidationResult {
  const game = getCurrentGame(state);
  if (getSeriesScore(state).finished) {
    return { valid: false, code: "SERIES_COMPLETE", message: "The series is already decided; no more drafting." };
  }
  if (game.winnerSide !== undefined) {
    return { valid: false, code: "GAME_COMPLETE", message: `Game ${game.gameNumber} already has a winner.` };
  }
  const nextSlot = getNextSlot(state);
  if (!nextSlot) {
    return {
      valid: false,
      code: "GAME_COMPLETE",
      message: `Game ${game.gameNumber} draft is already complete.`,
    };
  }
  if (input.side !== nextSlot.side) {
    return {
      valid: false,
      code: "WRONG_SIDE",
      message: `Expected side "${nextSlot.side}" at order ${nextSlot.order}, got "${input.side}".`,
    };
  }
  if (input.action !== nextSlot.action) {
    return {
      valid: false,
      code: "WRONG_ACTION",
      message: `Expected action "${nextSlot.action}" at order ${nextSlot.order}, got "${input.action}".`,
    };
  }
  if (typeof input.championId !== "string" || input.championId.length === 0) {
    return { valid: false, code: "INVALID_ACTION", message: "A champion id is required." };
  }
  if (input.role !== undefined) {
    if (input.action !== "pick") return { valid: false, code: "INVALID_ACTION", message: "Only picks can carry a role." };
    if (!ROLES.includes(input.role)) return { valid: false, code: "INVALID_ACTION", message: `Unknown role "${String(input.role)}".` };
  }
  if (validChampionIds && !validChampionIds.has(input.championId)) {
    return {
      valid: false,
      code: "UNKNOWN_CHAMPION",
      message: `Unknown champion ID "${input.championId}".`,
    };
  }
  const used = getCurrentGameUsedChampions(game);
  if (used.has(input.championId)) {
    return {
      valid: false,
      code: "DUPLICATE_IN_GAME",
      message: `Champion "${input.championId}" was already banned or picked in Game ${game.gameNumber}.`,
    };
  }
  const locked = getFearlessLockedChampions(state, state.currentGameIndex, input.side);
  if (state.config.fearlessMode === "shared" && locked.has(input.championId)) {
    return {
      valid: false,
      code: "FEARLESS_LOCKED",
      message: `Champion "${input.championId}" is Fearless-locked (shared) from a previous game.`,
    };
  }
  if (
    state.config.fearlessMode === "per_team" &&
    input.action === "pick" &&
    locked.has(input.championId)
  ) {
    return {
      valid: false,
      code: "FEARLESS_LOCKED",
      message: `Champion "${input.championId}" is Fearless-locked (per_team) for ${input.side} side from a previous game.`,
    };
  }
  return { valid: true };
}

export function applyAction(
  state: SeriesState,
  input: ApplyActionInput,
  validChampionIds?: ReadonlySet<string>
): SeriesState {
  const check = validateAction(state, input, validChampionIds);
  if (!check.valid) {
    throw new DraftValidationError(
      check.code ?? "INVALID_GAME_STATE",
      check.message ?? "Invalid draft action."
    );
  }
  const game = getCurrentGame(state);
  const nextSlot = getNextSlot(state)!;
  const newAction: DraftAction = {
    order: nextSlot.order,
    side: input.side,
    action: input.action,
    championId: input.championId,
    ...(input.role !== undefined ? { role: input.role } : {}),
  };
  const updatedGame: GameDraftState = {
    ...game,
    actions: [...game.actions, newAction],
  };
  const nextGames = state.games.map((g, idx) =>
    idx === state.currentGameIndex ? updatedGame : g
  );
  return {
    ...state,
    games: nextGames,
    history: [...state.history, state.games],
    future: [],
  };
}

export function undo(state: SeriesState): SeriesState {
  if (state.history.length === 0) return state;
  const previousGames = state.history[state.history.length - 1]!;
  const nextHistory = state.history.slice(0, -1);
  return {
    ...state,
    games: previousGames,
    // The current game is always the last one; recompute it instead of clamping the old index
    // (clamping left redo of a completed game pointing at the finished game).
    currentGameIndex: previousGames.length - 1,
    history: nextHistory,
    future: [state.games, ...state.future],
  };
}

export function redo(state: SeriesState): SeriesState {
  if (state.future.length === 0) return state;
  const nextGames = state.future[0]!;
  const remainingFuture = state.future.slice(1);
  return {
    ...state,
    games: nextGames,
    currentGameIndex: nextGames.length - 1,
    history: [...state.history, state.games],
    future: remainingFuture,
  };
}

export function getSeriesScore(state: Pick<SeriesState, "config" | "games">): {
  readonly finished: boolean;
  readonly winnerTeamId?: string;
  readonly scores: Readonly<Record<string, number>>;
} {
  const scores: Record<string, number> = {};
  for (const game of state.games) {
    scores[game.blueTeamId] = scores[game.blueTeamId] ?? 0;
    scores[game.redTeamId] = scores[game.redTeamId] ?? 0;
    if (game.winnerSide) {
      const winnerId = getTeamIdForSide(game, game.winnerSide);
      scores[winnerId] = (scores[winnerId] ?? 0) + 1;
    }
  }
  const needed = winsNeededForFormat(state.config.format);
  for (const [teamId, wins] of Object.entries(scores)) {
    if (wins >= needed) {
      return { finished: true, winnerTeamId: teamId, scores };
    }
  }
  const maxGames = maxGamesForFormat(state.config.format);
  const allCompleted =
    state.games.length >= maxGames &&
    state.games.every((g) => g.winnerSide !== undefined);
  return { finished: allCompleted, scores };
}

export function completeGameAndAdvance(
  state: SeriesState,
  winnerSide: Side,
  nextSides?: { readonly blueTeamId: string; readonly redTeamId: string }
): SeriesState {
  const game = getCurrentGame(state);
  if (getSeriesScore(state).finished) {
    throw new DraftValidationError("SERIES_COMPLETE", "The series is already decided.");
  }
  if (game.winnerSide !== undefined) {
    throw new DraftValidationError("GAME_COMPLETE", `Game ${game.gameNumber} already has a winner.`);
  }
  if (winnerSide !== "blue" && winnerSide !== "red") {
    throw new DraftValidationError("INVALID_ACTION", `Unknown winner side "${String(winnerSide)}".`);
  }
  if (game.actions.length < state.config.draftOrder.length) {
    throw new DraftValidationError(
      "INVALID_GAME_STATE",
      `Cannot complete Game ${game.gameNumber}: ${game.actions.length}/${state.config.draftOrder.length} actions recorded.`
    );
  }
  const finishedGame: GameDraftState = { ...game, winnerSide };
  const gamesWithWinner = state.games.map((g, idx) =>
    idx === state.currentGameIndex ? finishedGame : g
  );
  const provisional: SeriesState = {
    ...state,
    games: gamesWithWinner,
    history: [...state.history, state.games],
    future: [],
  };
  const score = getSeriesScore(provisional);
  const maxGames = maxGamesForFormat(state.config.format);
  if (score.finished || gamesWithWinner.length >= maxGames) {
    return provisional;
  }

  const nextBlue = nextSides?.blueTeamId ?? game.redTeamId;
  const nextRed = nextSides?.redTeamId ?? game.blueTeamId;
  const nextGame: GameDraftState = {
    gameNumber: gamesWithWinner.length + 1,
    blueTeamId: nextBlue,
    redTeamId: nextRed,
    actions: [],
  };
  return {
    ...provisional,
    games: [...gamesWithWinner, nextGame],
    currentGameIndex: gamesWithWinner.length,
  };
}

/**
 * Full structural validation of a series: config, game count within the format limit, sequential game numbers,
 * each game's 20-slot draft (order, side, action, duplicates, roles, known champions), Fearless locks across
 * games, winners only on complete drafts, a winner on every game that is followed by another, and no game after
 * the series is decided.
 */
export function validateSeriesState(state: SeriesState, validChampionIds?: ReadonlySet<string>): ValidationResult {
  const cfg = validateSeriesConfig(state.config);
  if (!cfg.valid) return cfg;
  if (!state.seriesId || !state.patch) return fail("INVALID_SERIES_CONFIG", "seriesId and patch are required.");
  const maxGames = maxGamesForFormat(state.config.format);
  if (state.games.length < 1 || state.games.length > maxGames) {
    return fail("INVALID_GAME_STATE", `A ${state.config.format} series has 1..${maxGames} games, got ${state.games.length}.`);
  }
  if (!Number.isInteger(state.currentGameIndex) || state.currentGameIndex !== state.games.length - 1) {
    return fail("INVALID_GAME_STATE", "currentGameIndex must point at the last game of the series.");
  }
  const order = state.config.draftOrder;
  for (let i = 0; i < state.games.length; i++) {
    const g = state.games[i]!;
    if (g.gameNumber !== i + 1) return fail("INVALID_GAME_STATE", `Game numbers must be 1..n (found ${g.gameNumber} at position ${i + 1}).`);
    if (!g.blueTeamId || !g.redTeamId || g.blueTeamId === g.redTeamId) {
      return fail("INVALID_GAME_STATE", `Game ${g.gameNumber} needs two different teams.`);
    }
    const acts = validateGameActions(order, g.actions, validChampionIds);
    if (!acts.valid) return { ...acts, message: `Game ${g.gameNumber}: ${acts.message ?? "invalid actions"}` };
    if (state.config.fearlessMode !== "off") {
      for (const a of g.actions) {
        if (state.config.fearlessMode === "per_team" && a.action !== "pick") continue;
        if (getFearlessLockedChampions(state, i, a.side).has(a.championId)) {
          return fail("FEARLESS_LOCKED", `Game ${g.gameNumber}: champion "${a.championId}" is Fearless-locked (${state.config.fearlessMode}) by an earlier game.`);
        }
      }
    }
    if (g.winnerSide !== undefined) {
      if (g.winnerSide !== "blue" && g.winnerSide !== "red") return fail("INVALID_GAME_STATE", `Game ${g.gameNumber}: unknown winner side.`);
      if (g.actions.length !== order.length) return fail("INVALID_GAME_STATE", `Game ${g.gameNumber} has a winner but an incomplete draft.`);
    }
    if (i < state.games.length - 1) {
      if (g.winnerSide === undefined) return fail("INVALID_GAME_STATE", `Game ${g.gameNumber} is followed by another game but has no winner.`);
      if (getSeriesScore({ config: state.config, games: state.games.slice(0, i + 1) }).finished) {
        return fail("SERIES_COMPLETE", `Game ${g.gameNumber} already decided the series; later games are not allowed.`);
      }
    }
  }
  return { valid: true };
}
