import type {
  DraftAction,
  DraftActionType,
  DraftErrorCode,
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

export function validateDraftOrder(order: readonly DraftSlot[]): ValidationResult {
  if (order.length === 0) {
    return { valid: false, code: "INVALID_GAME_STATE", message: "Draft order cannot be empty." };
  }
  let bluePicks = 0;
  let redPicks = 0;
  for (let i = 0; i < order.length; i++) {
    const slot = order[i];
    if (!slot || slot.order !== i + 1) {
      return {
        valid: false,
        code: "INVALID_GAME_STATE",
        message: `Draft order must be sequentially numbered starting at 1 (mismatch at index ${i}).`,
      };
    }
    if (slot.action === "pick") {
      if (slot.side === "blue") bluePicks++;
      else redPicks++;
    }
  }
  if (bluePicks !== redPicks || bluePicks === 0) {
    return {
      valid: false,
      code: "INVALID_GAME_STATE",
      message: `Draft order must have equal positive picks per side (blue=${bluePicks}, red=${redPicks}).`,
    };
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
  const orderCheck = validateDraftOrder(draftOrder);
  if (!orderCheck.valid) {
    throw new DraftValidationError(
      orderCheck.code ?? "INVALID_GAME_STATE",
      orderCheck.message ?? "Invalid draft order."
    );
  }
  const config: SeriesConfig = {
    format: input.format ?? "bo5",
    fearlessMode: input.fearlessMode ?? "shared",
    draftOrder,
  };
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
  const clampedIndex = Math.min(state.currentGameIndex, previousGames.length - 1);
  return {
    ...state,
    games: previousGames,
    currentGameIndex: Math.max(0, clampedIndex),
    history: nextHistory,
    future: [state.games, ...state.future],
  };
}

export function redo(state: SeriesState): SeriesState {
  if (state.future.length === 0) return state;
  const nextGames = state.future[0]!;
  const remainingFuture = state.future.slice(1);
  const clampedIndex = Math.min(state.currentGameIndex, nextGames.length - 1);
  return {
    ...state,
    games: nextGames,
    currentGameIndex: Math.max(0, clampedIndex),
    history: [...state.history, state.games],
    future: remainingFuture,
  };
}

export function getSeriesScore(state: SeriesState): {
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
