import {
  getCurrentGame,
  getCurrentGameUsedChampions,
  getFearlessLockedChampions,
} from "./fearless.ts";
import {
  ROLES,
  type PlayerComfort,
  type Role,
  type SeriesState,
  type Side,
  type Team,
} from "./types.ts";

export type PressureSeverity = "healthy" | "warning" | "critical";

export interface PoolPressureOptions {
  /** Minimum comfort rating [0,1] for a champion to count as viable. Default 0.65. */
  readonly comfortThreshold?: number;
  /** Remaining viable count <= warningThreshold triggers "warning". Default 3. */
  readonly warningThreshold?: number;
  /** Remaining viable count <= criticalThreshold triggers "critical". Default 1. */
  readonly criticalThreshold?: number;
}

export interface RolePoolPressure {
  readonly role: Role;
  readonly playerId: string;
  readonly playerHandle: string;
  readonly totalViable: number;
  readonly burnedByFearless: readonly string[];
  readonly blockedInCurrentGame: readonly string[];
  readonly remainingViable: readonly PlayerComfort[];
  readonly remainingCount: number;
  readonly burnRatio: number;
  readonly severity: PressureSeverity;
}

export interface TeamPoolPressureReport {
  readonly teamId: string;
  readonly teamName: string;
  readonly gameNumber: number;
  readonly comfortThreshold: number;
  readonly byRole: Readonly<Record<Role, RolePoolPressure>>;
  readonly mostPressuredRole: Role;
  readonly overallSeverity: PressureSeverity;
  readonly collapseAlerts: readonly string[];
}

function severityRank(s: PressureSeverity): number {
  switch (s) {
    case "healthy":
      return 0;
    case "warning":
      return 1;
    case "critical":
      return 2;
  }
}

export function computePoolPressure(
  team: Team,
  state: SeriesState,
  side: Side,
  options: PoolPressureOptions = {}
): TeamPoolPressureReport {
  const comfortThreshold = options.comfortThreshold ?? 0.65;
  const warningThreshold = options.warningThreshold ?? 3;
  const criticalThreshold = options.criticalThreshold ?? 1;

  const game = getCurrentGame(state);
  const locked = getFearlessLockedChampions(state, state.currentGameIndex, side);
  const used = getCurrentGameUsedChampions(game);

  const byRole = {} as Record<Role, RolePoolPressure>;
  const collapseAlerts: string[] = [];

  let mostPressuredRole: Role = "top";
  let lowestRemaining = Number.POSITIVE_INFINITY;
  let overallSeverity: PressureSeverity = "healthy";

  for (const role of ROLES) {
    const player = team.players[role];
    const viablePool = player.pool.filter((entry) => entry.comfort >= comfortThreshold);
    const burnedByFearless: string[] = [];
    const blockedInCurrentGame: string[] = [];
    const remainingViable: PlayerComfort[] = [];

    for (const entry of viablePool) {
      if (locked.has(entry.championId)) {
        burnedByFearless.push(entry.championId);
      } else if (used.has(entry.championId)) {
        blockedInCurrentGame.push(entry.championId);
      } else {
        remainingViable.push(entry);
      }
    }

    remainingViable.sort((a, b) => b.comfort - a.comfort || a.championId.localeCompare(b.championId));

    const totalViable = viablePool.length;
    const remainingCount = remainingViable.length;
    const burnRatio = totalViable === 0 ? 1 : (totalViable - remainingCount) / totalViable;

    let severity: PressureSeverity = "healthy";
    // A role with no viable pool at all has no data (e.g. imported rows without roles): never raise an alert for it.
    if (totalViable === 0) {
      severity = "healthy";
    } else if (remainingCount <= criticalThreshold) {
      severity = "critical";
    } else if (remainingCount <= warningThreshold) {
      severity = "warning";
    }

    if (severityRank(severity) > severityRank(overallSeverity)) {
      overallSeverity = severity;
    }

    if (
      remainingCount < lowestRemaining ||
      (remainingCount === lowestRemaining && burnRatio > (byRole[mostPressuredRole]?.burnRatio ?? -1))
    ) {
      lowestRemaining = remainingCount;
      mostPressuredRole = role;
    }

    if (severity === "critical") {
      collapseAlerts.push(
        `CRITICAL pool collapse on ${team.tag} ${role.toUpperCase()} (${player.handle}): only ${remainingCount}/${totalViable} comfort picks left in Game ${game.gameNumber}.`
      );
    } else if (severity === "warning") {
      collapseAlerts.push(
        `Pool pressure warning on ${team.tag} ${role.toUpperCase()} (${player.handle}): ${remainingCount}/${totalViable} comfort picks left in Game ${game.gameNumber}.`
      );
    }

    byRole[role] = {
      role,
      playerId: player.id,
      playerHandle: player.handle,
      totalViable,
      burnedByFearless,
      blockedInCurrentGame,
      remainingViable,
      remainingCount,
      burnRatio,
      severity,
    };
  }

  return {
    teamId: team.id,
    teamName: team.name,
    gameNumber: game.gameNumber,
    comfortThreshold,
    byRole,
    mostPressuredRole,
    overallSeverity,
    collapseAlerts,
  };
}
