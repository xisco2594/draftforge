import {
  applyAction,
  completeGameAndAdvance,
  createSeries,
  getAvailableChampions,
  getCurrentGame,
  getNextSlot,
  getSeriesScore,
  getTeamIdForSide,
} from "../engine/fearless.ts";
import {
  PATCHES,
  ROLES,
  type Champion,
  type FearlessMode,
  type HistoricalSeries,
  type Role,
  type SeriesFormat,
  type Team,
} from "../engine/types.ts";
import { createRng, type Rng } from "./prng.ts";
import {
  buildSyntheticRoster,
  DEFAULT_ROSTER_SEED,
  type PlantedSignalsConfig,
  type SyntheticRoster,
} from "./roster.ts";

export interface GenerateSeriesOptions {
  readonly seed?: number;
  readonly seriesCount?: number;
  readonly fearlessMode?: FearlessMode;
}

export interface SyntheticDataset {
  readonly seed: number;
  readonly roster: SyntheticRoster;
  readonly series: readonly HistoricalSeries[];
}

function chooseBan(
  rng: Rng,
  available: readonly string[],
  actingTeam: Team,
  opponentTeam: Team,
  gameNumber: number,
  slotOrder: number,
  signals: PlantedSignalsConfig
): string {
  const availSet = new Set(available);

  // Planted Signal 2: r1BanTeamId strongly bans r1BanTargetChampionId in Ban Phase 1
  if (
    actingTeam.id === signals.r1BanTeamId &&
    slotOrder <= 6 &&
    availSet.has(signals.r1BanTargetChampionId) &&
    rng.next() < 0.85
  ) {
    return signals.r1BanTargetChampionId;
  }

  // Planted Signal 1b: Opponents ban signatureG1ChampionId against signatureTeamId in ~35% of G1s
  if (
    opponentTeam.id === signals.signatureTeamId &&
    gameNumber === 1 &&
    slotOrder <= 6 &&
    availSet.has(signals.signatureG1ChampionId) &&
    rng.next() < 0.14
  ) {
    return signals.signatureG1ChampionId;
  }

  // Otherwise target one of opponent's high-comfort champions
  const oppComfort: string[] = [];
  for (const role of ROLES) {
    for (const entry of opponentTeam.players[role].pool) {
      if (entry.comfort >= 0.72 && availSet.has(entry.championId)) {
        oppComfort.push(entry.championId);
      }
    }
  }
  if (oppComfort.length > 0 && rng.next() < 0.75) {
    return rng.pick(oppComfort);
  }
  return rng.pick(available);
}

function choosePick(
  rng: Rng,
  available: readonly string[],
  actingTeam: Team,
  remainingRoles: readonly Role[],
  gameNumber: number,
  g1SignatureWasBanned: boolean,
  championsById: ReadonlyMap<string, Champion>,
  signals: PlantedSignalsConfig
): { championId: string; role: Role } {
  const availSet = new Set(available);
  const role = rng.pick(remainingRoles);

  // Planted Signal 1a: signatureTeamId prioritizes signatureG1ChampionId in G1
  if (
    actingTeam.id === signals.signatureTeamId &&
    gameNumber === 1 &&
    remainingRoles.includes("top") &&
    availSet.has(signals.signatureG1ChampionId) &&
    rng.next() < 0.9
  ) {
    return { championId: signals.signatureG1ChampionId, role: "top" };
  }

  // Planted Signal 1c: when signatureG1ChampionId is banned in G1, signatureTeamId pivots to signaturePivotChampionId
  if (
    actingTeam.id === signals.signatureTeamId &&
    gameNumber <= 2 &&
    g1SignatureWasBanned &&
    remainingRoles.includes("top") &&
    availSet.has(signals.signaturePivotChampionId) &&
    rng.next() < 0.85
  ) {
    return { championId: signals.signaturePivotChampionId, role: "top" };
  }

  const player = actingTeam.players[role];
  const roleAvailable = available.filter(
    (id) => championsById.get(id)?.primaryRole === role
  );

  // Planted Signal 1d: signatureTeamId shifts from engage (G1) to scaling (G3-G5)
  if (actingTeam.id === signals.signatureTeamId) {
    const preferredArch =
      gameNumber === 1
        ? signals.signatureG1Archetype
        : gameNumber >= 3
          ? signals.signatureLateArchetype
          : null;
    if (preferredArch) {
      const archMatches = roleAvailable.filter((id) =>
        championsById.get(id)?.archetypes.includes(preferredArch)
      );
      if (archMatches.length > 0 && rng.next() < 0.82) {
        return { championId: rng.pick(archMatches), role };
      }
    }
  }

  // Normal pick: prefer player's comfort pool for the chosen role
  const comfortAvailable = player.pool.filter((e) => availSet.has(e.championId));
  if (comfortAvailable.length > 0) {
    // Weighted toward top comfort picks
    const topPool = comfortAvailable.slice(0, Math.min(4, comfortAvailable.length));
    return { championId: rng.pick(topPool).championId, role };
  }

  if (roleAvailable.length > 0) {
    return { championId: rng.pick(roleAvailable), role };
  }

  return { championId: rng.pick(available), role };
}

