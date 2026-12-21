import type { HistoricalSeries, Role, Side } from "../engine/types.ts";

export interface TendencyFilters {
  readonly patch: string; // "all" or a patch id
  readonly side: Side | "all";
  readonly phase: "all" | "g1" | "g3plus";
  readonly role: Role | "all"; // display filter for champion rows (champion primary role)
}

export const DEFAULT_FILTERS: TendencyFilters = { patch: "all", side: "all", phase: "all", role: "all" };

/**
 * Keeps only the games of `teamId` that match the filters (patch, side the team played, G1 vs G3+).
 * Series left without games are dropped, so n always reflects the filtered evidence.
 */
export function filterSeriesForTeam(
  series: readonly HistoricalSeries[],
  teamId: string,
  filters: TendencyFilters
): HistoricalSeries[] {
  const out: HistoricalSeries[] = [];
  for (const s of series) {
    if (filters.patch !== "all" && s.patch !== filters.patch) continue;
    const games = s.games.filter((g) => {
      const side: Side | null = g.blueTeamId === teamId ? "blue" : g.redTeamId === teamId ? "red" : null;
      if (!side) return false;
      if (filters.side !== "all" && side !== filters.side) return false;
      if (filters.phase === "g1" && g.gameNumber !== 1) return false;
      if (filters.phase === "g3plus" && g.gameNumber < 3) return false;
      return true;
    });
    if (games.length > 0) out.push({ ...s, games });
  }
  return out;
}
