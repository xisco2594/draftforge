import { describe, expect, it } from "vitest";
import {
  applyAction,
  completeGameAndAdvance,
  createSeries,
  getAvailableChampions,
  getNextSlot,
} from "../src/engine/fearless.ts";
import { computePoolPressure } from "../src/engine/poolPressure.ts";
import { buildSyntheticRoster } from "../src/synth/roster.ts";

describe("Pool pressure & Fearless collapse alerts", () => {
  it("detects pool collapse for the planted narrow-pool midlaner by Game 3", () => {
    const roster = buildSyntheticRoster(20261221);
    const sig = roster.plantedSignals;
    const narrowTeam = roster.teamsById.get(sig.narrowPoolTeamId)!;
    const otherTeam = roster.teams.find((t) => t.id !== narrowTeam.id)!;

    const midPlayer = narrowTeam.players[sig.narrowPoolRole];
    const viableMids = midPlayer.pool.filter((p) => p.comfort >= 0.65).map((p) => p.championId);
    expect(viableMids).toHaveLength(3);

    const allIds = roster.champions.map((c) => c.id);
    const validSet = new Set(allIds);

    let state = createSeries({
      seriesId: "pressure-test",
      patch: "P1",
      blueTeamId: narrowTeam.id,
      redTeamId: otherTeam.id,
      format: "bo5",
      fearlessMode: "shared",
    });

    const g1Report = computePoolPressure(narrowTeam, state, "blue");
    expect(g1Report.byRole.mid.totalViable).toBe(3);
    expect(g1Report.byRole.mid.remainingCount).toBe(3);
    expect(g1Report.byRole.mid.severity).toBe("warning");

    // Helper to finish a game while burning one specific mid champion for narrowTeam
    const playGameBurning = (champToBurn: string, winner: "blue" | "red") => {
      let burned = false;
      let slot = getNextSlot(state);
      while (slot) {
        const avail = getAvailableChampions(state, allIds, slot.side);
        let pickId = avail.find((id) => !viableMids.includes(id)) ?? avail[0]!;
        if (slot.action === "pick" && !burned && avail.includes(champToBurn)) {
          pickId = champToBurn;
          burned = true;
        }
        state = applyAction(
          state,
          { side: slot.side, action: slot.action, championId: pickId },
          validSet
        );
        slot = getNextSlot(state);
      }
      state = completeGameAndAdvance(state, winner);
    };

    // Burn 1st viable mid in G1, 2nd viable mid in G2
    playGameBurning(viableMids[0]!, "blue");
    playGameBurning(viableMids[1]!, "blue");

    // Now in Game 3 (narrowTeam is back on blue after 2 side swaps)
    expect(state.currentGameIndex).toBe(2);
    const g3Report = computePoolPressure(narrowTeam, state, "blue");
    expect(g3Report.byRole.mid.burnedByFearless).toHaveLength(2);
    expect(g3Report.byRole.mid.remainingCount).toBe(1);
    expect(g3Report.byRole.mid.severity).toBe("critical");
    expect(g3Report.overallSeverity).toBe("critical");
    expect(g3Report.mostPressuredRole).toBe("mid");
    expect(g3Report.collapseAlerts.some((a) => a.includes("CRITICAL"))).toBe(true);
  });

  it("never raises an alert for a role with no viable pool at all (no data)", () => {
    const roster = buildSyntheticRoster(20261221);
    const team = roster.teams[0]!;
    const empty = {
      ...team,
      players: Object.fromEntries(
        Object.entries(team.players).map(([role, p]) => [role, { ...p, pool: [] }])
      ) as unknown as typeof team.players,
    };
    const state = createSeries({ seriesId: "nodata", patch: "P1", blueTeamId: empty.id, redTeamId: "x", format: "bo3" });
    const report = computePoolPressure(empty, state, "blue");
    expect(report.overallSeverity).toBe("healthy");
    expect(report.collapseAlerts).toHaveLength(0);
    for (const r of Object.values(report.byRole)) {
      expect(r.totalViable).toBe(0);
      expect(r.severity).toBe("healthy");
    }
  });
});