/**
 * Generates a deterministic dataset of historical Fearless Bo3/Bo5 series by simulating
 * every pick and ban through the real Fearless Draft engine.
 */
export function generateSyntheticDataset(
  options: GenerateSeriesOptions = {}
): SyntheticDataset {
  const seed = options.seed ?? DEFAULT_ROSTER_SEED;
  const seriesCount = options.seriesCount ?? 180;
  const fearlessMode = options.fearlessMode ?? "shared";

  const roster = buildSyntheticRoster(seed);
  const rng = createRng(seed ^ 0x9e3779b9);
  const allChampionIds = roster.champions.map((c) => c.id);
  const validChampionSet = new Set(allChampionIds);
  const signals = roster.plantedSignals;

  const seriesList: HistoricalSeries[] = [];

  for (let s = 0; s < seriesCount; s++) {
    const format: SeriesFormat = s % 3 === 0 ? "bo3" : "bo5";
    const patch = PATCHES[s % PATCHES.length]!;
    const teamA = roster.teams[s % roster.teams.length]!;
    const opponents = roster.teams.filter((t) => t.id !== teamA.id);
    const teamB = rng.pick(opponents);
    const blueTeam = rng.next() < 0.5 ? teamA : teamB;
    const redTeam = blueTeam.id === teamA.id ? teamB : teamA;

    let state = createSeries({
      seriesId: `sim-${String(s + 1).padStart(4, "0")}`,
      patch,
      blueTeamId: blueTeam.id,
      redTeamId: redTeam.id,
      format,
      fearlessMode,
    });

    let g1SigBannedAgainstTeam1 = false;

    while (!getSeriesScore(state).finished) {
      const game = getCurrentGame(state);
      const blueRolesRemaining: Role[] = [...ROLES];
      const redRolesRemaining: Role[] = [...ROLES];

      let slot = getNextSlot(state);
      while (slot) {
        const available = getAvailableChampions(state, allChampionIds, slot.side);
        const actingTeamId = getTeamIdForSide(game, slot.side);
        const opponentTeamId = getTeamIdForSide(game, slot.side === "blue" ? "red" : "blue");
        const actingTeam = roster.teamsById.get(actingTeamId)!;
        const opponentTeam = roster.teamsById.get(opponentTeamId)!;

        if (slot.action === "ban") {
          const champId = chooseBan(
            rng,
            available,
            actingTeam,
            opponentTeam,
            game.gameNumber,
            slot.order,
            signals
          );
          if (
            game.gameNumber === 1 &&
            opponentTeam.id === signals.signatureTeamId &&
            champId === signals.signatureG1ChampionId
          ) {
            g1SigBannedAgainstTeam1 = true;
          }
          state = applyAction(
            state,
            { side: slot.side, action: "ban", championId: champId },
            validChampionSet
          );
        } else {
          const rolesLeft = slot.side === "blue" ? blueRolesRemaining : redRolesRemaining;
          const pick = choosePick(
            rng,
            available,
            actingTeam,
            rolesLeft,
            game.gameNumber,
            g1SigBannedAgainstTeam1,
            roster.championsById,
            signals
          );
          const idx = rolesLeft.indexOf(pick.role);
          if (idx >= 0) rolesLeft.splice(idx, 1);

          state = applyAction(
            state,
            {
              side: slot.side,
              action: "pick",
              championId: pick.championId,
              role: pick.role,
            },
            validChampionSet
          );
        }

        slot = getNextSlot(state);
      }

      // Determine game winner with planted win-rate effect when signatureG1ChampionId is banned in G1
      const current = getCurrentGame(state);
      let blueWinProb = 0.51;
      if (current.gameNumber <= 2) {
        if (current.blueTeamId === signals.signatureTeamId) {
          blueWinProb = g1SigBannedAgainstTeam1 ? 0.36 : 0.64;
        } else if (current.redTeamId === signals.signatureTeamId) {
          blueWinProb = g1SigBannedAgainstTeam1 ? 0.64 : 0.36;
        }
      }
      const winnerSide = rng.next() < blueWinProb ? "blue" : "red";
      state = completeGameAndAdvance(state, winnerSide);
    }

    seriesList.push({
      seriesId: state.seriesId,
      patch: state.patch,
      format: state.config.format,
      fearlessMode: state.config.fearlessMode,
      games: state.games,
    });
  }

  return {
    seed,
    roster,
    series: seriesList,
  };
}
